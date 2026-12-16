import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { BotModel } from '../src/bot/bot-model';
import { BotStore } from '../src/bot/bot-store';
import { TaskReminders } from '../src/workspace/task-reminders';
import { emptyConfig } from '../src/bot/bot-rules';
import { API_CONFIG } from '../src/config/api-config';

describe('Administrator account workspace', () => {
  const password = randomUUID();
  const token = randomUUID();
  let app: NestExpressApplication;
  let origin: string;
  let directory: string;
  let removed = false;
  const subject = '/api/admin/workbench';
  const upstream = createServer((req, res) => {
    const reply = (status: number, value: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (req.headers.authorization !== `Bearer ${token}`) {
      return reply(401, { error: { code: 'unauthorized' } });
    }
    const url = new URL(req.url ?? '/', 'http://localhost');
    const [, , , id, resource, messageId] = url.pathname.split('/');
    if (
      !['workspace-a', 'workspace-b'].includes(id) ||
      (removed && id === 'workspace-a')
    ) {
      return reply(404, { error: { code: 'account_not_found' } });
    }
    if (resource === 'contacts' && messageId === 'friend')
      return reply(200, {
        id: 'friend',
        displayName: '小林',
        relation: 'friend',
      });
    if (resource === 'sends' && req.method === 'POST')
      return reply(202, { state: 'accepted' });
    if (resource === 'events') {
      const after = url.searchParams.get('after');
      if (after === '1')
        return reply(410, { error: { code: 'event_cursor_expired' } });
      if (url.searchParams.get('newest') === 'true')
        return reply(200, { items: [], nextCursor: '28' });
      const event = (
        cursor: string,
        messageId: string,
        direction: string,
        origin: string,
        threadId = 'demo@chatroom',
      ) => ({
        accountId: id,
        cursor,
        kind: 'message.committed',
        createdAt: new Date().toISOString(),
        data: { messageId, threadId, direction, origin },
      });
      return reply(200, {
        items:
          after === '29'
            ? [
                event('30', 'reply-fixture', 'outgoing', 'live'),
                event('31', 'historical-fixture', 'incoming', 'history'),
                event('32', 'live-fixture', 'incoming', 'live'),
                event('33', 'live-fixture', 'incoming', 'live'),
                event('34', 'foreign-fixture', 'incoming', 'live'),
              ]
            : [],
        nextCursor: after === '29' ? '34' : after,
      });
    }
    if (resource === 'messages' && messageId) {
      return reply(200, {
        id: messageId,
        accountId: messageId === 'foreign-fixture' ? 'workspace-b' : id,
        threadId: 'demo@chatroom',
        senderId: 'group-sender',
        direction: 'incoming',
        type: 3,
        body: null,
      });
    }
    if (resource === 'messages') {
      return reply(200, {
        items: [
          {
            id: 'message-fixture',
            accountId: id,
            threadId: 'private-thread',
            createdAt: new Date(Date.now() - 1000).toISOString(),
            direction: 'incoming',
            body: 'private-message-fixture',
            type: 1,
          },
          {
            id: 'outgoing',
            accountId: id,
            threadId: 'private-thread',
            direction: 'outgoing',
            createdAt: new Date(Date.now() - 1000).toISOString(),
            body: 'exclude-sent',
          },
          {
            id: 'foreign',
            accountId: 'foreign-account',
            threadId: 'private-thread',
            direction: 'incoming',
            createdAt: new Date().toISOString(),
            body: 'exclude-foreign',
          },
        ],
        asOfEventCursor: '29',
        coverage: { partial: true },
        nextCursor: null,
      });
    }
    if (resource === 'threads' && messageId) {
      return reply(200, {
        id: messageId,
        accountId: messageId === 'foreign-thread' ? 'workspace-b' : id,
        kind: 'direct',
        displayName: '小王（微信备注）',
      });
    }
    if (resource === 'threads') {
      return reply(200, {
        items: [
          {
            id: 'private-thread',
            accountId: id,
            kind: 'direct',
            displayName: '小王（微信备注）',
          },
          {
            id: 'team@chatroom',
            accountId: id,
            kind: 'group',
            displayName: '读书群',
          },
          {
            id: 'foreign-thread',
            accountId: 'other-account',
            kind: 'direct',
            displayName: '其他账号联系人',
          },
        ],
        nextCursor: null,
      });
    }
    if (req.method === 'DELETE') {
      removed = id === 'workspace-a';
      return reply(200, { accountId: id, filesRetained: true, removed: true });
    }
    return reply(200, {
      id,
      alias: id,
      authenticated: id === 'workspace-b',
      connection: 'disconnected',
    });
  });

  async function boot(live = false) {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(API_CONFIG)
      .useValue({
        port: 3000,
        adminPassword: password,
        workspaceDb: join(directory, 'workbench.sqlite'),
        bot: {
          db: join(directory, 'bot.sqlite'),
          live,
          chatModel: 'mock',
          embedModel: 'mock',
        },
        wx: {
          autoStart: false,
          port: (upstream.address() as AddressInfo).port,
          dataDir: directory,
          token,
        },
      })
      .overrideProvider(BotModel)
      .useValue({
        status: {
          configured: true,
          live: false,
          provider: 'test',
          chatModel: 'mock',
          embedModel: 'mock',
        },
        modelKey: 'mock:zh:v1',
        embed: (items: string[], model: string) =>
          model === 'bad-model'
            ? Promise.reject(new Error('embedding failed'))
            : Promise.resolve(items.map(() => new Float32Array([1, 0]))),
        generate: () => Promise.resolve('已找到当前会话可用的归还规则。'),
      })
      .compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
    origin = await app.getUrl();
  }

  async function authenticate() {
    const response = await request(origin)
      .post('/api/admin/login')
      .set('Origin', origin)
      .send({ username: 'admin', password })
      .expect(200);
    return response.get('Set-Cookie')?.[0].split(';')[0] ?? '';
  }

  beforeAll(async () => {
    await new Promise<void>((resolve) =>
      upstream.listen(0, '127.0.0.1', resolve),
    );
  });

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'wechat-workspace-test-'));
    removed = false;
    await boot();
  });

  afterEach(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      upstream.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it('requires an administrator session and same-origin writes', async () => {
    await request(origin).get(`${subject}/workspace-a`).expect(401);
    const cookie = await authenticate();
    await request(origin)
      .patch(`${subject}/workspace-a/note`)
      .set({ Cookie: cookie, Origin: 'http://localhost:9999' })
      .send({ note: 'blocked' })
      .expect(403);
    await request(origin)
      .get(`${subject}/workspace-a`)
      .set('Cookie', cookie)
      .expect(200, { note: '', tasks: [] });
  });

  it('returns recent incoming messages and resumes live events without relying on auto-reply', async () => {
    const endpoint = `${subject}/workspace-a/inbox`;
    await request(origin).get(endpoint).expect(401);
    const cookie = await authenticate();
    const get = (query = '') =>
      request(origin).get(`${endpoint}${query}`).set('Cookie', cookie);
    const initial = await get().expect(200);
    expect(initial.headers['cache-control']).toBe('no-store');
    expect(initial.body).toMatchObject({
      cursor: '29',
      snapshot: true,
      reset: false,
      items: [
        {
          id: 'message-fixture',
          type: 1,
          kind: 'direct',
          text: 'private-message-fixture',
        },
      ],
    });
    await get('?after=bad').expect(400);
    const delta = await get('?after=29').expect(200);
    expect(delta.body).toMatchObject({
      cursor: '34',
      snapshot: false,
      reset: false,
      items: [
        {
          id: 'live-fixture',
          threadId: 'demo@chatroom',
          senderId: 'group-sender',
          kind: 'group',
          type: 3,
          text: '',
        },
      ],
    });
    expect((await get('?after=34').expect(200)).body).toMatchObject({
      cursor: '34',
      items: [],
    });
    expect((await get('?after=1').expect(200)).body).toMatchObject({
      cursor: '29',
      snapshot: true,
      reset: true,
    });
  });

  it('requires admin access for RAG and prevents indexing chats outside the selected account', async () => {
    const a = '/api/admin/bot/workspace-a/rag';
    const b = '/api/admin/bot/workspace-b/rag';
    await request(origin).get(a).expect(401);
    const headers = { Origin: origin, Cookie: await authenticate() };
    const choices = await request(origin)
      .get(`${a}/conversations`)
      .set(headers)
      .expect(200);
    expect(choices.body).toEqual({
      items: [
        { thread: 'private-thread', name: '小王（微信备注）', kind: 'direct' },
        { thread: 'team@chatroom', name: '读书群', kind: 'group' },
      ],
    });
    await request(origin)
      .post(`${a}/scope`)
      .set(headers)
      .send({ thread: 'foreign-thread', action: 'enable' })
      .expect(400);
    const enabled = await request(origin)
      .post(`${a}/scope`)
      .set(headers)
      .send({ thread: 'private-thread', action: 'enable' })
      .expect(201);
    expect(enabled.body).toMatchObject({
      items: [
        {
          thread: 'private-thread',
          name: '小王（微信备注）',
          kind: 'direct',
          enabled: 1,
          strategy: 'local',
        },
      ],
    });
    expect(
      (await request(origin).get(b).set(headers).expect(200)).body,
    ).toMatchObject({ items: [] });
    expect(
      (
        await request(origin)
          .post(`${a}/scope`)
          .set(headers)
          .send({ thread: 'private-thread', action: 'clear' })
          .expect(201)
      ).body,
    ).toMatchObject({ items: [] });
  });

  it('restricts provider credentials to the local administrator and routes only configured reply scenes', async () => {
    const providers = '/api/admin/bot-providers';
    const bot = '/api/admin/bot/workspace-a';
    const key = randomUUID();
    await request(origin).get(providers).expect(401);
    const headers = { Origin: origin, Cookie: await authenticate() };
    await request(origin)
      .patch(`${providers}/deepseek`)
      .set({ ...headers, Origin: 'http://localhost:9119' })
      .send({ apiKey: key })
      .expect(403);
    await request(origin)
      .patch(`${providers}/unknown`)
      .set(headers)
      .send({ apiKey: key })
      .expect(400);
    const updated = await request(origin)
      .patch(`${providers}/deepseek`)
      .set(headers)
      .send({ apiKey: key })
      .expect(200);
    expect((updated.body as { items: unknown[] }).items).toContainEqual(
      expect.objectContaining({
        id: 'deepseek',
        source: 'web',
        configured: true,
      }),
    );
    expect(updated.text).not.toContain(key);
    expect(
      (await request(origin).get(providers).set(headers).expect(200)).text,
    ).not.toContain(key);
    const config = emptyConfig();
    config.replyProviders = {
      chat: { provider: 'deepseek', model: 'deepseek-v4-pro' },
    };
    await request(origin)
      .patch(bot)
      .set(headers)
      .send({ revision: 0, config })
      .expect(200);
    const reply = await request(origin)
      .post(`${bot}/preview`)
      .set(headers)
      .send({
        generate: true,
        message: {
          kind: 'direct',
          conversationId: 'private-thread',
          senderId: 'private-thread',
          mentioned: false,
          text: 'hello',
        },
      })
      .expect(200);
    expect(reply.body).toMatchObject({
      state: 'generated',
      provider: 'deepseek',
      model: 'deepseek-v4-pro',
    });
    const independent = await request(origin)
      .get('/api/admin/bot/workspace-b')
      .set(headers)
      .expect(200);
    expect(independent.body).toMatchObject({
      model: { scenes: { chat: { provider: 'openai' } } },
    });
    const cleared = await request(origin)
      .patch(`${providers}/deepseek`)
      .set(headers)
      .send({ apiKey: null })
      .expect(200);
    expect((cleared.body as { items: unknown[] }).items).toContainEqual(
      expect.objectContaining({ id: 'deepseek', source: 'unconfigured' }),
    );
  });

  it('persists a conversation switch without changing any other scope or binding', async () => {
    const url = '/api/admin/bot/workspace-a';
    const toggle = `${url}/conversations/enabled`;
    await request(origin).patch(toggle).set('Origin', origin).expect(401);
    const headers = { Cookie: await authenticate(), Origin: origin };
    const config = emptyConfig();
    config.enabled = true;
    config.defaults.mode = 'rag';
    config.commands.push({
      token: '/帮助',
      kind: 'account',
      target: '',
      enabled: true,
      action: 'fixed',
      template: '账号帮助',
      libraries: null,
    });
    const group = 'a@chatroom';
    config.conversations.push({
      kind: 'group',
      target: group,
      enabled: true,
      supplement: '群规则',
      personaId: '',
      libraries: null,
      mode: 'chat',
      respond: 'always',
    });
    await request(origin)
      .patch(url)
      .set(headers)
      .send({ revision: 0, config })
      .expect(200);
    const set = (revision: number, target: string, enabled: boolean) =>
      request(origin)
        .patch(toggle)
        .set(headers)
        .send({ revision, target, kind: 'group', enabled });
    await set(1, group, false).expect(200, { revision: 2 });
    await set(1, group, true).expect(409);
    const preview = (conversationId: string) =>
      request(origin)
        .post(`${url}/preview`)
        .set(headers)
        .send({
          message: {
            kind: 'group',
            conversationId,
            senderId: 'contact-x',
            text: '/帮助',
            mentioned: false,
          },
        })
        .expect(200);
    expect((await preview(group)).body).toMatchObject({
      state: 'conversation_disabled',
    });
    expect((await preview('b@chatroom')).body).toMatchObject({
      state: 'fixed',
      answer: '账号帮助',
    });
    await set(2, group, true).expect(200, { revision: 3 });
    await set(3, 'b@chatroom', false).expect(200, { revision: 4 });
    const saved = await request(origin).get(url).set(headers).expect(200);
    expect(saved.body).toMatchObject({
      revision: 4,
      config: {
        ...config,
        conversations: [
          ...config.conversations,
          { target: 'b@chatroom', enabled: false, mode: 'inherit' },
        ],
      },
    });
  });

  it('publishes account-scoped knowledge, previews without sending and withdraws old evidence', async () => {
    const url = '/api/admin/bot/workspace-a';
    await request(origin).get(url).expect(401);
    const cookie = await authenticate();
    const headers = { Cookie: cookie, Origin: origin };
    const config = emptyConfig();
    config.replyProviders = { rag: { provider: 'deepseek' } };
    config.libraries.push({
      id: 'private',
      name: '私聊库',
      kind: 'direct',
      target: 'contact-x',
    });
    config.conversations.push({
      kind: 'direct',
      target: 'contact-x',
      enabled: true,
      personaId: '',
      supplement: '',
      libraries: ['private'],
      mode: 'rag',
      respond: 'default',
    });
    const initial = await request(origin)
      .get(url)
      .set('Cookie', cookie)
      .expect(200);
    expect(initial.body).toMatchObject({ revision: 0, model: { live: false } });
    await request(origin)
      .patch(url)
      .set(headers)
      .send({ revision: 0, config })
      .expect(200, { revision: 1 });
    const published = await request(origin)
      .post(`${url}/documents`)
      .set(headers)
      .send({
        libraryId: 'private',
        title: '归还指南',
        text: '从账户中心预约取件。',
      })
      .expect(201);
    const { id } = published.body as { id: string };
    const message = {
      kind: 'direct',
      senderId: 'contact-x',
      conversationId: 'contact-x',
      mentioned: false,
      text: '如何归还？',
    };
    const run = () =>
      request(origin)
        .post(`${url}/preview`)
        .set(headers)
        .send({ message, generate: true })
        .expect(200);
    const result = await run();
    expect(result.body).toMatchObject({
      state: 'generated',
      provider: 'deepseek',
      model: 'deepseek-flash',
      evidence: [{ documentId: id, version: 1 }],
    });
    const group = await request(origin)
      .post(`${url}/preview`)
      .set(headers)
      .send({
        message: { ...message, kind: 'group', conversationId: 'test@chatroom' },
        generate: true,
      })
      .expect(200);
    expect(group.body).toMatchObject({ state: 'not_triggered', evidence: [] });
    await request(origin)
      .post(`${url}/embedding-model`)
      .set(headers)
      .send({ model: 'bad-model' })
      .expect(503);
    expect((await run()).body).toMatchObject({
      evidence: [{ documentId: id, version: 1 }],
    });
    await request(origin)
      .post(`${url}/embedding-model`)
      .set(headers)
      .send({ model: 'new-zh-model' })
      .expect(200, { revision: 3, rebuilt: 1 });
    expect((await run()).body).toMatchObject({
      evidence: [{ documentId: id, version: 2 }],
    });
    await request(origin)
      .delete(`${url}/documents/${id}`)
      .set(headers)
      .expect(204);
    expect((await run()).body).toMatchObject({
      state: 'no_evidence',
      evidence: [],
    });
    await request(origin)
      .get(`${url}/logs`)
      .set('Cookie', cookie)
      .expect(200, { items: [] });
    const other = await request(origin)
      .get('/api/admin/bot/workspace-b')
      .set('Cookie', cookie)
      .expect(200);
    expect(other.body).toMatchObject({ revision: 0, documents: [] });
  });

  it('validates scheduled Web tasks and exposes delivery state only to the owning workspace', async () => {
    const endpoint = subject + '/workspace-b/tasks';
    const task = {
      title: '喝水',
      reminder: {
        kind: 'direct',
        thread: 'friend',
        minutes: 5,
        trigger: '喝一杯水',
      },
    };
    await request(origin)
      .post(endpoint)
      .set({ Cookie: await authenticate(), Origin: origin })
      .send(task)
      .expect(400, { code: 'task_disabled' });
    await app.close();
    await boot(true);
    app
      .get(BotStore)
      .save('workspace-b', 0, { ...emptyConfig(), enabled: true });
    const headers = { Cookie: await authenticate(), Origin: origin };
    await request(origin)
      .post(subject + '/workspace-a/tasks')
      .set(headers)
      .send(task)
      .expect(400, { code: 'task_offline' });
    const created = await request(origin)
      .post(endpoint)
      .set(headers)
      .send(task)
      .expect(201);
    expect(created.body).toMatchObject({
      title: task.title,
      reminder: { source: 'web', name: '小林', delivery: 'pending' },
    });
    await app.get(TaskReminders).tick();
    const result = await request(origin)
      .get(subject + '/workspace-b')
      .set(headers)
      .expect(200);
    expect(result.body).toMatchObject({
      tasks: [
        {
          title: task.title,
          reminder: { notice: 'sent', delivery: 'pending' },
        },
      ],
    });
    await request(origin)
      .get(subject + '/workspace-a')
      .set(headers)
      .expect(200, { note: '', tasks: [] });
  });

  it('persists notes and independently toggles tasks for each account across restarts', async () => {
    const url = `${subject}/workspace-a`;
    let cookie = await authenticate();
    const headers = { Cookie: cookie, Origin: origin };
    await request(origin)
      .patch(`${url}/note`)
      .set(headers)
      .send({ note: ' account note ' })
      .expect(200, { note: 'account note' });
    const created = await request(origin)
      .post(`${url}/tasks`)
      .set(headers)
      .send({ title: 'test task' })
      .expect(201);
    const task = created.body as { id: string };
    await request(origin)
      .patch(`${subject}/workspace-b/tasks/${task.id}`)
      .set(headers)
      .send({ completed: true })
      .expect(404);
    await request(origin)
      .patch(`${url}/tasks/${task.id}`)
      .set(headers)
      .send({ completed: true })
      .expect(200, { completed: true });
    await app.close();
    await boot();
    cookie = await authenticate();
    const saved = await request(origin)
      .get(url)
      .set('Cookie', cookie)
      .expect(200);
    expect(saved.body).toMatchObject({
      note: 'account note',
      tasks: [{ id: task.id, title: 'test task', completed: true }],
    });
    await request(origin)
      .get(`${subject}/workspace-b`)
      .set('Cookie', cookie)
      .expect(200, { note: '', tasks: [] });
    await request(origin)
      .delete(`${url}/tasks/${task.id}`)
      .set({ Cookie: cookie, Origin: origin })
      .expect(204);
    await request(origin)
      .get(url)
      .set('Cookie', cookie)
      .expect(200, { note: 'account note', tasks: [] });
  });

  it('returns only aggregate message data, and removes only a confirmed signed-out account', async () => {
    const cookie = await authenticate();
    const headers = { Cookie: cookie, Origin: origin };
    const result = await request(origin)
      .get(`${subject}/workspace-b/analytics?days=30`)
      .set('Cookie', cookie)
      .expect(200);
    expect(result.body).toMatchObject({
      days: 30,
      received: 1,
      sent: 1,
      activeChats: 1,
      partial: true,
    });
    expect(result.text).not.toContain('private-message-fixture');
    expect(result.text).not.toContain('private-thread');
    await request(origin)
      .delete(`${subject}/workspace-b`)
      .set(headers)
      .send({ confirmAccountId: 'workspace-b' })
      .expect(409);
    await request(origin)
      .delete(`${subject}/workspace-a`)
      .set(headers)
      .send({ confirmAccountId: 'wrong' })
      .expect(400);
    await request(origin)
      .patch(`${subject}/workspace-a/note`)
      .set(headers)
      .send({ note: 'to be removed' })
      .expect(200);
    await request(origin)
      .delete(`${subject}/workspace-a`)
      .set(headers)
      .send({ confirmAccountId: 'workspace-a' })
      .expect(204);
    await request(origin)
      .get(`${subject}/workspace-a`)
      .set('Cookie', cookie)
      .expect(404);
    await request(origin)
      .get(`${subject}/workspace-b`)
      .set('Cookie', cookie)
      .expect(200);
  });
});
