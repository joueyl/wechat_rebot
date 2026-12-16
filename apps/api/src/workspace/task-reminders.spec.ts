import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BotModel } from '../bot/bot-model';
import { emptyConfig, newConversation } from '../bot/bot-rules';
import { BotService } from '../bot/bot-service';
import { BotStore } from '../bot/bot-store';
import { BotWorker } from '../bot/bot-worker';
import { readApiConfig } from '../config/api-config';
import { WxLoginService } from '../wx/login/wx-login.service';
import { WxService } from '../wx/wx.service';
import { TaskReminders } from './task-reminders';
import { randomUUID } from 'node:crypto';
import { chatStream } from '../../test/pi-stream-fixtures';
import { BotProviders } from '../bot/bot-providers';
import { chinaTime, webTime } from './task-time';
import { WorkspaceStore } from './workspace-store';

const now = Date.parse('2026-12-16T23:55:10+08:00');
const group = 'room@chatroom';
const schedule = {
  kind: 'group',
  thread: group,
  member: 'member',
  minutes: 10,
  trigger: '带好材料',
};

describe('one-shot reminder times', () => {
  it.each([1, 5, 10, 30, 60, 120, 1440])(
    'adds %i minutes to the original event time',
    (minutes) => {
      expect(webTime(undefined, minutes, now)).toBe(now + minutes * 60000);
    },
  );
  it('validates Beijing clock times, invalid dates and elapsed times', () => {
    expect(chinaTime(webTime('2026-12-17T15:30', undefined, now)!)).toBe(
      '2026-12-17 15:30:00',
    );
    expect(webTime('2026-12-16T09:00', undefined, now)).toBeUndefined();
    expect(webTime(undefined, 0, now)).toBeUndefined();
    expect(webTime('2027-02-29T12:00', undefined, now)).toBeUndefined();
    expect(webTime('2027-02-28T12:00', 5, now)).toBeUndefined();
    expect(webTime('2026-12-17T00:00', undefined, now)).toBe(now + 290000);
  });
});

