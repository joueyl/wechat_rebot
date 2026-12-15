import {
  emptyConfig,
  newConversation,
  parseConfig,
  resolveRules,
  type Incoming,
} from './bot-rules';
import { BotStore, vector } from './bot-store';
import { BotService, splitText } from './bot-service';
import { BotWorker } from './bot-worker';
import { BotMentions, decodeMentionReply } from './bot-mentions';
import type { BotModel } from './bot-model';
import type { WxLoginService } from '../wx/login/wx-login.service';
import type { WxService } from '../wx/wx.service';
import { readApiConfig } from '../config/api-config';

const input: Incoming = {
  kind: 'group',
  conversationId: 'room-a@chatroom',
  senderId: 'member-a',
  messageId: 'saved-1',
  mentioned: true,
  text: '@助手\u2005/查 归还设备',
};

function setup() {
  const config = emptyConfig();
  config.personas = [
    { id: 'general', name: '默认人设', enabled: true, prompt: '账号人设' },
    { id: 'group', name: '群人设', enabled: true, prompt: '群人设' },
  ];
  config.defaults.personaId = 'general';
  config.defaults.libraries = ['public', 'private'];
  config.libraries = [
    { id: 'public', name: '公开库', kind: 'account', target: '' },
    { id: 'private', name: '私聊库', kind: 'direct', target: 'member-a' },
    { id: 'room-a', name: '群 A', kind: 'group', target: 'room-a@chatroom' },
    { id: 'room-b', name: '群 B', kind: 'group', target: 'room-b@chatroom' },
  ];
  config.conversations.push({
    ...config.defaults,
    respond: 'default',
    enabled: true,
    kind: 'group',
    target: input.conversationId,
    personaId: 'group',
    supplement: '群内补充',
    libraries: ['public', 'private', 'room-a', 'room-b'],
  });
  config.members.push({
    groupId: input.conversationId,
    senderId: input.senderId,
    supplement: '组长补充',
  });
  config.commands.push(
    {
      token: '/查',
      kind: 'account',
      target: '',
      enabled: true,
      action: 'rag',
      template: '',
      libraries: ['public', 'private', 'room-a', 'room-b'],
    },
    {
      token: '/帮助',
      kind: 'account',
      target: '',
      enabled: true,
      action: 'fixed',
      template: '默认帮助',
      libraries: null,
    },
    {
      token: '/帮助',
      kind: 'group',
      target: input.conversationId,
      enabled: false,
      action: 'fixed',
      template: '',
      libraries: null,
    },
  );
  return config;
}

