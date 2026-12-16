import { readApiConfig } from '../config/api-config';
import { BotModel } from './bot-model';
import { BotProviders } from './bot-providers';
import { chatStream } from '../../test/pi-stream-fixtures';
import type { BotRagIndexer } from './bot-rag';
import { parseLearnedTraits } from './bot-profile-learning';
import { emptyConfig, newConversation, type Incoming } from './bot-rules';
import { BotService } from './bot-service';
import { BotStore } from './bot-store';

const group = 'group@chatroom';
const now = Date.now();
const sender = 'author';
const input: Incoming = {
  kind: 'group',
  conversationId: group,
  messageId: 'current',
  senderId: sender,
  text: '直接说结论就好。',
  receivedAt: now,
  mentioned: true,
};
const messages = Array.from({ length: 5 }, (_, i) => ({
  id: String(i),
  at: now - 1000,
  sender,
  body: '请先给结论' + i,
}));
const config = readApiConfig({
  NODE_ENV: 'test',
  BOT_DEEPSEEK_API_KEY: 'fixture',
});

describe('opt-in group profile learning', () => {
  let store: BotStore;
  beforeEach(() => {
    store = new BotStore(config);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    store.onModuleDestroy();
  });

  function enable(learnProfile: boolean) {
    const rules = emptyConfig();
    rules.enabled = true;
    rules.conversations = [
      { ...newConversation('group', group), profileTool: true },
    ];
    rules.replyProviders = { chat: { provider: 'deepseek' } };
    rules.members = [
      {
        groupId: group,
        senderId: sender,
        supplement: '保留手动偏好',
        profile: { personality: '自述慢热' },
        learnProfile,
      },
    ];
    store.configureRag('a', group, 'enable');
    return store.save('a', 0, rules);
  }

  it('piggybacks inference on one private reply, limits evidence to the speaker and throttles repeats', async () => {
    const revision = enable(true);
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        chatStream('{"text":"好的。","profileTraits":["direct"]}'),
      )
      .mockResolvedValueOnce(
        chatStream({
          tool: 'read_member_profile',
          args: { fields: ['learnedCommunication'] },
        }),
      )
      .mockResolvedValueOnce(chatStream('收到。'))
      .mockRejectedValue(new Error('unexpected request'));
    const model = new BotModel(
      { ...config, bot: { ...config.bot!, live: true } },
      new BotProviders(config, store),
    );
    jest.spyOn(model, 'webSearchAvailable').mockReturnValue(false);
    const timeline = {
      recent: () =>
        Promise.resolve([
          ...messages,
          {
            id: 'foreign',
            sender: 'other',
            at: now - 1000,
            body: '其他成员的内容',
          },
        ]),
    } as unknown as BotRagIndexer;
    const bot = new BotService(store, model, undefined, timeline);
    const rules = store.read('a').config;
    expect(
      (await bot.reply('a', rules, revision, input, true, true)).answer,
    ).toBe('好的。');
    expect(fetch).toHaveBeenCalledTimes(1);
    const payload = (index: number) => {
      const wire = JSON.parse(fetch.mock.calls[index][1]?.body as string) as {
        messages: { role: string; content: { text: string }[] }[];
      };
      return JSON.parse(
        wire.messages.find((msg) => msg.role === 'user')!.content[0].text,
      ) as Record<string, unknown>;
    };
    expect(payload(0)).toMatchObject({
      profileLearning: {
        historyIds: messages.map((item) => item.id),
        includeQuestion: true,
      },
    });
    expect(payload(0).recentMessages).toMatchObject([
      { body: messages[0].body },
      ...messages.slice(1).map(({ body }) => ({ body })),
      { body: '其他成员的内容' },
    ]);
    expect(store.learnedProfile('a', group, sender)).toEqual(['表达通常直接']);
    expect(store.learnedProfile('a', group, 'other')).toEqual([]);
    expect(store.learnedProfile('a', 'different@chatroom', sender)).toEqual([]);
    expect(store.read('a').config.members[0].profile?.personality).toBe(
      '自述慢热',
    );
    await bot.reply('a', rules, revision, input, true, true);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(payload(1)).not.toHaveProperty('learnedCommunication');
    expect(fetch.mock.calls[2][1]?.body).toContain('表达通常直接');
    expect(payload(1)).not.toHaveProperty('profileLearning');
    const updated = store.read('a');
    updated.config.members[0].learnProfile = false;
    store.save('a', updated.revision, updated.config);
    expect(store.learnedProfiles('a')).toEqual([]);
  });

  it('does not reserve unless opted in, and deleting sample evidence prevents a late result restoring it', () => {
    const revision = enable(false);
    expect(
      store.reserveProfileLearning(
        'a',
        group,
        sender,
        revision,
        ['sample'],
        now,
      ),
    ).toBeUndefined();
    const next = store.read('a');
    next.config.members[0].learnProfile = true;
    const active = store.save('a', revision, next.config);
    const pending = store.reserveProfileLearning(
      'a',
      group,
      sender,
      active,
      ['sample'],
      now,
    )!;
    expect(pending).toBeDefined();
    store.saveRagPage(store.nextRag(now)!, null, [], ['sample'], now);
    store.finishProfileLearning('a', active, sender, pending, ['structured']);
    expect(store.learnedProfiles('a')).toEqual([]);
  });

  it('rejects free text, sensitive or unrecognized traits and contradictory labels', () => {
    for (const raw of [
      '{"personality":"外向"}',
      '["健康状况"]',
      '["direct","秘密"]',
      '["concise","detail"]',
    ])
      expect(parseLearnedTraits(raw)).toBeUndefined();
    expect(parseLearnedTraits('["structured","structured"]')).toEqual([
      'structured',
    ]);
  });

  it('lets an administrator edit and pin labels without a learning result overwriting them', () => {
    const revision = enable(true);
    const original = store.reserveProfileLearning(
      'a',
      group,
      sender,
      revision,
      ['original'],
      now,
    )!;
    store.finishProfileLearning('a', revision, sender, original, ['direct']);
    const inFlight = store.reserveProfileLearning(
      'a',
      group,
      sender,
      revision,
      ['new'],
      now + 13 * 60 * 60_000,
    )!;
    const edited = store.editLearnedProfile('a', group, sender, now, [
      'interestReading',
      'structured',
    ]);
    expect(edited).toMatchObject({
      pinned: true,
      traitIds: ['interestReading', 'structured'],
    });
    store.finishProfileLearning('a', revision, sender, inFlight, ['followup']);
    expect(store.learnedProfile('a', group, sender)).toEqual([
      '自述喜欢阅读',
      '偏好分点或按步骤表达',
    ]);
    expect(
      store.reserveProfileLearning(
        'a',
        group,
        sender,
        revision,
        ['another'],
        now + 24 * 60 * 60_000,
      ),
    ).toBeUndefined();
    expect(() =>
      store.editLearnedProfile('a', group, sender, now, ['casual']),
    ).toThrow();
    expect(() =>
      store.editLearnedProfile('other', group, sender, edited.updatedAt, [
        'casual',
      ]),
    ).toThrow();
    const resumed = store.editLearnedProfile(
      'a',
      group,
      sender,
      edited.updatedAt,
      'resume',
    );
    expect(resumed.pinned).toBe(false);
    const fresh = store.reserveProfileLearning(
      'a',
      group,
      sender,
      revision,
      ['after-resume'],
      now + 24 * 60 * 60_000,
    )!;
    store.finishProfileLearning('a', revision, sender, fresh, ['casual']);
    expect(store.learnedProfile('a', group, sender)).toEqual([
      '表达通常较口语化',
    ]);
    store.clearLearnedProfile('a', group, sender);
    expect(store.learnedProfiles('a')).toEqual([]);
  });

  it.each([
    ['group', group],
    ['direct', sender],
  ] as const)(
    'learns from the %s conversation switch without a manual member record',
    async (kind, thread) => {
      const rules = emptyConfig();
      rules.enabled = true;
      rules.replyProviders = { chat: { provider: 'deepseek' } };
      rules.conversations = [
        {
          ...newConversation(kind, thread),
          learnProfile: true,
          profileTool: true,
        },
      ];
      store.configureRag('a', thread, 'enable');
      const rev = store.save('a', 0, rules);
      const fetch = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          chatStream(
            '{"text":"好的。","profileTraits":["direct","interestCycling"]}',
          ),
        );
      const model = new BotModel(
        { ...config, bot: { ...config.bot!, live: true } },
        new BotProviders(config, store),
      );
      jest.spyOn(model, 'webSearchAvailable').mockReturnValue(false);
      const timeline = {
        recent: () => Promise.resolve(messages),
      } as unknown as BotRagIndexer;
      const bot = new BotService(store, model, undefined, timeline);
      expect(
        (
          await bot.reply(
            'a',
            store.read('a').config,
            rev,
            { ...input, kind, conversationId: thread },
            true,
            true,
          )
        ).answer,
      ).toBe('好的。');
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(store.learnedProfileData('a', thread, sender)).toEqual({
        learnedCommunication: ['表达通常直接'],
        learnedInterests: ['自述喜欢骑行'],
      });
      expect(store.learnedProfiles('a')[0].groupId).toBe(thread);
      const next = store.read('a');
      next.config.conversations[0].learnProfile = false;
      store.save('a', rev, next.config);
      expect(store.learnedProfiles('a')).toEqual([]);
    },
  );
});
