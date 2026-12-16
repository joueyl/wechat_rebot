import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { publicMemberNames } from '../bot/bot-mentions';
import {
  conversationPolicy,
  key,
  object,
  str,
  type Incoming,
} from '../bot/bot-rules';
import { sendWechat } from '../bot/bot-send';
import { BotStore } from '../bot/bot-store';
import { API_CONFIG, type ApiConfig } from '../config/api-config';
import { WxLoginService } from '../wx/login/wx-login.service';
import { WxService } from '../wx/wx.service';
import type { ReminderAction } from '../bot/bot-reminder-tools';
import { chinaTime, webTime } from './task-time';
import { type Reminder, WorkspaceStore } from './workspace-store';

type Job = ReturnType<WorkspaceStore['ready']>[number];

function content(title: string, reminder: Reminder, confirmation: boolean) {
  return [
    confirmation ? '已创建待办：' + title : '待办提醒：' + title,
    '触发时间：' + chinaTime(reminder.at) + '（北京时间）',
    '触发项：' + reminder.trigger,
  ].join('\n');
}

function validTitle(title: string) {
  return (
    title.length <= 120 &&
    /[\p{L}\p{N}]/u.test(title) &&
    !/[@＠\p{Cc}]/u.test(title)
  );
}

function invalid(code: string): never {
  throw new BadRequestException({ code });
}

