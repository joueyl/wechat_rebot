import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readApiConfig } from '../config/api-config';
import type { WxService } from '../wx/wx.service';
import type { BotModel } from './bot-model';
import { BotProviders } from './bot-providers';
import { BotRagIndexer } from './bot-rag';
import { BotRagEmbedding } from './bot-rag-embedding';
import { emptyConfig } from './bot-rules';
import { BotService } from './bot-service';
import { BotStore, vector } from './bot-store';

const config = readApiConfig({ NODE_ENV: 'test' });
const now = Date.now();

function msg(
  id: string,
  body: string,
  accountId = 'a',
  threadId = 'team@chatroom',
) {
  return {
    id,
    body,
    accountId,
    threadId,
    createdAt: new Date(now).toISOString(),
    type: 1,
    senderId: 'member',
  };
}

describe('conversation RAG', () => {
  it('isolates FTS and vectors by account and conversation, and removes both on clear', () => {
    const store = new BotStore(config);
    try {
      for (const [index, [account, thread]] of [
        ['a', 'team@chatroom'],
        ['b', 'team@chatroom'],
        ['a', 'friend'],
      ].entries()) {
        store.configureRag(account, thread, 'enable');
        const scope = store.nextRag(now)!;
        expect(scope.account).toBe(account);
        expect(scope.thread).toBe(thread);
        store.saveRagPage(
          scope,
          null,
          [{ id: String(index), at: now, sender: 'member', body: '单车约定' }],
          [],
          now,
          '10',
        );
        const rows = store.unembedded(scope.id, 'profile-1');
        store.saveVectors(
          scope,
          'profile-1',
          rows.map((row) => ({ ...row, vector: vector([1, 0]) })),
        );
        expect(store.ragCheckpoint(scope.id)).toBe('10');
      }
      expect(
        store
          .searchRag('a', 'team@chatroom', '单车 " OR *')
          .map((hit) => hit.message),
      ).toEqual(['0']);
      expect(
        store.searchRag('b', 'team@chatroom', '单车').map((hit) => hit.message),
      ).toEqual(['1']);
      expect(store.searchRag('a', 'friend', '约定', '2')).toEqual([]);
      expect(
        store
          .vectorRag('a', 'friend', 'profile-1', vector([1, 0]), '')
          .map((hit) => hit.message),
      ).toEqual(['2']);
      expect(
        store.vectorRag('a', 'friend', 'different-model', vector([1, 0]), ''),
      ).toEqual([]);
      expect(
        store.vectorRag('a', 'friend', 'profile-1', vector([1, 0, 1]), ''),
      ).toEqual([]);
      const existing = store.ragStrategy('a', 'friend')!;
      store.configureRag('a', 'friend', 'pause');
      expect(store.searchRag('a', 'friend', '约定')).toEqual([]);
      store.configureRag('a', 'friend', 'clear');
      expect(store.hasVectors(existing.id, 'profile-1')).toBe(false);
      expect(store.searchRag('a', 'team@chatroom', '单车')).toHaveLength(1);
    } finally {
      store.onModuleDestroy();
    }
  });

  it('resumes a saved history cursor and processes a deduplicated live update and recall', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wechat-rag-'));
    const dbConfig = {
      ...config,
      bot: { ...config.bot!, db: join(dir, 'bot.sqlite') },
    };
    let store = new BotStore(dbConfig);
    try {
      const history = jest
        .fn<Promise<unknown>, [{ query: { pageQuery: { cursor?: string } } }]>()
        .mockResolvedValueOnce({
          items: [msg('m1', '周末骑车')],
          asOfEventCursor: '10',
          nextCursor: 'page2',
        })
        .mockResolvedValueOnce({
          items: [],
          asOfEventCursor: '20',
          nextCursor: null,
        });
      const getMessage = jest
        .fn()
        .mockResolvedValueOnce({
          ...msg('m1', '[Message recalled]'),
          recall: {},
        })
        .mockResolvedValueOnce(msg('m2', '带修车工具'));
      const events = jest
        .fn<Promise<unknown>, [{ query: { eventQuery: { after: string } } }]>()
        .mockResolvedValue({
          items: [
            {
              cursor: '11',
              kind: 'message.updated',
              data: { messageId: 'm1', threadId: 'team@chatroom' },
            },
            {
              cursor: '12',
              kind: 'message.committed',
              data: { messageId: 'm2', threadId: 'team@chatroom' },
            },
            {
              cursor: '13',
              kind: 'message.updated',
              data: { messageId: 'm2', threadId: 'team@chatroom' },
            },
            {
              cursor: '14',
              kind: 'message.committed',
              data: { messageId: 'foreign', threadId: 'other@chatroom' },
            },
          ],
          nextCursor: '14',
        });
      const wx = {
        api: {
          messages: { listThreadMessages: history, getMessage },
          events: { listEvents: events },
        },
      } as unknown as WxService;
      store.configureRag('a', 'team@chatroom', 'enable');
      await new BotRagIndexer(store, wx).tick(now);
      store.onModuleDestroy();
      store = new BotStore(dbConfig);
      const worker = new BotRagIndexer(store, wx);
      await worker.tick(now + 3000);
      expect(history.mock.calls[1][0].query.pageQuery.cursor).toBe('page2');
      await worker.tick(now + 20_000);
      expect(events.mock.calls[0][0].query.eventQuery.after).toBe('10');
      expect(getMessage).toHaveBeenCalledTimes(2);
      expect(store.searchRag('a', 'team@chatroom', '周末')).toEqual([]);
      expect(
        store.searchRag('a', 'team@chatroom', '工具').map((hit) => hit.message),
      ).toEqual(['m2']);
      const scope = store.ragStrategy('a', 'team@chatroom')!;
      expect(store.ragCheckpoint(scope.id)).toBe('14');
    } finally {
      store.onModuleDestroy();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the old vector profile active until the replacement is complete', () => {
    const store = new BotStore(config);
    try {
      store.configureRag('a', 'friend', 'enable');
      const first = store.nextRag(now)!;
      store.saveRagPage(
        first,
        null,
        [
          { id: '1', body: '第一条', sender: 'friend', at: now },
          { id: '2', body: '第二条', sender: 'friend', at: now },
        ],
        [],
        now,
      );
      const scope = store.nextVectorScope(now)!;
      const rows = store
        .unembedded(scope.id, 'old')
        .map((row) => ({ ...row, vector: vector([1, 0]) }));
      store.saveVectors(scope, 'old', rows);
      store.activateRagProfile(scope, 'old');
      store.saveVectors(scope, 'new', rows.slice(0, 1));
      store.activateRagProfile(scope, 'new');
      expect(store.activeRagProfile(scope.id)).toBe('old');
      store.saveVectors(scope, 'new', rows.slice(1));
      store.activateRagProfile(scope, 'new');
      expect(store.activeRagProfile(scope.id)).toBe('new');
      expect(store.hasVectors(scope.id, 'old')).toBe(false);
      store.configureRag('a', 'friend', 'clear');
      store.configureRag('a', 'friend', 'enable');
      store.saveRagPage(
        scope,
        null,
        [{ id: 'stale', body: '过期任务', sender: 'friend', at: now }],
        [],
        now,
      );
      expect(store.searchRag('a', 'friend', '过期')).toEqual([]);
    } finally {
      store.onModuleDestroy();
    }
  });

  it('probes with fixed text, uses the verified backup, and never submits local-only history', async () => {
    const store = new BotStore(config);
    const api = {
      ...config,
      bot: {
        ...config.bot!,
        ragEmbedding: {
          baseUrl: 'https://embedding.example/v1',
          model: 'embed-v1',
          key: 'fixture',
        },
      },
    };
    const fetch = jest.spyOn(global, 'fetch');
    const service = new BotRagEmbedding(
      api,
      store,
      new BotProviders(api, store),
    );
    try {
      fetch.mockImplementation(() =>
        Promise.resolve(
          Response.json({ data: [{ index: 0, embedding: [1, 0] }] }),
        ),
      );
      await expect(service.test('backup')).resolves.toMatchObject({
        state: 'supported',
        dimensions: 2,
      });
      expect(fetch.mock.calls[0][1]?.body).toBe(
        JSON.stringify({ model: 'embed-v1', input: ['向量化能力检测'] }),
      );
      const bot = emptyConfig();
      bot.replyProviders = { chat: { provider: 'deepseek' } };
      store.save('a', 0, bot);
      store.configureRag('a', 'friend', 'enable', 'auto');
      store.saveRagPage(
        store.nextRag(now)!,
        null,
        [{ id: 'm', body: '单车活动', sender: 'friend', at: now }],
        [],
        now,
      );
      await service.tick(now);
      const hit = await service.search('a', 'friend', '骑行');
      expect(hit[0]?.message).toBe('m');
      expect(fetch).toHaveBeenCalledTimes(3);
      store.configureRag('a', 'friend', 'enable', 'local');
      await service.search('a', 'friend', '单车');
      expect(fetch).toHaveBeenCalledTimes(3);
    } finally {
      service.onModuleDestroy();
      store.onModuleDestroy();
      fetch.mockRestore();
    }
  });

  it('injects only matching scope context before generating a reply', async () => {
    const store = new BotStore(config);
    try {
      store.configureRag('a', 'friend', 'enable');
      store.saveRagPage(
        store.nextRag(now)!,
        null,
        [
          { id: 'older', body: '定在公园骑车', sender: 'friend', at: now },
          {
            id: 'current',
            body: '现在去哪里骑车？',
            sender: 'friend',
            at: now,
          },
        ],
        [],
        now,
      );
      const generate = jest.fn(() => Promise.resolve('去公园。'));
      const bot = new BotService(store, {
        status: { chatModel: 'fixture' },
        modelKey: 'fixture',
        generate,
      } as unknown as BotModel);
      const input = {
        text: '骑车',
        mentioned: false,
        kind: 'direct' as const,
        conversationId: 'friend',
        senderId: 'friend',
        messageId: 'current',
      };
      await bot.reply('a', emptyConfig(), 0, input, true);
      expect(generate).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining('older'),
        'fixture',
        'openai',
        undefined,
        undefined,
        {},
      );
      expect(generate).not.toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining('current'),
        'fixture',
        'openai',
        undefined,
        undefined,
        {},
      );
    } finally {
      store.onModuleDestroy();
    }
  });

  it('keeps the same history prefix across question, speaker and RAG changes', async () => {
    const store = new BotStore(config);
    try {
      const thread = 'team@chatroom';
      store.configureRag('a', thread, 'enable');
      store.saveRagPage(
        store.nextRag(now)!,
        null,
        [
          { id: 'hit1', at: now, sender: 'wxid_one', body: '单车约定' },
          { id: 'hit2', at: now, sender: 'wxid_two', body: '游泳地点' },
        ],
        [],
        now,
      );
      const items = [
        { ...msg('2', '第二条'), senderId: 'wxid_two' },
        { ...msg('1', '第一条'), senderId: 'wxid_one' },
      ];
      const wx = {
        api: {
          messages: { listThreadMessages: () => Promise.resolve({ items }) },
        },
      } as unknown as WxService;
      const generate = jest.fn<Promise<string>, [string, string]>(() =>
        Promise.resolve('收到。'),
      );
      const model = {
        status: { chatModel: 'fixture' },
        modelKey: 'fixture',
        generate,
      } as unknown as BotModel;
      const bot = new BotService(
        store,
        model,
        undefined,
        new BotRagIndexer(store, wx),
      );
      for (const [senderId, text] of [
        ['wxid_one', '单车'],
        ['wxid_two', '游泳'],
      ]) {
        await bot.reply(
          'a',
          emptyConfig(),
          0,
          {
            kind: 'group',
            conversationId: thread,
            messageId: 'trigger',
            senderId,
            text,
            mentioned: true,
          },
          true,
          true,
        );
      }
      const [[firstSystem, first], [secondSystem, second]] =
        generate.mock.calls;
      expect(firstSystem).toBe(secondSystem);
      const prefix = (payload: string) =>
        payload.split(',"recentSpeakers":')[0];
      expect(prefix(first)).toContain('第一条');
      expect(prefix(first)).toContain('第二条');
      expect(prefix(first)).toBe(prefix(second));
      expect(prefix(first)).not.toMatch(/单车|游泳|clock|当前发言人/u);
      expect(first).toContain('单车约定');
      expect(second).toContain('游泳地点');
      expect(first + second).not.toContain('wxid_');
      expect(JSON.parse(first)).toMatchObject({
        recentSpeakers: [
          { speakerKey: 's1', sender: '当前发言人' },
          { speakerKey: 's2', sender: '群成员' },
        ],
      });
      expect(JSON.parse(second)).toMatchObject({
        recentSpeakers: [
          { speakerKey: 's1', sender: '群成员' },
          { speakerKey: 's2', sender: '当前发言人' },
        ],
      });
    } finally {
      store.onModuleDestroy();
    }
  });

  it('reads recent chat directly from wx before the index is built, without repeating the trigger', async () => {
    const store = new BotStore(config);
    try {
      store.configureRag('a', 'friend', 'enable');
      const listThreadMessages = jest.fn(() =>
        Promise.resolve({
          items: Array.from({ length: 51 }, (_, i) =>
            msg(String(i), `消息 ${i}`, 'a', 'friend'),
          ),
        }),
      );
      const wx = {
        api: { messages: { listThreadMessages } },
      } as unknown as WxService;
      const generate = jest.fn<Promise<string>, [string, string]>(() =>
        Promise.resolve('收到。'),
      );
      const model = {
        status: { chatModel: 'fixture' },
        modelKey: 'fixture',
        generate,
      } as unknown as BotModel;
      const bot = new BotService(
        store,
        model,
        undefined,
        new BotRagIndexer(store, wx),
      );
      const input = {
        text: '这条是触发消息',
        mentioned: false,
        kind: 'direct' as const,
        conversationId: 'friend',
        senderId: 'friend',
        messageId: '0',
      };
      await bot.reply('a', emptyConfig(), 0, input, true, true);
      const payload = JSON.parse(generate.mock.calls[0][1]) as {
        recentMessages: { id: string }[];
      };
      expect(listThreadMessages).toHaveBeenCalledWith(
        expect.objectContaining({
          path: { a: 'a', thread: 'friend' },
          query: { pageQuery: { limit: 51 } },
        }),
      );
      expect(payload.recentMessages).toHaveLength(50);
      expect(payload.recentMessages[0].id).toBe('50');
      expect(payload.recentMessages.at(-1)?.id).toBe('1');
      expect(store.searchRag('a', 'friend', '消息')).toEqual([]);
    } finally {
      store.onModuleDestroy();
    }
  });

  it('keeps the group prefix when new wx messages move the old 50-message boundary', async () => {
    const store = new BotStore(config);
    try {
      const thread = 'team@chatroom';
      store.configureRag('a', thread, 'enable');
      const items = Array.from({ length: 51 }, (_, i) =>
        msg(String(i), `群消息${i}`),
      ).reverse();
      const listThreadMessages = jest.fn(() =>
        Promise.resolve({ items: [...items] }),
      );
      const wx = {
        api: { messages: { listThreadMessages } },
      } as unknown as WxService;
      const index = new BotRagIndexer(store, wx);
      const first = await index.recent('a', thread, '50');
      items.unshift(msg('51', '本轮触发内容'));
      const second = await index.recent('a', thread, '51');
      expect(first).toHaveLength(50);
      expect(second.slice(0, 50)).toEqual(first);
      expect(second.at(-1)?.id).toBe('50');
      expect(second.some((item) => item.id === '51')).toBe(false);
      store.configureRag('a', thread, 'pause');
      expect(await index.recent('a', thread, '51')).toEqual([]);
    } finally {
      store.onModuleDestroy();
    }
  });

  it('restores the precise group prefix from SQLite and purges recalled content and cleared scopes', () => {
    const directory = mkdtempSync(join(tmpdir(), 'wechat-group-context-'));
    const settings = {
      ...config,
      bot: { ...config.bot!, db: join(directory, 'bot.sqlite') },
    };
    const thread = 'team@chatroom';
    let store = new BotStore(settings);
    try {
      store.configureRag('a', thread, 'enable');
      const before = store.ragStrategy('a', thread)!;
      const records = Array.from({ length: 55 }, (_, i) => ({
        id: String(i),
        at: now + i,
        sender: 'member',
        body: '历史'.repeat(130) + i,
      }));
      store.mergeGroupContext(
        'a',
        thread,
        before,
        records.slice(0, 50),
        [],
        '50',
        now,
      );
      const first = store.mergeGroupContext(
        'a',
        thread,
        before,
        records,
        [],
        'trigger',
        now,
      );
      expect(first.some((item) => item.excerpt)).toBe(true);
      store.onModuleDestroy();
      store = new BotStore(settings);
      const scope = store.ragStrategy('a', thread)!;
      expect(
        store.mergeGroupContext('a', thread, scope, [], [], 'trigger', now),
      ).toEqual(first);
      expect(
        store.mergeGroupContext('b', thread, scope, [], [], 'trigger', now),
      ).toEqual([]);
      const recalled = first.find((item) => item.excerpt)!;
      store.saveRagPage(store.nextRag(now)!, null, [], [recalled.id], now);
      expect(
        store.mergeGroupContext('a', thread, scope, [], [], 'trigger', now),
      ).toEqual(first.filter((item) => item.id !== recalled.id));
      store.configureRag('a', thread, 'pause');
      expect(
        store.mergeGroupContext(
          'a',
          thread,
          scope,
          records,
          [],
          'trigger',
          now,
        ),
      ).toEqual([]);
      store.configureRag('a', thread, 'enable');
      expect(
        store.mergeGroupContext(
          'a',
          thread,
          store.ragStrategy('a', thread)!,
          [],
          [],
          'trigger',
          now,
        ),
      ).toEqual([]);
      store.configureRag('a', thread, 'clear');
      expect(store.ragStrategy('a', thread)).toBeUndefined();
    } finally {
      store.onModuleDestroy();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