describe('Bot rules and sqlite-vec RAG', () => {
  it('disables all replies for only the selected conversation and preserves defaults', () => {
    const config = setup();
    config.defaults.mode = 'rag';
    config.conversations[0].enabled = false;
    const other = newConversation('group', 'room-b@chatroom');
    config.conversations.push(other);
    expect(resolveRules(config, { ...input, text: '/帮助' }).skip).toBe(
      'conversation_disabled',
    );
    expect(
      resolveRules(config, {
        ...input,
        conversationId: other.target,
        text: '/帮助',
      }),
    ).toMatchObject({ skip: '', action: 'fixed' });
    expect(
      resolveRules(config, {
        ...input,
        conversationId: other.target,
        text: '普通消息',
      }),
    ).toMatchObject({ skip: '', action: 'rag' });
    expect(
      parseConfig({
        ...config,
        conversations: [{ ...other, enabled: undefined, respond: 'off' }],
      }).conversations[0],
    ).toMatchObject({ enabled: false, mode: 'inherit', respond: 'default' });
  });

  it('resolves persona, commands and evidence permissions in the exact conversation', () => {
    const config = parseConfig(setup());
    const group = resolveRules(config, input);
    expect(group).toMatchObject({
      question: '归还设备',
      command: '/查',
      personaName: '群人设',
      memberApplied: true,
      authorized: ['public', 'room-a'],
    });
    expect(group.system).toContain('组长补充');
    const another = resolveRules(config, {
      ...input,
      conversationId: 'room-b@chatroom',
    });
    expect(another).toMatchObject({
      personaName: '默认人设',
      memberApplied: false,
      authorized: ['public'],
    });
    expect(resolveRules(config, { ...input, text: '/帮助' }).skip).toBe(
      'command_disabled',
    );
    expect(resolveRules(config, { ...input, text: '/查找' }).skip).toBe(
      'unknown_command',
    );
    expect(
      resolveRules(config, { ...input, text: '没有 @', mentioned: false }).skip,
    ).toBe('not_triggered');
    expect(
      resolveRules(config, { ...input, text: '@伪造 /查', mentioned: false })
        .skip,
    ).toBe('not_triggered');
  });

  it('does not allow dangling or disabled persona references', () => {
    const c = setup();
    c.personas[0].enabled = false;
    expect(() => parseConfig(c)).toThrow();
  });

  it('filters account, library, publication and model before ranking and prevents unsafe visibility changes', () => {
    const store = new BotStore(readApiConfig({ NODE_ENV: 'test' }));
    try {
      const c = setup();
      for (const account of ['a', 'b']) store.save(account, 0, c);
      const put = (
        account: string,
        id: string,
        lib: string,
        model: string,
        embedding: number[],
      ) =>
        store.publish(
          account,
          store.read(account).revision,
          id,
          lib,
          id,
          id,
          model,
          [{ text: id, embedding: vector(embedding) }],
        );
      put('a', 'allowed', 'room-a', 'zh', [0.8, 0.6]);
      put('a', 'unauthorized', 'private', 'zh', [1, 0]);
      put('a', 'wrong-model', 'room-a', 'en', [1, 0, 0]);
      put('b', 'other-account', 'room-a', 'zh', [1, 0]);
      put('a', 'withdrawn', 'room-a', 'zh', [1, 0]);
      store.withdraw('a', 'withdrawn');
      expect(
        store
          .retrieve('a', ['room-a'], 'zh', vector([1, 0]), 0.4)
          .map((x) => x.body),
      ).toEqual(['allowed']);
      expect(store.retrieve('a', [], 'zh', vector([1, 0]), 1)).toEqual([]);
      const latest = store.read('a');
      latest.config.libraries.find((x) => x.id === 'room-a')!.kind = 'account';
      expect(() => store.save('a', latest.revision, latest.config)).toThrow();
      expect(() => store.save('a', 1, c)).toThrow();
    } finally {
      store.onModuleDestroy();
    }
  });

  it('keeps complete prompt units and rejects nonfinite or zero embeddings', () => {
    expect(splitText('问题：怎么归还？\n答案：预约取件。')).toHaveLength(1);
    expect(
      splitText('甲'.repeat(1200)).every((text) => text.length <= 480),
    ).toBe(true);
    expect(() => vector([0, 0])).toThrow();
    expect(() => vector([1, Infinity])).toThrow();
  });

  it('checks authorization again before sending, deduplicates events and never retries an ambiguous send', async () => {
    const store = new BotStore(readApiConfig({ NODE_ENV: 'test' }));
    try {
      const config = setup();
      config.enabled = true;
      config.commands.unshift({
        token: '/帮助',
        kind: 'group',
        target: 'room-b@chatroom',
        enabled: true,
        action: 'fixed',
        template: '群 B 帮助',
        libraries: null,
      });
      store.save('a', 0, config);
      const model = {
        modelKey: 'test',
        status: { chatModel: 'mock' },
      } as unknown as BotModel;
      const bot = new BotService(store, model);
      const check = jest.fn(() => Promise.resolve({ authenticated: true }));
      const login = { accountForWorkspace: check } as unknown as WxLoginService;
      const send = jest.fn(() => Promise.reject(new Error('timeout')));
      const receipt = jest.fn(() => Promise.reject(new Error('unknown')));
      const message = {
        accountId: 'a',
        threadId: 'room-b@chatroom',
        id: 'm',
        serverId: '9223372036854775807',
        senderId: 'wxid_1',
        direction: 'incoming',
        body: '/帮助',
        type: 1,
        mentions: { self: false },
      };
      const wx = {
        api: {
          messages: {
            getMessage: jest.fn(() => Promise.resolve({ ...message })),
            createSend: send,
            getSendByKey: receipt,
          },
        },
      } as unknown as WxService;
      const worker = new BotWorker(wx, login, bot);
      const event = {
        origin: 'live',
        direction: 'incoming',
        threadId: message.threadId,
        messageId: 'm',
      };
      const at = new Date().toISOString();
      await worker.handle('a', event, at);
      await worker.handle('a', event, at);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          body: {
            threadId: message.threadId,
            text: '群 B 帮助',
            quote: { messageId: 'm', serverId: message.serverId },
          },
        }),
      );
      expect(receipt).toHaveBeenCalledTimes(1);
      expect(store.logs('a')[0].state).toBe('send_unknown');
      message.id = 'm2';
      check.mockImplementationOnce(() => {
        const { revision, config } = store.read('a');
        store.save('a', revision, { ...config, enabled: false });
        return Promise.resolve({ authenticated: true });
      });
      await worker.handle('a', { ...event, messageId: 'm2' }, at);
      expect(store.logs('a').some((log) => log.state === 'not_sent')).toBe(
        true,
      );
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      store.onModuleDestroy();
    }
  });

  it.each([
    { subtype: 57, mentioned: true, expected: 1 },
    { subtype: 57, mentioned: false, expected: 0 },
    { subtype: 5, mentioned: true, expected: 0 },
  ])(
    'handles native quote mentions: %j',
    async ({ subtype, mentioned, expected }) => {
      const store = new BotStore(readApiConfig({ NODE_ENV: 'test' }));
      try {
        const config = setup();
        config.enabled = true;
        store.save('a', 0, config);
        const generate = jest.fn(() => Promise.resolve('收到引用。'));
        const bot = new BotService(store, {
          modelKey: 'test',
          status: { chatModel: 'mock' },
          generate,
        } as unknown as BotModel);
        const threadId = 'room-b@chatroom';
        const send = jest.fn(() => Promise.resolve({ state: 'accepted' }));
        const wx = {
          api: {
            messages: {
              getMessage: () =>
                Promise.resolve({
                  id: 'quote-1',
                  accountId: 'a',
                  threadId,
                  senderId: 'member-a',
                  direction: 'incoming',
                  type: 49,
                  appMessageType: subtype,
                  body: '@助手',
                  mentions: { self: mentioned },
                  serverId: '1234',
                  quote: { state: 'embedded', embeddedText: '/帮助' },
                }),
              createSend: send,
            },
          },
        } as unknown as WxService;
        const login = {
          accountForWorkspace: () => Promise.resolve({ authenticated: true }),
        } as unknown as WxLoginService;
        await new BotWorker(wx, login, bot).handle(
          'a',
          {
            origin: 'live',
            direction: 'incoming',
            threadId,
            messageId: 'quote-1',
          },
          new Date().toISOString(),
        );
        expect(generate).toHaveBeenCalledTimes(expected);
        expect(send).toHaveBeenCalledTimes(expected);
        if (expected) {
          expect(generate).toHaveBeenCalledWith(
            expect.any(String),
            expect.stringContaining(
              '"question":"请回应我引用的消息。","quotedText":"/帮助"',
            ),
            'mock',
            'openai',
          );
          expect(send).toHaveBeenCalledWith(
            expect.objectContaining({
              body: {
                threadId,
                text: '收到引用。',
                quote: { messageId: 'quote-1', serverId: '1234' },
              },
            }),
          );
        }
      } finally {
        store.onModuleDestroy();
      }
    },
  );

  it('only allows three unique model-selected mentions from the current group', () => {
    const candidates = ['alice', 'bob', 'carol', 'dan'].map((id, i) => ({
      id,
      name: id,
      ref: `m${i + 1}`,
    }));
    expect(
      decodeMentionReply(
        '{"text":"请确认","mentionTargets":["outside-id","notify@all","m2","m2","m3","m1","m4"]}',
        candidates,
      ),
    ).toEqual({ text: '请确认', userIds: ['bob', 'carol', 'alice'] });
  });

  it('uses group names instead of WeChat IDs and does not ping ambiguous names', () => {
    const candidates = [
      { id: 'wxid_alice_123', name: '流畅', ref: 'm1' },
      { id: 'wxid_bob_123', name: '小王', ref: 'm2' },
      { id: 'wxid_carol_123', name: '小王', ref: 'm3' },
    ];
    expect(
      decodeMentionReply(
        '@流畅，wxid_alice_123 请和 wxid_unknown 确认。',
        candidates,
      ),
    ).toEqual({ text: '流畅 请和 该成员 确认。', userIds: ['wxid_alice_123'] });
    expect(decodeMentionReply('@小王 请确认。', candidates)).toEqual({
      text: '小王 请确认。',
      userIds: [],
    });
    expect(decodeMentionReply('@wxid_unknown 请确认。', candidates)).toEqual({
      text: '该成员 请确认。',
      userIds: [],
    });
    expect(decodeMentionReply('请 wxid_unknown 确认。', [])).toEqual({
      text: '请 该成员 确认。',
      userIds: [],
    });
  });

  it.each(['structured', 'plain', 'off'] as const)(
    'uses native group mentions for mode %s',
    async (mode) => {
      const enabled = mode !== 'off';
      const store = new BotStore(readApiConfig({ NODE_ENV: 'test' }));
      try {
        const account = 'a';
        const threadId = 'team@chatroom';
        const config = setup();
        config.enabled = true;
        config.conversations.push({
          ...newConversation('group', threadId),
          modelMentions: enabled,
        });
        store.save(account, 0, config);
        const listGroupMembers = jest.fn(() =>
          Promise.resolve({
            items: [
              {
                id: 'wxid_target',
                roomDisplayName: '群名片王',
                nickname: '微信昵称王',
                displayName: '私有备注王',
              },
            ],
          }),
        );
        const send = jest.fn(() => Promise.resolve({ state: 'accepted' }));
        const wx = {
          api: {
            groups: {
              listGroupMembers,
              getGroupMember: () => Promise.resolve({ state: 'unconfirmed' }),
            },
            messages: {
              getMessage: () =>
                Promise.resolve({
                  id: 'group-message',
                  accountId: account,
                  threadId,
                  senderId: 'sender',
                  direction: 'incoming',
                  type: 1,
                  body: '@助手 请让小王确认',
                  mentions: { self: true },
                  serverId: '1234',
                }),
              createSend: send,
            },
          },
        } as unknown as WxService;
        const generate = jest.fn<Promise<string>, [string, string]>(() =>
          Promise.resolve(
            mode === 'structured'
              ? '{"text":"请确认一下","mentionTargets":["m2","outside","notify@all"]}'
              : mode === 'plain'
                ? '@群名片王 请确认一下'
                : '请确认一下',
          ),
        );
        const bot = new BotService(
          store,
          {
            modelKey: 'test',
            status: { chatModel: 'mock' },
            generate,
          } as unknown as BotModel,
          undefined,
          undefined,
          new BotMentions(wx),
        );
        const login = {
          accountForWorkspace: () => Promise.resolve({ authenticated: true }),
        } as unknown as WxLoginService;
        await new BotWorker(wx, login, bot).handle(
          account,
          {
            origin: 'live',
            direction: 'incoming',
            threadId,
            messageId: 'group-message',
          },
          new Date().toISOString(),
        );
        expect(listGroupMembers).toHaveBeenCalledTimes(Number(enabled));
        if (enabled) {
          expect(listGroupMembers).toHaveBeenCalledWith(
            expect.objectContaining({ path: { a: account, room: threadId } }),
          );
          const payload = generate.mock.calls[0][1];
          expect(payload).toContain('群名片王');
          expect(payload).not.toContain('私有备注王');
          expect(payload).not.toContain('wxid_target');
        }
        expect(send).toHaveBeenCalledWith(
          expect.objectContaining({
            body: {
              threadId,
              text: '请确认一下',
              quote: { messageId: 'group-message', serverId: '1234' },
              ...(enabled ? { mentions: { userIds: ['wxid_target'] } } : {}),
            },
          }),
        );
      } finally {
        store.onModuleDestroy();
      }
    },
  );

  it.each(['9223372036854775807', null])(
    'replies to a private message with server ID %s',
    async (serverId) => {
      const store = new BotStore(readApiConfig({ NODE_ENV: 'test' }));
      try {
        const config = setup();
        config.enabled = true;
        store.save('a', 0, config);
        const model = {
          modelKey: 'test',
          status: { chatModel: 'mock' },
        } as unknown as BotModel;
        const bot = new BotService(store, model);
        const login = {
          accountForWorkspace: () => Promise.resolve({ authenticated: true }),
        } as unknown as WxLoginService;
        const send = jest.fn(() => Promise.resolve({ state: 'accepted' }));
        const message = {
          accountId: 'a',
          threadId: 'member-a',
          senderId: 'member-a',
          id: 'saved-1',
          serverId,
          direction: 'incoming',
          body: '/帮助',
          type: 1,
        };
        const wx = {
          api: {
            messages: {
              getMessage: () => Promise.resolve(message),
              createSend: send,
            },
          },
        } as unknown as WxService;
        await new BotWorker(wx, login, bot).handle(
          'a',
          {
            origin: 'live',
            direction: 'incoming',
            threadId: message.threadId,
            messageId: message.id,
          },
          new Date().toISOString(),
        );
        expect(send).toHaveBeenCalledTimes(1);
        expect(store.logs('a')[0].state).toBe('sent');
        expect(send).toHaveBeenCalledWith(
          expect.objectContaining({
            body: {
              threadId: message.threadId,
              text: '默认帮助',
              ...(serverId
                ? { quote: { messageId: message.id, serverId } }
                : {}),
            },
          }),
        );
      } finally {
        store.onModuleDestroy();
      }
    },
  );
});
