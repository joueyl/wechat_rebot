import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { WxApiError, type WxSchemas } from '@wechat-bot/wx';
import { AdminSessionGuard } from '../admin-auth/admin-session';
import { LocalWebUiGuard } from '../web-ui/local-web-ui.guard';
import { WxLoginService } from '../wx/login/wx-login.service';
import { WxService } from '../wx/wx.service';
import { key, object, str } from './bot-rules';
import { BotStore, type RagMessage, type RagScope } from './bot-store';
import { BotRagEmbedding } from './bot-rag-embedding';
import type { ContextMessage } from './bot-group-context';

const cursorValue = (value: unknown) =>
  typeof value === 'string' && /^\d{1,30}$/.test(value) ? value : undefined;
export const recentMessageLimit = 50;

function collect(
  scope: Pick<RagScope, 'account' | 'thread'>,
  items: WxSchemas['NativeMessagePage']['items'],
  now: number,
) {
  const messages: RagMessage[] = [];
  const removed: string[] = [];
  const cutoff = now - 30 * 86_400_000;
  let older = false;
  for (const message of items) {
    if ('deleted' in message) {
      if (message.deleted && typeof message.id === 'string')
        removed.push(message.id);
      continue;
    }
    if (
      message.accountId !== scope.account ||
      message.threadId !== scope.thread
    )
      throw new Error('Unexpected message scope.');
    if (typeof message.id !== 'string' || !message.id) continue;
    if (message.recall != null || message.body === '[Message recalled]') {
      removed.push(message.id);
      continue;
    }
    const at =
      typeof message.createdAt === 'string'
        ? Date.parse(message.createdAt)
        : NaN;
    if (!Number.isFinite(at)) continue;
    if (at < cutoff) {
      older = true;
      continue;
    }
    if (message.type !== 1 || typeof message.body !== 'string') continue;
    const body = message.body.trim().slice(0, 480);
    if (body)
      messages.push({
        id: message.id,
        at,
        sender: message.senderId ?? '',
        body,
      });
  }
  return { messages, removed, older };
}