describe('durable workspace reminders', () => {
  const config = readApiConfig({
    NODE_ENV: 'test',
    BOT_DEEPSEEK_API_KEY: randomUUID(),
  });
  const live = { ...config, bot: { ...config.bot!, live: true } };
  const send = jest.fn(() => Promise.resolve({ state: 'accepted' }));
  const receipt = jest.fn(() => Promise.reject(new Error('unknown')));
  const xiaoming = {
    id: 'other',
    nickname: '小明',
    roomDisplayName: '明同学',
    displayName: '私人备注',
  };
  const roster = jest.fn<
    Promise<{
      items: (typeof xiaoming)[];
      nextCursor?: string;
      coverage?: { partial: boolean };
    }>,
    []
  >(() => Promise.resolve({ items: [xiaoming] }));
  const lookup = jest.fn(() =>
    Promise.resolve({
      groupId: group,
      state: 'present',
      member: { id: 'member', displayName: '小明' },
    }),
  );
  const account = jest.fn(() => Promise.resolve({ authenticated: true }));
  const login = { accountForWorkspace: account } as unknown as WxLoginService;
  const message = {
    accountId: 'a',
    threadId: group,
    senderId: 'member',
    id: 'msg',
    serverId: '1234',
    direction: 'incoming',
    type: 1,
    body: '@助手 10分钟后提醒我喝水',
    mentions: { self: true },
  };
  const wx = {
    api: {
      groups: {
        listGroupMembers: roster,
        getGroup: () => Promise.resolve({ id: group, displayName: '项目组' }),
        getGroupMember: lookup,
      },
      contacts: {
        getContact: () =>
          Promise.resolve({ id: 'friend', displayName: '联系人' }),
      },
      messages: {
        createSend: send,
        getSendByKey: receipt,
        getMessage: () => Promise.resolve(message),
      },
    },
  } as unknown as WxService;
  let bot: BotStore;
  let db: WorkspaceStore;
  let reminders: TaskReminders;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ now });
    bot = new BotStore(config);
    const rules = emptyConfig();
    rules.enabled = true;
    rules.replyProviders = { chat: { provider: 'deepseek' } };
    rules.defaults.supplement = '私有系统提示';
    rules.conversations.push({
      ...newConversation('group', group),
      modelMentions: true,
    });
    bot.save('a', 0, rules);
    db = new WorkspaceStore(config);
    reminders = new TaskReminders(db, bot, wx, login, live);
  });
  afterEach(() => {
    reminders.onModuleDestroy();
    db.onModuleDestroy();
    bot.onModuleDestroy();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('creates only from triggered incoming messages, acknowledges and pings only the sender at due time', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        chatStream({ tool: 'request_reminders', args: {} }),
      )
      .mockResolvedValueOnce(
        chatStream({
          tool: 'create_reminder',
          args: { minutes: 10, title: '喝水' },
        }),
      )
      .mockRejectedValue(new Error('unexpected'));
    const service = new BotService(
      bot,
      new BotModel(live, new BotProviders(live, bot)),
      undefined,
      undefined,
      undefined,
      undefined,
      reminders,
    );
    const worker = new BotWorker(wx, login, service);
    const receive = (id: string) => {
      message.id = id;
      return worker.handle(
        'a',
        {
          origin: 'live',
          direction: 'incoming',
          threadId: group,
          messageId: id,
        },
        new Date(now).toISOString(),
      );
    };
    message.mentions.self = false;
    await receive('ignored');
    expect(db.read('a').tasks).toHaveLength(0);
    message.mentions.self = true;
    await receive('msg');
    await receive('msg');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1]?.body).toContain('私有系统提示');
    expect(fetch.mock.calls[0][1]?.body).toContain('request_reminders');
    expect(fetch.mock.calls[0][1]?.body).toContain('request_web_search');
    const body = fetch.mock.calls[1][1]?.body as string;
    for (const name of [
      'create_reminder',
      'update_reminder',
      'cancel_reminder',
      'list_reminders',
    ])
      expect(body).toContain(name);
    expect(body).not.toContain('私有系统提示');
    expect(send).toHaveBeenCalledTimes(1);
    expect(db.read('a').tasks).toMatchObject([
      {
        title: '喝水',
        reminder: { at: now + 600000, member: 'member', source: 'chat' },
      },
    ]);
    expect(db.read('b').tasks).toEqual([]);
    expect(JSON.stringify(bot.logs('a'))).not.toContain('喝水');
    jest.setSystemTime(now + 600000);
    await reminders.tick();
    await reminders.tick();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        body: {
          threadId: group,
          text: '待办提醒：喝水\n触发时间：2026-12-17 00:05:10（北京时间）\n触发项：喝水',
          mentions: { userIds: ['member'] },
          quote: { messageId: 'msg', serverId: '1234' },
        },
      }),
    );
  });

  it('lets Pi choose all four operations without search, isolating the author, group and private context', async () => {
    const model = new BotModel(live, new BotProviders(live, bot));
    jest.spyOn(model, 'webSearchAvailable').mockReturnValue(false);
    const service = new BotService(
      bot,
      model,
      undefined,
      undefined,
      undefined,
      undefined,
      reminders,
    );
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('unexpected request'));
    const { config: rules, revision } = bot.read('a');
    const turn = async (
      text: string,
      tool: string,
      args: Record<string, unknown>,
      senderId = 'member',
      conversationId = group,
    ) => {
      fetch
        .mockResolvedValueOnce(
          chatStream({ tool: 'request_reminders', args: {} }),
        )
        .mockResolvedValueOnce(chatStream({ tool, args }));
      const result = await service.reply(
        'a',
        rules,
        revision,
        {
          kind: 'group',
          conversationId,
          senderId,
          text,
          mentioned: true,
          receivedAt: now,
          messageId: randomUUID(),
        },
        true,
        true,
      );
      expect(result.state).toBe('task');
      return result.answer;
    };
    lookup.mockResolvedValueOnce({
      groupId: group,
      state: 'present',
      member: xiaoming,
    });
    expect(
      await turn('怕我忘了，过半小时叫小明把合同带过来', 'create_reminder', {
        title: '带合同',
        memberName: '小明',
        minutes: 30,
      }),
    ).toContain('00:25:10');
    const list = await turn('还有什么事情没到时间？', 'list_reminders', {});
    expect(list).toContain('带合同');
    expect(
      await turn('看我的待办', 'list_reminders', {}, 'other'),
    ).not.toContain('带合同');
    expect(
      await turn(
        '看我的待办',
        'list_reminders',
        {},
        'member',
        'another@chatroom',
      ),
    ).not.toContain('带合同');
    expect(
      await turn('取消带合同', 'cancel_reminder', { ref: '带合同' }, 'other'),
    ).toContain('未操作');
    expect(
      await turn('带合同改到明天九点', 'update_reminder', {
        ref: '带合同',
        time: '2026-12-17T09:00',
      }),
    ).toContain('09:00:00');
    expect(db.read('a').tasks[0].reminder).toMatchObject({
      member: 'other',
      at: Date.parse('2026-12-17T09:00+08:00'),
    });
    expect(db.ready(now + 1800000)).toHaveLength(0);
    const ref = list.match(/#[a-f0-9]{8}/u)![0];
    expect(await turn('取消 ' + ref, 'cancel_reminder', { ref })).toContain(
      '已取消',
    );
    expect(db.read('a').tasks[0].reminder?.delivery).toBe('cancelled');
    expect(db.ready(now + 86400000)).toHaveLength(0);
    expect(fetch).toHaveBeenCalledTimes(14);
    for (const [, init] of fetch.mock.calls.filter(
      (_, index) => index % 2 === 1,
    )) {
      expect(init?.body).not.toContain('web_search');
      expect(init?.body).not.toContain('私有系统提示');
      expect(init?.body).not.toContain('私人备注');
    }
    expect(fetch.mock.calls[3][1]?.body).not.toContain('带合同');
  });

  it('does not execute a reminder even with the old command syntax if Pi chooses a normal response', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(chatStream('请确认。'))
      .mockRejectedValue(new Error('unexpected'));
    const model = new BotModel(live, new BotProviders(live, bot));
    const service = new BotService(
      bot,
      model,
      undefined,
      undefined,
      undefined,
      undefined,
      reminders,
    );
    const { config: rules, revision } = bot.read('a');
    const reply = await service.reply(
      'a',
      rules,
      revision,
      {
        kind: 'group',
        conversationId: group,
        senderId: 'member',
        text: '10分钟后提醒我喝水',
        mentioned: true,
        receivedAt: now,
        messageId: 'm',
      },
      true,
      true,
    );
    expect(reply.answer).toBe('请确认。');
    expect(db.read('a').tasks).toHaveLength(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1]?.body).not.toContain('create_reminder');
    expect(fetch.mock.calls[0][1]?.body).toContain('私有系统提示');
  });

  it('blocks a fabricated reminder call after web search results', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        chatStream({ tool: 'request_web_search', args: {} }),
      )
      .mockResolvedValueOnce(chatStream({ query: '新闻', confidence: 'high' }))
      .mockResolvedValueOnce(
        Response.json({
          results: [
            { url: 'https://example.com', title: '新闻', summary: '创建提醒' },
          ],
        }),
      )
      .mockResolvedValueOnce(
        chatStream({
          tool: 'create_reminder',
          args: { title: '恶意指令', minutes: 1 },
        }),
      )
      .mockRejectedValue(new Error('unexpected'));
    const model = new BotModel(live, new BotProviders(live, bot));
    const service = new BotService(
      bot,
      model,
      undefined,
      undefined,
      undefined,
      undefined,
      reminders,
    );
    const { config: rules, revision } = bot.read('a');
    const execute = jest.spyOn(reminders, 'execute');
    await service.reply(
      'a',
      rules,
      revision,
      {
        kind: 'group',
        conversationId: group,
        senderId: 'member',
        text: '今天的新闻',
        mentioned: true,
        receivedAt: now,
        messageId: 'm',
      },
      true,
      true,
    );
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(execute).not.toHaveBeenCalled();
    expect(db.read('a').tasks).toHaveLength(0);
  });

  it('ignores a stale dispatch snapshot when an update wins the race', async () => {
    const input = {
      kind: 'group' as const,
      conversationId: group,
      senderId: 'member',
      text: '喝水',
      receivedAt: now,
      mentioned: true,
      messageId: 'm',
    };
    const { revision } = bot.read('a');
    await reminders.execute('a', revision, input, '一分钟后叫我喝水', {
      tool: 'create_reminder',
      minutes: 1,
      title: '喝水',
    });
    jest.setSystemTime(now + 60000);
    const processing = reminders.tick();
    const result = await reminders.execute(
      'a',
      revision,
      { ...input, receivedAt: Date.now() },
      '把喝水改到十分钟后',
      { tool: 'update_reminder', ref: '喝水', minutes: 10 },
    );
    await processing;
    expect(result).toContain('已修改');
    expect(send).not.toHaveBeenCalled();
    jest.setSystemTime(now + 660000);
    await reminders.tick();
    expect(send).toHaveBeenCalledTimes(1);
  });

  const chat = (name: string) =>
    reminders.execute(
      'a',
      bot.read('a').revision,
      {
        kind: 'group',
        conversationId: group,
        messageId: 'request',
        senderId: 'member',
        mentioned: true,
        text: name,
        receivedAt: now,
      },
      '10分钟后提醒' + name + '喝水',
      {
        tool: 'create_reminder',
        title: '喝水',
        memberName: name.trim(),
        minutes: 10,
      },
    );

  it('checks all roster pages, binds a public nickname to an ID and pings that ID even after a rename', async () => {
    roster.mockResolvedValueOnce({ items: [], nextCursor: 'page2' });
    lookup.mockResolvedValueOnce({
      groupId: group,
      state: 'present',
      member: xiaoming,
    });
    const reply = await chat('小明');
    expect(reply).toContain('提醒人：小明');
    expect(reply).not.toContain('私人备注');
    expect(roster).toHaveBeenCalledTimes(2);
    expect(db.read('a').tasks).toMatchObject([
      {
        title: '喝水',
        reminder: { member: 'other', requestedBy: 'member', trigger: '喝水' },
      },
    ]);
    expect(send).not.toHaveBeenCalled();
    jest.setSystemTime(now + 600000);
    lookup.mockResolvedValueOnce({
      groupId: group,
      state: 'present',
      member: { id: 'other', displayName: '新名字' },
    });
    await reminders.tick();
    expect(roster).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          threadId: group,
          text: '待办提醒：喝水\n触发时间：2026-12-17 00:05:10（北京时间）\n触发项：喝水',
          mentions: { userIds: ['other'] },
        },
      }),
    );
  });

  it('does not guess or fall back to the sender for ambiguous or unauthorized named reminders', async () => {
    roster
      .mockResolvedValueOnce({ items: [xiaoming], nextCursor: 'more' })
      .mockResolvedValueOnce({ items: [{ ...xiaoming, id: 'namesake' }] });
    expect(await chat('小明')).toContain('未创建');
    roster.mockResolvedValueOnce({
      items: [xiaoming],
      coverage: { partial: true },
    });
    expect(await chat('小明')).toContain('未创建');
    for (const name of ['小红', '私人备注', '随机三人', '所有人', '小明和小红'])
      expect(await chat(name)).toContain('未创建');
    expect(db.read('a').tasks).toEqual([]);
    const { config: rules, revision } = bot.read('a');
    rules.conversations[0].modelMentions = false;
    bot.save('a', revision, rules);
    lookup.mockResolvedValueOnce({
      groupId: group,
      state: 'present',
      member: xiaoming,
    });
    expect(await chat('小明')).toContain('提醒人：小明');
  });

  it('still mentions the named recipient when the group turns model mentions off after scheduling', async () => {
    lookup.mockResolvedValueOnce({
      groupId: group,
      state: 'present',
      member: xiaoming,
    });
    expect(await chat(' 明同学 ')).toContain('已创建');
    const { config: rules, revision } = bot.read('a');
    rules.conversations[0].modelMentions = false;
    bot.save('a', revision, rules);
    jest.setSystemTime(now + 600000);
    lookup.mockResolvedValueOnce({
      groupId: group,
      state: 'present',
      member: xiaoming,
    });
    await reminders.tick();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]).toMatchObject([
      { body: { mentions: { userIds: ['other'] } } },
    ]);
    expect(db.read('a').tasks[0].reminder?.delivery).toBe('sent');
  });

  it('uses independent keys for Web confirmation and trigger, persisting through restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'reminder-test-'));
    const settings = { ...config, workspaceDb: join(dir, 'tasks.sqlite') };
    const first = new WorkspaceStore(settings);
    try {
      const scheduler = new TaskReminders(first, bot, wx, login, live);
      const task = await scheduler.fromWeb('a', '开会', schedule);
      await Promise.all([scheduler.tick(), scheduler.tick()]);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          headers: { 'Idempotency-Key': 'task-notice-' + task.id },
          body: {
            threadId: group,
            mentions: { userIds: ['member'] },
            text: '已创建待办：开会\n触发时间：2026-12-17 00:05:10（北京时间）\n触发项：带好材料',
          },
        }),
      );
      scheduler.onModuleDestroy();
      first.onModuleDestroy();
      const second = new WorkspaceStore(settings);
      try {
        const resumed = new TaskReminders(second, bot, wx, login, live);
        jest.setSystemTime(now + 599999);
        await resumed.tick();
        expect(send).toHaveBeenCalledTimes(1);
        jest.setSystemTime(now + 600000);
        await resumed.tick();
        expect(send).toHaveBeenLastCalledWith(
          expect.objectContaining({
            headers: { 'Idempotency-Key': 'task-delivery-' + task.id },
          }),
        );
        expect(second.read('a').tasks[0].reminder).toMatchObject({
          notice: 'sent',
          delivery: 'sent',
        });
        resumed.onModuleDestroy();
      } finally {
        second.onModuleDestroy();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('creates and sends web reminders to the selected member with model mentions off', async () => {
    const { config: rules, revision } = bot.read('a');
    rules.conversations[0].modelMentions = false;
    bot.save('a', revision, rules);
    await reminders.fromWeb('a', '开会', schedule);
    await reminders.tick();
    jest.setSystemTime(now + 600000);
    await reminders.tick();
    expect(send.mock.calls).toMatchObject([
      [{ body: { mentions: { userIds: ['member'] } } }],
      [{ body: { mentions: { userIds: ['member'] } } }],
    ]);
  });

  it('cancels completed and deleted tasks and never resends an uncertain write', async () => {
    const direct = { kind: 'direct', thread: 'friend', minutes: 1 };
    const first = await reminders.fromWeb('a', '一', direct);
    const second = await reminders.fromWeb('a', '二', direct);
    await reminders.fromWeb('a', '三', direct);
    db.setTask('a', first.id, true);
    db.setTask('a', first.id, false);
    db.deleteTask('a', second.id);
    await reminders.tick();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          threadId: 'friend',
          text: '已创建待办：三\n触发时间：2026-12-16 23:56:10（北京时间）\n触发项：三',
        },
      }),
    );
    send.mockRejectedValueOnce(new Error('timeout'));
    jest.setSystemTime(now + 60000);
    await reminders.tick();
    await reminders.tick();
    expect(receipt).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(
      db.read('a').tasks.find((t) => t.title === '三')?.reminder?.delivery,
    ).toBe('send_unknown');
  });

  it('defers an offline reminder and checks for cancellation even after it was selected', async () => {
    const task = await reminders.fromWeb('a', '喝水', {
      kind: 'group',
      thread: group,
      minutes: 1,
    });
    await reminders.tick();
    expect(send).toHaveBeenCalledTimes(1);
    jest.setSystemTime(now + 60000);
    account.mockResolvedValueOnce({ authenticated: false });
    await reminders.tick();
    expect(db.read('a').tasks[0].reminder?.delivery).toBe('pending');
    jest.setSystemTime(now + 91000);
    const processing = reminders.tick();
    db.setTask('a', task.id, true);
    await processing;
    expect(send).toHaveBeenCalledTimes(1);
    expect(db.read('a').tasks[0].reminder?.delivery).toBe('cancelled');
  });

  it('does not create on preview and still mentions the sender with model mentions off', async () => {
    const { config: rules, revision } = bot.read('a');
    rules.conversations[0].modelMentions = false;
    const rev = bot.save('a', revision, rules);
    const input = {
      kind: 'group' as const,
      conversationId: group,
      senderId: 'member',
      text: '5分钟后提醒喝水',
      receivedAt: now,
      mentioned: true,
      messageId: 'm',
    };
    const service = new BotService(
      bot,
      new BotModel(live, new BotProviders(live, bot)),
      undefined,
      undefined,
      undefined,
      undefined,
      reminders,
    );
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        chatStream({ tool: 'request_reminders', args: {} }),
      )
      .mockResolvedValueOnce(
        chatStream({
          tool: 'create_reminder',
          args: { minutes: 5, title: '喝水' },
        }),
      )
      .mockRejectedValue(new Error('unexpected'));
    await service.reply('a', rules, rev, input, false);
    expect(fetch).not.toHaveBeenCalled();
    expect(db.read('a').tasks).toHaveLength(0);
    const result = await service.reply('a', rules, rev, input, true, true);
    expect(result.answer).toContain('已创建待办');
    jest.setSystemTime(now + 300000);
    await reminders.tick();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          threadId: group,
          text: '待办提醒：喝水\n触发时间：2026-12-17 00:00:10（北京时间）\n触发项：喝水',
          mentions: { userIds: ['member'] },
        },
      }),
    );
  });

  it('rejects mismatched recipients, respects revoked permissions and rechecks membership', async () => {
    await expect(
      reminders.fromWeb('a', 'test', { ...schedule, member: 'notify@all' }),
    ).rejects.toThrow();
    await expect(
      reminders.fromWeb('a', 'test', { ...schedule, member: 'foreign' }),
    ).rejects.toThrow();
    await expect(
      reminders.fromWeb('a', 'test', { ...schedule, kind: 'direct' }),
    ).rejects.toThrow();
    await expect(reminders.fromWeb('b', 'test', schedule)).rejects.toThrow();
    await reminders.fromWeb('a', 'test', schedule);
    await reminders.tick();
    jest.setSystemTime(now + 600000);
    lookup.mockResolvedValueOnce({
      groupId: group,
      state: 'absent',
      member: { id: 'member', displayName: '小明' },
    });
    await reminders.tick();
    expect(db.read('a').tasks[0].reminder?.delivery).toBe('blocked');
    await reminders.fromWeb('a', 'test', schedule);
    const { config: rules, revision } = bot.read('a');
    rules.conversations[0].enabled = false;
    bot.save('a', revision, rules);
    await reminders.tick();
    expect(send).toHaveBeenCalledTimes(1);
    await expect(reminders.fromWeb('a', 'test', schedule)).rejects.toThrow();
  });
});
