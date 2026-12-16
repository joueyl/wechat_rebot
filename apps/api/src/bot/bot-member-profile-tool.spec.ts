import { chatStream } from '../../test/pi-stream-fixtures';
import { readApiConfig } from '../config/api-config';
import { BotModel } from './bot-model';
import { BotMentions } from './bot-mentions';
import type { WxService } from '../wx/wx.service';
import { BotProviders } from './bot-providers';
import { emptyConfig, newConversation, type Incoming } from './bot-rules';
import { BotService } from './bot-service';
import { BotStore } from './bot-store';

describe('on-demand profile tool', () => {
  const cfg = readApiConfig({
    NODE_ENV: 'test',
    BOT_DEEPSEEK_API_KEY: 'fixture',
  });
  const group = 'team@chatroom';
  let store: BotStore;
  let service: BotService;
  const resolver = jest.fn<
    Promise<string | undefined>,
    Parameters<BotMentions['memberByPublicName']>
  >();
  const input = (
    kind: Incoming['kind'],
    conversationId: string,
    senderId: string,
  ): Incoming => ({
    kind,
    conversationId,
    senderId,
    receivedAt: Date.now(),
    messageId: 'current',
    text: '按我的兴趣推荐一本书',
    mentioned: true,
  });

  beforeEach(() => {
    resolver.mockReset().mockResolvedValue('member');
    store = new BotStore(cfg);
    const mentions = new BotMentions({} as WxService);
    jest.spyOn(mentions, 'memberByPublicName').mockImplementation(resolver);
    service = new BotService(
      store,
      new BotModel(cfg, new BotProviders(cfg, store)),
      undefined,
      undefined,
      mentions,
    );
    const config = emptyConfig();
    config.replyProviders = { chat: { provider: 'deepseek' } };
    config.conversations = [
      {
        ...newConversation('group', group),
        profileTool: true,
        peerProfileTool: true,
      },
      {
        ...newConversation('direct', 'member'),
        profileTool: true,
        profile: { interests: '联系人爱好科幻', notes: '联系人备注秘密' },
      },
    ];
    config.members = [
      {
        groupId: group,
        senderId: 'member',
        supplement: '',
        profile: {
          interests: '群内爱好骑行',
          personality: '自述慢热记录',
          notes: '群备注秘密',
        },
      },
    ];
    store.save('a', 0, config);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    store.onModuleDestroy();
  });

  function body(call: Parameters<typeof fetch>[], index: number) {
    return call[index][1]?.body as string;
  }

  it.each([
    ['group', group, '群内爱好骑行', '联系人爱好科幻'],
    ['direct', 'member', '联系人爱好科幻', '群内爱好骑行'],
  ] as const)(
    'returns only requested fields of the current %s sender in the follow-up',
    async (kind, thread, allowed, denied) => {
      const fetch = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          chatStream({
            tool: 'read_member_profile',
            args: { fields: ['interests'] },
          }),
        )
        .mockResolvedValueOnce(chatStream('建议读一本相关主题的书。'))
        .mockRejectedValue(new Error('unexpected request'));
      const { config, revision } = store.read('a');
      expect(
        (
          await service.reply(
            'a',
            config,
            revision,
            input(kind, thread, 'member'),
            true,
            true,
          )
        ).state,
      ).toBe('generated');
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(body(fetch.mock.calls, 0)).toContain('read_member_profile');
      expect(body(fetch.mock.calls, 0)).not.toContain(allowed);
      expect(body(fetch.mock.calls, 1)).toContain(allowed);
      expect(body(fetch.mock.calls, 1)).not.toContain(denied);
      expect(body(fetch.mock.calls, 1)).not.toMatch(/备注秘密|自述慢热记录/);
    },
  );

  it('does not expose a profile to other senders, groups, or public search', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(chatStream('普通回复'))
      .mockResolvedValueOnce(chatStream('普通回复'))
      .mockResolvedValueOnce(
        chatStream({ tool: 'request_web_search', args: {} }),
      )
      .mockResolvedValueOnce(
        chatStream({ query: '公开天气', confidence: 'low' }),
      )
      .mockRejectedValue(new Error('unexpected request'));
    const { config, revision } = store.read('a');
    await service.reply(
      'a',
      config,
      revision,
      input('group', group, 'other'),
      true,
      true,
    );
    await service.reply(
      'a',
      config,
      revision,
      input('group', 'different@chatroom', 'member'),
      true,
      true,
    );
    await service.reply(
      'a',
      config,
      revision,
      { ...input('group', group, 'member'), text: '天气怎么样' },
      true,
      true,
    );
    expect(fetch).toHaveBeenCalledTimes(4);
    for (const i of [0, 1, 3])
      expect(body(fetch.mock.calls, i)).not.toContain('read_member_profile');
    for (const request of fetch.mock.calls)
      expect(request[1]?.body).not.toMatch(
        /群内爱好骑行|联系人爱好科幻|备注秘密/,
      );
  });

  it('shares only allowed fields for an explicitly named member when the group permits it', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        chatStream({
          tool: 'read_shared_group_profile',
          args: { name: '小明' },
        }),
      )
      .mockResolvedValueOnce(chatStream('小明是骑行领队。'));
    const { config, revision } = store.read('a');
    await service.reply(
      'a',
      config,
      revision,
      { ...input('group', group, 'guest'), text: '查看小明的公开简介' },
      true,
      true,
    );
    expect(resolver).toHaveBeenCalledWith(
      'a',
      group,
      '小明',
      expect.anything(),
    );
    expect(body(fetch.mock.calls, 0)).not.toContain('群内爱好骑行');
    expect(body(fetch.mock.calls, 1)).toContain('群内爱好骑行');
    expect(body(fetch.mock.calls, 1)).not.toMatch(/备注秘密|联系人爱好科幻/);
  });

  it('honors the master and peer switches and removes the stored profile on deletion', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(chatStream('普通回复')));
    function save(off: boolean) {
      const { config, revision } = store.read('a');
      const groupRule = config.conversations.find(
        (item) => item.kind === 'group',
      )!;
      groupRule.profileTool = !off;
      groupRule.peerProfileTool = off;
      store.save('a', revision, config);
    }
    for (const off of [true, false]) {
      save(off);
      const { config, revision } = store.read('a');
      await service.reply(
        'a',
        config,
        revision,
        input('group', group, 'member'),
        true,
        true,
      );
    }
    expect(body(fetch.mock.calls, 0)).not.toContain('read_member_profile');
    expect(body(fetch.mock.calls, 0)).not.toContain(
      'read_shared_group_profile',
    );
    expect(body(fetch.mock.calls, 1)).toContain('read_member_profile');
    expect(body(fetch.mock.calls, 1)).not.toContain(
      'read_shared_group_profile',
    );
    const { config, revision } = store.read('a');
    config.members = [];
    config.conversations.find((item) => item.kind === 'direct')!.profile =
      undefined;
    store.save('a', revision, config);
    expect(store.read('a').config.members).toEqual([]);
    expect(
      store
        .read('a')
        .config.conversations.find((item) => item.kind === 'direct')?.profile,
    ).toBeUndefined();
  });
});