@Injectable()
export class TaskReminders implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TaskReminders.name);
  private readonly abort = new AbortController();
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly db: WorkspaceStore,
    private readonly bot: BotStore,
    private readonly wx: WxService,
    private readonly login: WxLoginService,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
  ) {}

  onModuleInit() {
    if (!this.config.bot?.live) return;
    this.timer = setInterval(() => {
      void this.tick().catch(() => this.logger.warn('待办调度暂不可用。'));
    }, 2000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    this.abort.abort();
  }

  private enabled(account: string, thread: string) {
    const { config } = this.bot.read(account);
    const { disabled } = conversationPolicy(
      config,
      thread.endsWith('@chatroom') ? 'group' : 'direct',
      thread,
    );
    return this.config.bot?.live && config.enabled && !disabled;
  }

  private async resolveMember(account: string, thread: string, name: string) {
    const signal = AbortSignal.any([
      this.abort.signal,
      AbortSignal.timeout(5000),
    ]);
    let cursor: string | undefined;
    let generation: string | undefined;
    let match: string | undefined;
    // A first-page match cannot rule out a namesake on the next page.
    for (let page = 0; page < 10; page++) {
      const roster = await this.wx.api.groups.listGroupMembers({
        path: { a: account, room: thread },
        query: { pageQuery: { limit: 200, cursor } },
        signal,
        timeoutMs: 4000,
      });
      const coverage = roster.coverage as { partial?: boolean } | undefined;
      if (coverage?.partial || (page && generation !== roster.sourceGeneration))
        return;
      generation = roster.sourceGeneration;
      for (const entry of roster.items) {
        if ('deleted' in entry || !publicMemberNames(entry).includes(name))
          continue;
        if (match && match !== entry.id) return;
        match = key(entry.id);
        if (match === 'notify@all' || match.endsWith('@chatroom')) return;
      }
      if (!roster.nextCursor) return match;
      cursor = roster.nextCursor;
    }
  }

  private async target(
    account: string,
    thread: string,
    member?: string,
    expectedName?: string,
  ) {
    const options = {
      path: { a: account, id: thread },
      timeoutMs: 4000,
      signal: this.abort.signal,
    };
    if (!thread.endsWith('@chatroom')) {
      const contact = await this.wx.api.contacts.getContact(options);
      if (
        contact.id !== thread ||
        contact.blocked ||
        contact.relation === 'non_contact'
      )
        return;
      return { name: contact.displayName || thread };
    }
    const [room, lookup] = await Promise.all([
      this.wx.api.groups.getGroup(options),
      member
        ? this.wx.api.groups.getGroupMember({
            ...options,
            path: { ...options.path, username: member },
          })
        : undefined,
    ]);
    if (room.id !== thread || room.isInGroup === false) return;
    if (
      member &&
      (lookup?.groupId !== thread ||
        lookup.state !== 'present' ||
        lookup.member?.id !== member ||
        (expectedName &&
          !publicMemberNames(lookup.member).includes(expectedName)))
    )
      return;
    return {
      name: room.displayName || thread,
      memberName: lookup?.member?.displayName || member,
    };
  }

  async fromWeb(account: string, title: string, raw: unknown) {
    const data = object(raw);
    if (
      Object.keys(data).some(
        (k) =>
          !['kind', 'thread', 'member', 'trigger', 'time', 'minutes'].includes(
            k,
          ),
      )
    )
      invalid('task_invalid');
    const thread = key(data.thread);
    const group = thread.endsWith('@chatroom');
    const member = data.member === undefined ? undefined : key(data.member);
    if (
      data.kind !== (group ? 'group' : 'direct') ||
      thread === 'notify@all' ||
      (member &&
        (!group || member === 'notify@all' || member.endsWith('@chatroom')))
    )
      invalid('task_target');
    const trigger = data.trigger === undefined ? title : str(data.trigger, 240);
    if (/[\p{Cc}]/u.test(title + trigger)) invalid('task_invalid');
    const at = webTime(data.time, data.minutes);
    if (!at) invalid('task_time');
    if (!this.enabled(account, thread)) invalid('task_disabled');
    const target = await this.target(account, thread, member).catch(
      () => undefined,
    );
    if (!target) invalid('task_target');
    if (!this.enabled(account, thread)) invalid('task_disabled');
    if (at <= Date.now()) invalid('task_time');
    return this.db.createTask(account, title, {
      source: 'web',
      at,
      thread,
      member,
      trigger,
      ...target,
    });
  }

  async execute(
    account: string,
    revision: number,
    input: Incoming,
    question: string,
    action: ReminderAction,
    signal?: AbortSignal,
  ): Promise<string> {
    const thread = input.conversationId;
    if (
      input.kind !== 'group' ||
      !thread.endsWith('@chatroom') ||
      !input.receivedAt ||
      input.senderId === 'notify@all' ||
      this.abort.signal.aborted ||
      signal?.aborted ||
      this.bot.read(account).revision !== revision ||
      !this.enabled(account, thread) ||
      Date.now() - input.receivedAt > 120000
    )
      return '';
    if (action.tool !== 'create_reminder') {
      const current = await this.login.accountForWorkspace(account);
      if (
        !current.authenticated ||
        signal?.aborted ||
        this.abort.signal.aborted ||
        this.bot.read(account).revision !== revision ||
        Date.now() - input.receivedAt > 120000
      )
        return '';
      const own = this.db.pendingForMember(account, thread, input.senderId);
      if (action.tool === 'list_reminders') {
        if (!own.length) return '你在本群没有待发提醒。';
        return [
          '你在本群的待发提醒（北京时间，共' + own.length + '条）：',
          ...own
            .slice(0, 10)
            .map(
              (item) =>
                item.ref + ' ' + chinaTime(item.reminder.at) + ' ' + item.title,
            ),
          ...(own.length > 10 ? ['仅显示最近到期的10条。'] : []),
        ].join('\n');
      }
      const ref = action.ref.trim();
      const matches = own.filter(
        (item) => item.ref === ref || item.title === ref,
      );
      if (!ref || !question.includes(ref) || matches.length !== 1)
        return '没有唯一匹配的待发提醒，未操作。请先查询本群自己的待办，再提供事项全名或 #编号。';
      const item = matches[0];
      const changed = '待办状态已发生变化，未操作。';
      if (action.tool === 'cancel_reminder') {
        return this.db.transition(
          item.id,
          'delivery',
          'pending',
          'cancelled',
          item.reminder,
        )
          ? '已取消待办：' + item.title
          : changed;
      }
      const title = action.title?.trim() ?? item.title;
      const at =
        action.minutes === undefined && action.time === undefined
          ? item.reminder.at
          : webTime(action.time, action.minutes, input.receivedAt);
      if (
        !validTitle(title) ||
        !at ||
        at <= Date.now() ||
        (title === item.title && at === item.reminder.at)
      )
        return '未修改待办。请指定新的事项或有效的未来时间。';
      const next = { ...item.reminder, at, trigger: title };
      return this.db.reschedule(account, item.id, title, next, item.reminder)
        ? '已修改待办：' +
            title +
            '\n触发时间：' +
            chinaTime(at) +
            '（北京时间）'
        : changed;
    }
    const at = webTime(action.time, action.minutes, input.receivedAt);
    const title = action.title.trim();
    const name = action.memberName?.trim();
    if (!at || at <= Date.now() || !validTitle(title))
      return '未创建待办，请指定有效的未来时间和具体事项。';
    if (
      action.memberName !== undefined &&
      (!name ||
        name.length > 64 ||
        !question.includes(name) ||
        /[、@＠&＋+\p{Cc}]|^(?:随机|任意|随便|所有人|全体|全员|大家|每个人)/u.test(
          name,
        ) ||
        /(?:随机|任意|随便|所有人|全体成员|全员)/u.test(question))
    )
      return '未创建待办。请明确指定一位群成员。';
    const member = name
      ? await this.resolveMember(account, thread, name).catch(() => undefined)
      : input.senderId;
    if (!member)
      return '未创建待办。无法在本群唯一确认提醒人，请使用不重名的群名片或昵称，例如“10分钟后提醒 小明 喝水”。';
    const [current, target] = await Promise.all([
      this.login.accountForWorkspace(account),
      this.target(account, thread, member, name).catch(() => undefined),
    ]);
    if (
      signal?.aborted ||
      !current.authenticated ||
      !this.enabled(account, thread) ||
      this.bot.read(account).revision !== revision ||
      this.abort.signal.aborted ||
      Date.now() - input.receivedAt > 120_000
    )
      return '';
    if (at <= Date.now()) return '未创建待办，指定时间已过。';
    if (name && !target) return '未创建待办，无法确认指定的群成员。';
    const reminder: Reminder = {
      source: 'chat',
      requestedBy: input.senderId,
      thread,
      member,
      name: target?.name || thread,
      memberName: name || target?.memberName || member,
      at,
      trigger: title,
      quote: input.serverId
        ? { messageId: input.messageId, serverId: input.serverId }
        : undefined,
    };
    try {
      this.db.createTask(account, title, reminder);
    } catch (error) {
      if (error instanceof ConflictException)
        return '待办清单已满，未创建提醒。';
      throw error;
    }
    return content(title, reminder, true) + (name ? '\n提醒人：' + name : '');
  }

  async tick() {
    if (this.running || !this.config.bot?.live || this.abort.signal.aborted)
      return;
    this.running = true;
    try {
      await Promise.all(
        this.db.ready(Date.now()).map(async (job) => {
          try {
            await this.dispatch(job);
          } catch {
            if (!this.abort.signal.aborted)
              this.db.defer(job.id, Date.now() + 30000);
          }
        }),
      );
    } finally {
      this.running = false;
    }
  }

  private async dispatch({ account, id, title, reminder, phase }: Job) {
    const { thread, member, at } = reminder;
    const notice = phase === 'notice';
    if ((notice && Date.now() >= at) || Date.now() - at > 86400000) {
      this.db.transition(id, phase, 'pending', 'expired', reminder);
      return;
    }
    const current = await this.login.accountForWorkspace(account);
    if (!current.authenticated) {
      this.db.defer(id, Date.now() + 30000);
      return;
    }
    const target = await this.target(account, thread, member);
    if (this.abort.signal.aborted) return;
    if (!target || !this.enabled(account, thread)) {
      this.db.transition(id, phase, 'pending', 'blocked', reminder);
      return;
    }
    if (!this.db.transition(id, phase, 'pending', 'send_unknown', reminder))
      return;
    const state = await sendWechat(
      this.wx,
      this.abort.signal,
      account,
      thread,
      content(title, reminder, notice),
      'task-' + phase + '-' + id,
      reminder.quote,
      member ? [member] : [],
    );
    if (!this.abort.signal.aborted)
      this.db.transition(id, phase, 'send_unknown', state);
  }
}
