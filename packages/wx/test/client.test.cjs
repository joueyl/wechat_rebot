const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { test } = require('node:test');
const { WebSocketServer } = require('ws');
const { WxApiError, WxClient } = require('../index.cjs');
const routes = require('../generated/operations.json');
const { paths } = require('../openapi/openapi.json');

function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(value));
}

async function withServer(handler, run, prepare) {
  const server = createServer(handler);
  const dispose = prepare?.(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await run(server.address().port);
  } finally {
    dispose?.();
    server.closeAllConnections();
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test('exposes each operation from the pinned OpenAPI in its original group', () => {
  const client = new WxClient();
  const expected = new Map();
  for (const [path, item] of Object.entries(paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (!operation.operationId) continue;
      expected.set(operation.operationId, {
        method: method.toUpperCase(),
        path,
        group: operation.tags[0],
        authenticated:
          operation.security?.some((entry) => 'bearer' in entry) ?? false,
      });
    }
  }
  assert.equal(expected.size, 166);
  for (const [group, apis] of Object.entries(routes)) {
    for (const [id, route] of Object.entries(apis)) {
      const upstream = expected.get(id);
      assert.deepEqual(
        {
          method: route.method,
          path: route.path,
          group,
          authenticated: route.authenticated,
        },
        upstream,
      );
      assert.equal(typeof client.api[group][id], 'function');
      expected.delete(id);
    }
  }
  assert.equal(expected.size, 0);
});

test('checks a local wx endpoint and handles an unavailable service', async () => {
  const server = createServer((req, res) => {
    json(res, { ok: req.url === '/health' }, req.url === '/health' ? 200 : 404);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const client = new WxClient({ port: server.address().port });

  try {
    assert.equal(await client.isOnline(), true);
    await assert.rejects(client.listAccounts(), /WX_API_TOKEN/);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  assert.equal(await client.isOnline(), false);
});

test('resolves a managed token only for protected calls and honors an explicit token', async () => {
  const managed = randomUUID();
  const explicit = randomUUID();
  let reads = 0;
  const requests = [];
  await withServer(
    (req, res) => {
      requests.push({
        health: req.url === '/health',
        auth:
          req.headers.authorization === `Bearer ${managed}`
            ? 'managed'
            : req.headers.authorization === `Bearer ${explicit}`
              ? 'explicit'
              : 'none',
      });
      json(res, { ok: true });
    },
    async (port) => {
      const getToken = async () => {
        reads++;
        return managed;
      };
      const client = new WxClient({ port, getToken });
      assert.equal(await client.isOnline(), true);
      assert.equal(reads, 0);
      await client.listAccounts();
      const override = new WxClient({ port, token: explicit, getToken });
      await override.listAccounts();
      assert.equal(reads, 1);
      assert.deepEqual(requests, [
        { health: true, auth: 'none' },
        { health: false, auth: 'managed' },
        { health: false, auth: 'explicit' },
      ]);
    },
  );
});

test('encodes paths and flattened queries, sends JSON, and preserves upstream error codes', async () => {
  const token = randomUUID();
  const requests = [];
  await withServer(
    async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      requests.push({
        url: req.url,
        method: req.method,
        headers: req.headers,
        body,
      });
      if (req.url.includes('/account-operations/')) {
        return json(res, { error: { code: 'operation_not_found' } }, 404);
      }
      json(res, { ok: true });
    },
    async (port) => {
      const { api } = new WxClient({ token, port });
      await api.events.listEvents({
        path: { a: '甲/乙' },
        query: { eventQuery: { after: '9007199254740999' } },
      });
      await api.messages.createSend({
        path: { a: 'account' },
        headers: { 'Idempotency-Key': 'test-send' },
        body: { text: 'sample' },
      });
      await assert.rejects(
        api.messages.createSend({ path: { a: 'a' }, body: {} }),
        /Idempotency-Key/,
      );
      await assert.rejects(
        api.events.listEvents({ path: { a: '..' } }),
        /path parameter/,
      );
      const authGroup = Object.keys(routes).find(
        (group) => 'getAccountOperation' in routes[group],
      );
      await assert.rejects(
        api[authGroup].getAccountOperation({
          path: { a: 'account', id: 'pending' },
        }),
        (error) =>
          error instanceof WxApiError &&
          error.status === 404 &&
          error.code === 'operation_not_found',
      );
      assert.equal(requests.length, 3);
      assert.equal(
        requests[0].url,
        '/v1/accounts/%E7%94%B2%2F%E4%B9%99/events?after=9007199254740999',
      );
      assert.equal(requests[1].method, 'POST');
      assert.equal(requests[1].headers['idempotency-key'], 'test-send');
      assert.deepEqual(JSON.parse(requests[1].body), { text: 'sample' });
      assert.ok(
        requests.every(
          (req) => req.headers.authorization === `Bearer ${token}`,
        ),
      );
    },
  );
});

test('uploads multipart bodies, streams binary content and honors timeouts', async () => {
  await withServer(
    async (req, res) => {
      if (req.method === 'POST') {
        const form = await new Request('http://localhost/upload', {
          method: 'POST',
          headers: req.headers,
          body: req,
          duplex: 'half',
        }).formData();
        return json(res, { file: form.get('file').name });
      }
      if (req.url.endsWith('/stalled/content')) return;
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(Buffer.from([0, 2, 255]));
    },
    async (port) => {
      const { api } = new WxClient({ token: randomUUID(), port });
      const body = new FormData();
      body.append('file', new Blob(['payload']), 'example.txt');
      assert.deepEqual(
        await api.media.uploadSource({ path: { a: 'a' }, body }),
        { file: 'example.txt' },
      );
      const file = await api.media.getMediaContent({
        path: { a: 'a', id: 'asset' },
      });
      assert.equal(
        file.headers.get('content-type'),
        'application/octet-stream',
      );
      assert.deepEqual(
        [...new Uint8Array(await file.arrayBuffer())],
        [0, 2, 255],
      );
      await assert.rejects(
        api.media.getMediaContent({
          path: { a: 'a', id: 'stalled' },
          timeoutMs: 30,
        }),
        /timed out/,
      );
    },
  );
});

test('reads both SSE routes across chunk boundaries and supports a resume header', async () => {
  const seen = [];
  await withServer(
    (req, res) => {
      seen.push({
        cursor: req.headers['last-event-id'],
        accept: req.headers.accept,
      });
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(': keepalive\r\n\r\nid: 15\r\ndata: {"kind":"message.');
      setImmediate(() =>
        res.end(
          'committed","cursor":"15","data":{"messageId":"42"},"createdAt":"2026-01-01T00:00:00Z"}\r\n\r\n',
        ),
      );
    },
    async (port) => {
      const { api } = new WxClient({ token: randomUUID(), port });
      const stream = await api.events.streamEvents({
        path: { a: 'a' },
        lastEventId: '14',
      });
      const alternate = await api.events.listEvents({
        path: { a: 'a' },
        stream: true,
        lastEventId: '14',
      });
      for (const source of [stream, alternate]) {
        const events = [];
        for await (const event of source) events.push(event);
        assert.equal(events.length, 1);
        assert.equal(events[0].kind, 'message.committed');
        assert.equal(events[0].data.messageId, '42');
      }
      assert.deepEqual(seen, [
        { cursor: '14', accept: 'text/event-stream' },
        { cursor: '14', accept: 'text/event-stream' },
      ]);
    },
  );
});

test('opens both authenticated call sockets and surfaces a rejected upgrade', async () => {
  const token = randomUUID();
  const upgrades = [];
  await withServer(
    (_req, res) => res.writeHead(401).end(),
    async (port) => {
      const { api } = new WxClient({ token, port });
      const control = await api.calls.openCallControlSocket({
        path: { a: 'account' },
      });
      const media = await api.calls.openCallMediaSocket({
        path: { a: 'account', call: 'call-id' },
      });
      const done = Promise.all([once(control, 'close'), once(media, 'close')]);
      control.close();
      media.close();
      await done;
      const bad = new WxClient({ token: randomUUID(), port });
      await assert.rejects(
        bad.api.calls.openCallControlSocket({ path: { a: 'account' } }),
        (error) => error instanceof WxApiError && error.status === 401,
      );
      assert.deepEqual(upgrades, [
        '/v1/accounts/account/calls/socket',
        '/v1/accounts/account/calls/call-id/media',
      ]);
    },
    (server) => {
      const wss = new WebSocketServer({ noServer: true });
      server.on('upgrade', (req, socket, head) => {
        if (req.headers.authorization !== `Bearer ${token}`) {
          socket.end(
            'HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n',
          );
          return;
        }
        upgrades.push(req.url);
        wss.handleUpgrade(req, socket, head, () => {});
      });
      return () => {
        for (const socket of wss.clients) socket.terminate();
        wss.close();
      };
    },
  );
});