@Injectable()
export class BotRagIndexer implements OnModuleInit, OnModuleDestroy {
  private readonly shutdown = new AbortController();
  private active = false;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly store: BotStore,
    private readonly wx: WxService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), 3000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    this.shutdown.abort();
  }

  async recent(
    account: string,
    thread: string,
    currentId: string,
  ): Promise<ContextMessage[]> {
    const scope = this.store.ragStrategy(account, thread);
    if (!scope) return [];
    const group = thread.endsWith('@chatroom');
    const limit = group ? 200 : recentMessageLimit + 1;
    const page = await this.wx.api.messages.listThreadMessages({
      path: { a: account, thread },
      query: { pageQuery: { limit } },
      timeoutMs: 2500,
      signal: this.shutdown.signal,
    });
    const current = this.store.ragStrategy(account, thread);
    if (current?.id !== scope.id || current.revision !== scope.revision)
      return [];
    const { messages, removed } = collect(
      { account, thread },
      page.items.slice(0, limit),
      Date.now(),
    );
    const trigger = messages.findIndex(({ id }) => id === currentId);
    if (group)
      return this.store.mergeGroupContext(
        account,
        thread,
        scope,
        (trigger < 0 ? messages : messages.slice(trigger + 1)).reverse(),
        removed,
        currentId,
      );
    const seen = new Set([currentId]);
    let budget = 4800;
    return (trigger < 0 ? messages : messages.slice(trigger + 1))
      .slice(0, recentMessageLimit)
      .flatMap((message) => {
        if (seen.has(message.id) || budget <= 0) return [];
        seen.add(message.id);
        const body = message.body.slice(0, budget);
        budget -= body.length;
        return [{ ...message, body }];
      })
      .reverse();
  }

  async tick(now = Date.now()) {
    if (this.active || this.shutdown.signal.aborted) return;
    this.active = true;
    let scope: RagScope | undefined;
    try {
      scope = this.store.nextRag(now);
      if (!scope) return;
      const after = scope.complete
        ? this.store.ragCheckpoint(scope.id)
        : undefined;
      if (after) {
        await this.delta(scope, after, now);
        return;
      }
      const page = await this.wx.api.messages.listThreadMessages({
        path: { a: scope.account, thread: scope.thread },
        query: { pageQuery: { limit: 80, cursor: scope.cursor } },
        timeoutMs: 6000,
        signal: this.shutdown.signal,
      });
      if (!Array.isArray(page.items)) throw new Error('Invalid message page.');
      const { messages, removed, older } = collect(scope, page.items, now);
      const cursor = !scope.complete && !older ? page.nextCursor : null;
      if (cursor && cursor === scope.cursor)
        throw new Error('Stale page cursor.');
      if (!this.shutdown.signal.aborted)
        this.store.saveRagPage(
          scope,
          cursor,
          messages,
          removed,
          now,
          cursorValue(page.asOfEventCursor),
        );
    } catch (error) {
      if (scope && !this.shutdown.signal.aborted) {
        try {
          if (
            error instanceof WxApiError &&
            error.code === 'event_cursor_expired'
          )
            this.store.resetRag(scope);
          else this.store.failRag(scope, now);
        } catch {
          // Do not log raw upstream errors or chat content.
        }
      }
    } finally {
      this.active = false;
    }
  }

  private async delta(scope: RagScope, after: string, now: number) {
    const page = object(
      await this.wx.api.events.listEvents({
        path: { a: scope.account },
        query: { eventQuery: { after, limit: 30 } },
        timeoutMs: 6000,
        signal: this.shutdown.signal,
      }),
    );
    const events = page.items ?? page.events;
    if (!Array.isArray(events)) throw new Error('Invalid event page.');
    let cursor = after;
    const ids = new Set<string>();
    for (const raw of events as unknown[]) {
      const event = object(raw);
      const position = cursorValue(event.cursor);
      if (!position || (event.accountId && event.accountId !== scope.account))
        throw new Error('Unexpected event scope.');
      if (BigInt(position) > BigInt(cursor)) cursor = position;
      const data = event.data as {
        threadId?: unknown;
        messageId?: unknown;
      } | null;
      if (
        BigInt(position) > BigInt(after) &&
        typeof event.kind === 'string' &&
        event.kind.startsWith('message.') &&
        data?.threadId === scope.thread &&
        typeof data.messageId === 'string' &&
        data.messageId
      )
        ids.add(data.messageId);
    }
    const removed: string[] = [];
    const items: WxSchemas['NativeMessagePage']['items'] = [];
    const pending = [...ids];
    for (let offset = 0; offset < pending.length; offset += 4) {
      await Promise.all(
        pending.slice(offset, offset + 4).map(async (id) => {
          try {
            const message = await this.wx.api.messages.getMessage({
              path: { a: scope.account, id },
              timeoutMs: 4000,
              signal: this.shutdown.signal,
            });
            if (message.id !== id) throw new Error('Unexpected message ID.');
            items.push(message);
          } catch (error) {
            if (error instanceof WxApiError && error.status === 404)
              removed.push(id);
            else throw error;
          }
        }),
      );
    }
    const next = cursorValue(page.nextCursor);
    if (next && BigInt(next) > BigInt(cursor)) cursor = next;
    const result = collect(scope, items, now);
    if (!this.shutdown.signal.aborted)
      this.store.saveRagPage(
        scope,
        null,
        result.messages,
        [...removed, ...result.removed],
        now,
        cursor,
        true,
        events.length >= 30 && cursor !== after,
      );
  }
}

@Controller('api/admin/bot/:accountId/rag')
@UseGuards(LocalWebUiGuard, AdminSessionGuard)
export class BotRagController {
  constructor(
    private readonly store: BotStore,
    private readonly login: WxLoginService,
    private readonly embedding: BotRagEmbedding,
    private readonly wx: WxService,
  ) {}

  private label(account: string, saved: WxSchemas['NativeThread']) {
    if (
      saved.accountId !== account ||
      (saved.kind !== 'direct' && saved.kind !== 'group')
    )
      return null;
    const name = saved.displayName?.trim();
    return {
      thread: saved.id,
      name: name && name !== saved.id ? name : null,
      kind: saved.kind,
    };
  }

