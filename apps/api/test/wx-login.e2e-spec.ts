import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { API_CONFIG, type ApiConfig } from '../src/config/api-config';

const webHost = 'localhost:5173';
const webOrigin = `http://${webHost}`;
const base = '/api/wx/accounts';
const login = `${base}/account-a/login`;
const at = '2026-01-01T00:00:00Z';
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function sendJson(response: ServerResponse, status: number, data: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(data));
}

describe('Web UI wx login routes', () => {
  const token = randomUUID();
  const operations: {
    url: string;
    method: string;
    authorized: boolean;
    key: string | string[] | undefined;
    body: string;
  }[] = [];

  const handleDaemonRequest = async (
    req: IncomingMessage,
    res: ServerResponse,
  ) => {
    const url = req.url ?? '';
    const method = req.method ?? '';
    const authorized = req.headers.authorization === `Bearer ${token}`;
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) body += String(chunk);
    operations.push({
      url,
      method,
      authorized,
      key: req.headers['idempotency-key'],
      body,
    });
    if (!authorized) {
      return sendJson(res, 401, { error: { code: 'unauthorized' } });
    }
    if (url === '/v1/accounts/account-example/auth/login') {
      return sendJson(res, 404, { error: { code: 'account_not_found' } });
    }
    const signedIn = {
      id: 'account-b',
      alias: 'local-label',
      authenticated: true,
      connection: 'connected',
      ownUsername: 'wxid_self_fixture',
      internalState: 'do-not-forward',
    };
    if (url === '/v1/accounts/account-b') return sendJson(res, 200, signedIn);
    if (url === '/v1/accounts/account-b/contacts/wxid_self_fixture') {
      return sendJson(res, 200, {
        username: 'wxid_self_fixture',
        nickname: '测试昵称',
        alias: 'public-wechat-id',
        signature: 'do-not-forward',
      });
    }
    if (url === '/v1/accounts/account-b/avatars/wxid_self_fixture') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(png);
      return;
    }
    if (
      url === '/v1/accounts/account-b/avatars/wxid_self_fixture/refresh' &&
      method === 'POST'
    ) {
      return sendJson(res, 202, { id: 'avatar-fixture' });
    }
    if (url === '/v1/accounts/account-b/logout' || url.endsWith('/logout-op')) {
      return sendJson(res, method === 'POST' ? 202 : 200, {
        id: 'logout-op',
        accountId: 'account-b',
        kind: 'logout',
        state: method === 'POST' ? 'queued' : 'succeeded',
        result: { privateData: 'do-not-forward' },
        createdAt: at,
        updatedAt: at,
      });
    }
    if (url === '/v1/accounts') {
      if (method === 'POST' && body === '{"alias":"taken"}') {
        return sendJson(res, 409, {
          error: { code: 'account_alias_conflict' },
        });
      }
      const account = {
        id: 'account-a',
        alias: 'my-wechat',
        authenticated: false,
        connection: 'disconnected',
        profilePath: 'internal-data',
      };
      return method === 'POST'
        ? sendJson(res, 201, account)
        : sendJson(res, 200, { items: [account, signedIn] });
    }
    const operation = {
      id: 'op-a',
      accountId: 'account-a',
      kind: url.endsWith('/sync-op') ? 'sync' : 'login',
      state: method === 'DELETE' ? 'cancelled' : 'awaiting_scan',
      result: { privateData: 'internal-data' },
      createdAt: at,
      updatedAt: at,
    };
    if (url.endsWith('/auth/login')) return sendJson(res, 202, operation);
    if (url.endsWith('/qr')) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(png);
      return;
    }
    return sendJson(res, 200, operation);
  };
  const daemon = createServer((req, res) => {
    void handleDaemonRequest(req, res).catch(() => {
      res.destroy();
    });
  });

  let app: NestExpressApplication;

  async function makeApp(wxToken?: string, autoStart = false) {
    const config: ApiConfig = {
      port: 3000,
      wx: {
        autoStart,
        port: (daemon.address() as AddressInfo).port,
        dataDir: '',
        token: wxToken,
      },
    };
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(API_CONFIG)
      .useValue(config)
      .compile();
    const instance = module.createNestApplication<NestExpressApplication>();
    await instance.init();
    return instance;
  }

  beforeAll(async () => {
    daemon.listen(0, '127.0.0.1');
    await once(daemon, 'listening');
    app = await makeApp(token);
  });

  beforeEach(() => {
    operations.length = 0;
  });

  afterAll(async () => {
    await app?.close();
    daemon.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      daemon.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it('lists and creates accounts without returning daemon-private fields', async () => {
    const server = request(app.getHttpServer());
    await server
      .get(base)
      .set('Host', webHost)
      .expect('Cache-Control', 'no-store')
      .expect(200, {
        items: [
          {
            id: 'account-a',
            alias: 'my-wechat',
            authenticated: false,
            connection: 'disconnected',
            nickname: null,
            wechatId: null,
          },
          {
            id: 'account-b',
            alias: 'local-label',
            authenticated: true,
            connection: 'connected',
            nickname: '测试昵称',
            wechatId: 'public-wechat-id',
          },
        ],
      });
    await server
      .post(base)
      .set({ Host: webHost, Origin: webOrigin })
      .send({ alias: 'my-wechat' })
      .expect(201, { id: 'account-a', alias: 'my-wechat' });
    expect(operations.every((item) => item.authorized)).toBe(true);
  });

  it('returns only the signed-in account’s own avatar and deduplicates refresh requests', async () => {
    const server = request(app.getHttpServer());
    const avatar = `${base}/account-b/avatar`;
    await server
      .get(avatar)
      .set('Host', webHost)
      .expect(200)
      .expect('Content-Type', 'image/png')
      .expect('Cache-Control', 'no-store');
    await server.post(`${avatar}/refresh`).set('Host', webHost).expect(403);
    for (let index = 0; index < 2; index++) {
      await server
        .post(`${avatar}/refresh`)
        .set({ Host: webHost, Origin: webOrigin })
        .expect(202);
    }
    expect(
      operations.filter(({ url }) =>
        url.endsWith('/avatars/wxid_self_fixture/refresh'),
      ),
    ).toHaveLength(1);
  });

  it('signs out one WeChat account and checks the actual logout operation', async () => {
    const server = request(app.getHttpServer());
    const logout = `${base}/account-b/logout`;
    const expected = {
      id: 'logout-op',
      accountId: 'account-b',
      state: 'queued',
      createdAt: at,
      updatedAt: at,
    };
    await server
      .post(logout)
      .set({ Host: webHost, Origin: 'http://localhost:9999' })
      .expect(403);
    await server
      .post(logout)
      .set({
        Host: webHost,
        Origin: webOrigin,
        'Idempotency-Key': 'logout-click',
      })
      .expect(202, expected);
    expect(operations[0]).toMatchObject({
      method: 'POST',
      url: '/v1/accounts/account-b/logout',
      key: 'logout-click',
    });
    await server
      .get(`${logout}/logout-op`)
      .set('Host', webHost)
      .expect(200, { ...expected, state: 'succeeded' });
    await server.get(`${logout}/op-a`).set('Host', webHost).expect(404);
  });

  it('starts QR login, polls, returns PNG and cancels only that operation', async () => {
    const server = request(app.getHttpServer());
    const expected = {
      id: 'op-a',
      accountId: 'account-a',
      state: 'awaiting_scan',
      createdAt: at,
      updatedAt: at,
    };
    await server
      .post(login)
      .set({
        Host: webHost,
        Origin: webOrigin,
        'Sec-Fetch-Site': 'same-origin',
        'Idempotency-Key': 'login-click',
      })
      .expect(202, expected);
    expect(operations[0]).toMatchObject({
      url: '/v1/accounts/account-a/auth/login',
      method: 'POST',
      key: 'login-click',
      body: '{"strategy":"qr"}',
      authorized: true,
    });
    await server
      .get(`${login}/op-a`)
      .set('Host', webHost)
      .expect(200, expected);
    await server
      .get(`${login}/op-a/qr`)
      .set('Host', webHost)
      .expect('Cache-Control', 'no-store')
      .expect('Content-Type', /image\/png/)
      .expect(200, png);
    await server
      .delete(`${login}/op-a`)
      .set({ Host: webHost, Origin: webOrigin })
      .expect(200, { ...expected, state: 'cancelled' });
  });

  it('rejects non-local hosts, forwarded or cross-origin requests, and missing write origin', async () => {
    const server = request(app.getHttpServer());
    await server.get(base).set('Host', 'outside.example').expect(403);
    await server
      .get(base)
      .set({ Host: webHost, 'X-Forwarded-For': '192.0.2.1' })
      .expect(403);
    await server
      .post(login)
      .set({ Host: webHost, Origin: 'http://localhost:9999' })
      .expect(403);
    await server
      .get(`${login}/op-a/qr`)
      .set({ Host: webHost, 'Sec-Fetch-Site': 'cross-site' })
      .expect(403);
    await server.post(login).set('Host', webHost).expect(403);
    expect(operations).toHaveLength(0);
  });

  it('rejects invalid account bodies and does not forward non-login cancellations', async () => {
    const server = request(app.getHttpServer());
    await server
      .post(base)
      .set({ Host: webHost, Origin: webOrigin })
      .send({ storageMode: 'official' })
      .expect(400);
    await server
      .delete(`${login}/sync-op`)
      .set({ Host: webHost, Origin: webOrigin })
      .expect(404);
    expect(operations).toEqual([
      expect.objectContaining({
        method: 'GET',
        url: '/v1/accounts/account-a/account-operations/sync-op',
      }),
    ]);
  });

  it('reports a missing backend token without contacting wx', async () => {
    const withoutToken = await makeApp();
    try {
      await request(withoutToken.getHttpServer())
        .get(base)
        .set('Host', webHost)
        .expect(503, {
          code: 'wx_token_not_configured',
          message: 'Configure WX_API_TOKEN on the backend.',
        });
      expect(operations).toHaveLength(0);
    } finally {
      await withoutToken.close();
    }
  });

  it('rejects an unsupported alias without calling wx', async () => {
    await request(app.getHttpServer())
      .post(base)
      .set({ Host: webHost, Origin: webOrigin })
      .send({ alias: '我的微信' })
      .expect(400, {
        code: 'invalid_account_alias',
        message:
          '账号别名须为 1–64 个英文字母、数字、下划线或短横线，也可以省略。',
      });
    expect(operations).toHaveLength(0);
  });

  it('returns actionable details for missing accounts or duplicate aliases', async () => {
    const server = request(app.getHttpServer());
    await server
      .post(`${base}/account-example/login`)
      .set({ Host: webHost, Origin: webOrigin })
      .expect(404, {
        code: 'account_not_found',
        message: '未找到 wx 账号。请先创建账号，再使用返回的账号 ID。',
      });
    await server
      .post(base)
      .set({ Host: webHost, Origin: webOrigin })
      .send({ alias: 'taken' })
      .expect(409, {
        code: 'account_alias_conflict',
        message: '该账号别名已存在。请选择已有账号，或换一个别名。',
      });
  });

  it('does not send the managed token before its own wx daemon is ready', async () => {
    const starting = await makeApp(undefined, true);
    try {
      await request(starting.getHttpServer())
        .get(base)
        .set('Host', webHost)
        .expect(503, {
          code: 'wx_token_not_ready',
          message: 'The managed wx daemon or its automatic token is not ready.',
        });
      expect(operations).toHaveLength(0);
    } finally {
      await starting.close();
    }
  });
});
