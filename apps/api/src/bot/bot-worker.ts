import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { WxApiError, type WxSchemas } from '@wechat-bot/wx';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { WxLoginService } from '../wx/login/wx-login.service';
import { WxService } from '../wx/wx.service';
import { type Incoming } from './bot-rules';
import { BotService } from './bot-service';

function record(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

const cursorValue = (value: unknown) =>
  typeof value === 'string' && /^\d{1,30}$/.test(value) ? value : undefined;
const identifier = (value: unknown) =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 200 &&
  value !== '.' &&
  value !== '..' &&
  !/[/\\\s\p{Cc}]/u.test(value)
    ? value
    : undefined;

@Injectable()
export class BotWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BotWorker.name);
  private readonly active = new Set<string>();
  private readonly abort = new AbortController();
  private timer?: ReturnType<typeof setInterval>;
  private lastError = 0;

  constructor(
    private readonly wx: WxService,
    private readonly login: WxLoginService,
    private readonly bot: BotService,
  ) {}

  onModuleInit() {
    if (!this.bot.model.status.live) return;
    this.timer = setInterval(() => this.tick(), 3000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    this.abort.abort();
  }

  private tick() {
    if (this.abort.signal.aborted) return;
    try {
      for (const account of this.bot.store.enabled()) {
        if (this.active.has(account) || this.active.size >= 4) continue;
        this.active.add(account);
        void this.poll(account)
          .catch(() => this.report())
          .finally(() => this.active.delete(account));
      }
    } catch {
      this.report();
    }
  }

  private report() {
    if (Date.now() - this.lastError < 30_000) return;
    this.lastError = Date.now();
    this.logger.warn('微信事件读取暂不可用；不会发送未经确认的消息。');
  }

  private async fetchEvents(account: string, after?: string) {
    const page = record(
      await this.wx.api.events.listEvents({
        path: { a: account },
        query: {
          eventQuery: after ? { after, limit: 30 } : { newest: true, limit: 1 },
        },
        signal: this.abort.signal,
        timeoutMs: 6000,
      }),
    );
    if (!page || !Array.isArray(page.items ?? page.events))
      throw new Error('Unrecognized wx events page.');
    return {
      items: (page.items ?? page.events) as unknown[],
      cursor: cursorValue(page.nextCursor),
    };
  }

  async poll(account: string) {
    const { store } = this.bot;
    const initial = store.read(account);
    if (!initial.config.enabled) return;
    const cursor = store.cursor(account);
    let page: Awaited<ReturnType<BotWorker['fetchEvents']>>;
    try {
      page = await this.fetchEvents(account, cursor);
    } catch (error) {
      if (
        error instanceof WxApiError &&
        error.code === 'event_cursor_expired'
      ) {
        // A gap cannot be safely replayed as live traffic.
        const latest = await this.fetchEvents(account);
        store.setCursor(account, latest.cursor ?? '0', initial.revision);
        return;
      }
      throw error;
    }
    if (!cursor) {
      store.setCursor(account, page.cursor ?? '0', initial.revision);
      return;
    }
    for (const item of page.items) {
      if (
        this.abort.signal.aborted ||
        store.read(account).revision !== initial.revision
      )
        return;
      const event = record(item);
      const position = cursorValue(event?.cursor);
      if (!event || !position) throw new Error('Invalid wx cursor.');
      if (BigInt(position) <= BigInt(cursor)) continue;
      if (event.kind === 'message.committed')
        await this.handle(account, event.data, event.createdAt);
      store.setCursor(account, position, initial.revision);
    }
    if (page.cursor && BigInt(page.cursor) >= BigInt(cursor))
      store.setCursor(account, page.cursor, initial.revision);
  }

  private async send(
    account: string,
    input: Incoming,
    reply: string,
    key: string,
    quote: WxSchemas['QuoteSendReference'] | undefined,
    mentionUserIds: string[],
  ) {
    try {
      const result = await this.wx.api.messages.createSend({
        path: { a: account },
        headers: { 'Idempotency-Key': key },
        body: {
          threadId: input.conversationId,
          text: reply,
          // The wx API has a lower payload limit for native quote replies.
          ...(quote && Buffer.byteLength(reply, 'utf8') <= 16 * 1024
            ? { quote }
            : {}),
          ...(input.kind === 'group' && mentionUserIds.length
            ? { mentions: { userIds: mentionUserIds } }
            : {}),
        },
        timeoutMs: 8000,
        signal: this.abort.signal,
      });
      let state = this.sendState(result);
      for (let attempt = 0; state === 'submitted' && attempt < 3; attempt++) {
        await delay(600, undefined, { signal: this.abort.signal });
        state = await this.lookupSend(account, key);
      }
      return state;
    } catch {
      return this.lookupSend(account, key);
    }
  }

  private async lookupSend(account: string, key: string) {
    try {
      return this.sendState(
        await this.wx.api.messages.getSendByKey({
          path: { a: account },
          query: { sendKeyQuery: { key } },
          timeoutMs: 5000,
          signal: this.abort.signal,
        }),
      );
    } catch {
      return 'send_unknown';
    }
  }

  private sendState(value: unknown) {
    const state = record(value)?.state;
    if (state === 'accepted' || state === 'succeeded') return 'sent';
    if (state === 'failed' || state === 'cancelled') return 'send_failed';
    if (state === 'queued' || state === 'running' || state === 'submitting')
      return 'submitted';
    return 'send_unknown';
  }

  async reconcile(account: string, key: string) {
    const logs = this.bot.store.logs(account);
    const entry = logs.find(
      (log) =>
        log.key === key &&
        ['submit_started', 'submitted', 'send_unknown'].includes(log.state),
    );
    if (!entry) return;
    let state = 'send_unknown';
    try {
      state = this.sendState(
        await this.wx.api.messages.getSendByKey({
          path: { a: account },
          query: { sendKeyQuery: { key } },
          timeoutMs: 5000,
        }),
      );
    } catch {
      /* Unknown receipts are never retried as a send. */
    }
    this.bot.store.record(account, key, state, record(entry.detail) ?? {});
  }

  async handle(account: string, data: unknown, createdAt?: unknown) {
    const event = record(data);
    const at =
      typeof createdAt === 'string' ? Date.parse(createdAt) : Number.NaN;
    // Ignore replayed history, outgoing messages and input without authoritative identity.
    if (
      !event ||
      event.origin !== 'live' ||
      event.direction !== 'incoming' ||
      !Number.isFinite(at) ||
      Date.now() - at > 120_000 ||
      at > Date.now() + 15_000
    )
      return;
    const messageId = identifier(event.messageId);
    const conversationId = identifier(event.threadId);
    if (!messageId || !conversationId) return;
    const { store } = this.bot;
    const initial = store.read(account);
    if (!initial.config.enabled) return;
    const message = await this.wx.api.messages
      .getMessage({
        path: { a: account, id: messageId },
        signal: this.abort.signal,
        timeoutMs: 6000,
      })
      .catch((error: unknown) => {
        if (error instanceof WxApiError && error.status === 404)
          return undefined;
        throw error;
      });
    if (!message) return;
    const senderId = identifier(message.senderId);
    const kind = conversationId.endsWith('@chatroom') ? 'group' : 'direct';
    const isQuote = message.type === 49 && message.appMessageType === 57;
    const imageEnabled = initial.config.conversations.some(
      (rule) =>
        rule.kind === kind &&
        rule.target === conversationId &&
        rule.enabled &&
        rule.imageReplies,
    );
    const imageSource =
      imageEnabled && message.type === 3
        ? 'message'
        : imageEnabled &&
            isQuote &&
            message.quote?.embeddedImage === true &&
            message.quote.state !== 'recalled'
          ? 'quote'
          : undefined;
    const text =
      message.type === 3
        ? ''
        : typeof message.body === 'string'
          ? message.body.trim()
          : '';
    if (
      message.accountId !== account ||
      message.threadId !== conversationId ||
      message.id !== messageId ||
      message.direction !== 'incoming' ||
      (message.type !== 1 && !isQuote && imageSource !== 'message') ||
      message.recall != null ||
      !senderId ||
      (!text && !imageSource) ||
      text.length > 6000 ||
      (kind === 'direct' && senderId !== conversationId)
    )
      return;
    const input: Incoming = {
      kind,
      messageId,
      conversationId,
      senderId,
      text,
      imageSource,
      quotedText:
        isQuote &&
        message.quote?.state === 'embedded' &&
        typeof message.quote.embeddedText === 'string'
          ? message.quote.embeddedText.trim().slice(0, 2000)
          : undefined,
      mentioned: message.mentions?.self === true,
      quotedSenderId:
        isQuote && message.quote?.state !== 'recalled'
          ? identifier(message.quote?.senderId)
          : undefined,
    };
    const key =
      'bot-' +
      createHash('sha256')
        .update(JSON.stringify([account, kind, conversationId, messageId]))
        .digest('hex');
    if (!store.claim(account, key)) return;
    try {
      const result = await this.bot.reply(
        account,
        initial.config,
        initial.revision,
        input,
        true,
        true,
      );
      const detail = {
        kind,
        command: result.command,
        persona: result.persona,
        provider: result.provider,
        model: result.model,
        mentionCount: result.mentionUserIds.length,
        outcome: result.state,
        modelHttpStatus:
          'modelHttpStatus' in result ? result.modelHttpStatus : undefined,
        imageSource,
        retrievalMs: result.retrievalMs,
        modelMs: result.modelMs,
        citations: result.evidence.map(
          ({ documentId, version, id, distance }) => ({
            documentId,
            version,
            id,
            distance,
          }),
        ),
      };
      if (!result.answer || result.state === 'config_changed') {
        store.record(account, key, result.state, detail);
        return;
      }
      const current = await this.login.accountForWorkspace(account);
      const latest = store.read(account);
      if (
        this.abort.signal.aborted ||
        !latest.config.enabled ||
        latest.revision !== initial.revision ||
        !current.authenticated ||
        Date.now() - at > 120_000
      ) {
        store.record(account, key, 'not_sent', detail);
        return;
      }
      store.record(account, key, 'submit_started', detail);
      const serverId = identifier(message.serverId);
      const state = await this.send(
        account,
        input,
        result.answer,
        key,
        serverId ? { messageId, serverId } : undefined,
        result.mentionUserIds,
      );
      store.record(account, key, state, detail);
      if (
        state === 'sent' &&
        (result.state === 'generated' || result.state === 'fixed')
      ) {
        this.bot.remember(
          account,
          input,
          initial.revision,
          result.question,
          result.answer,
        );
      }
    } catch {
      store.record(account, key, 'failed', {});
    }
  }
}