  private async items(account: string, requested?: string) {
    const rows = this.store.ragScopes(account);
    const threads = [
      ...new Set([
        ...rows.map(({ thread }) => String(thread)),
        ...(requested ? [requested] : []),
      ]),
    ];
    const labels = new Map<
      string,
      NonNullable<ReturnType<BotRagController['label']>>
    >();
    const signal = AbortSignal.timeout(2500);
    for (
      let offset = 0;
      offset < threads.length && !signal.aborted;
      offset += 12
    ) {
      await Promise.all(
        threads.slice(offset, offset + 12).map(async (thread) => {
          try {
            const saved = await this.wx.api.threads.getThread({
              path: { a: account, id: thread },
              signal,
              timeoutMs: 2000,
            });
            const label =
              saved.id === thread ? this.label(account, saved) : null;
            if (label) labels.set(thread, label);
          } catch {
            // An unavailable name must not hide a saved index or prevent managing it.
          }
        }),
      );
    }
    return {
      items: rows.map((row) => {
        const thread = String(row.thread);
        const label = labels.get(thread);
        return {
          ...row,
          thread,
          name: label?.name ?? null,
          kind:
            label?.kind ?? (thread.endsWith('@chatroom') ? 'group' : 'direct'),
        };
      }),
      selected: requested ? (labels.get(requested) ?? null) : null,
    };
  }

  @Get()
  async list(
    @Param('accountId') account: string,
    @Query('thread') requested?: string,
  ) {
    await this.login.accountForWorkspace(account);
    return this.items(
      account,
      requested === undefined ? undefined : key(requested),
    );
  }

  @Get('conversations')
  async conversations(
    @Param('accountId') account: string,
    @Query('q') q?: string,
  ) {
    const search = str(q ?? '', 256, true);
    await this.login.accountForWorkspace(account);
    const page = await this.wx.api.threads.listThreads({
      path: { a: account },
      query: { pageQuery: { limit: 50, ...(search ? { search } : {}) } },
      timeoutMs: 3500,
    });
    return {
      items: page.items.flatMap((saved) => {
        const item = 'deleted' in saved ? null : this.label(account, saved);
        return item ? [item] : [];
      }),
    };
  }

  @Post('scope')
  async update(@Param('accountId') account: string, @Body() body: unknown) {
    const { thread: rawThread, action, strategy } = object(body);
    const thread = key(rawThread);
    if (
      action !== 'enable' &&
      action !== 'pause' &&
      action !== 'rebuild' &&
      action !== 'clear'
    )
      throw new BadRequestException('请选择有效的索引操作。');
    if (
      strategy !== undefined &&
      strategy !== 'local' &&
      strategy !== 'auto' &&
      strategy !== 'backup'
    )
      throw new BadRequestException('请选择有效的向量化策略。');
    await this.login.accountForWorkspace(account);
    if (action === 'enable') {
      const saved = await this.wx.api.threads.getThread({
        path: { a: account, id: thread },
        timeoutMs: 4000,
      });
      if (
        saved.accountId !== account ||
        saved.id !== thread ||
        (saved.kind !== 'direct' && saved.kind !== 'group')
      )
        throw new BadRequestException('只能为当前账号的私聊和群聊启用索引。');
    }
    this.store.configureRag(
      account,
      thread,
      action,
      action === 'enable' ? strategy : undefined,
    );
    return this.items(account);
  }

  @Post('search')
  @Header('Cache-Control', 'no-store')
  async search(@Param('accountId') account: string, @Body() body: unknown) {
    const raw = object(body);
    const thread = key(raw.thread);
    const query = str(raw.query, 512);
    await this.login.accountForWorkspace(account);
    return { items: await this.embedding.search(account, thread, query) };
  }

  @Get('embedding')
  @Header('Cache-Control', 'no-store')
  async embeddings(@Param('accountId') account: string) {
    await this.login.accountForWorkspace(account);
    return { items: this.embedding.status() };
  }

  @Post('embedding/:id/test')
  async test(@Param('accountId') account: string, @Param('id') id: string) {
    if (id !== 'openai' && id !== 'backup')
      throw new BadRequestException('请选择远程向量化提供商。');
    await this.login.accountForWorkspace(account);
    return this.embedding.test(id);
  }
}
