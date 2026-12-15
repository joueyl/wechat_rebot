import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { WxApiError } from '@wechat-bot/wx';
import { WxService } from '../wx/wx.service';

const displayLimit = 30;
const eventLimit = 24;

function record(value: unknown) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
function cursor(value: unknown) {
  return typeof value === 'string' && /^(?:0|[1-9]\d{0,19})$/.test(value)
    ? value
    : undefined;
}
function id(value: unknown) {
  return typeof value === 'string' &&
    /^[^/\\\s\p{Cc}]{1,200}$/u.test(value) &&
    value !== '.' &&
    value !== '..'
    ? value
    : undefined;
}
function received(value: unknown, account: string, fallback?: string) {
  const item = record(value);
  const messageId = id(item?.id);
  const threadId = id(item?.threadId);
  const time = item?.createdAt ?? fallback;
  if (
    !item ||
    item.accountId !== account ||
    item.direction !== 'incoming' ||
    !messageId ||
    !threadId ||
    typeof time !== 'string' ||
    !Number.isFinite(Date.parse(time))
  )
    return undefined;
  const recalled = item.recall != null || item.body === '[Message recalled]';
  const body = typeof item.body === 'string' ? item.body.trim() : '';
  return {
    id: messageId,
    threadId,
    senderId: id(item.senderId) ?? null,
    kind: threadId.endsWith('@chatroom')
      ? ('group' as const)
      : ('direct' as const),
    at: time,
    type: Number.isSafeInteger(item.type) ? (item.type as number) : null,
    text: recalled ? '' : body.slice(0, 2000),
    truncated: !recalled && body.length > 2000,
    recalled,
  };
}
type Message = NonNullable<ReturnType<typeof received>>;

@Injectable()
export class WorkspaceInbox {
  constructor(private readonly wx: WxService) {}

  private async events(account: string, after?: string) {
    const page = record(
      await this.wx.api.events.listEvents({
        path: { a: account },
        query: {
          eventQuery:
            after === undefined
              ? { newest: true, limit: 1 }
              : { after, limit: eventLimit },
        },
        timeoutMs: 5000,
      }),
    );
    const items = page?.items ?? page?.events;
    if (!Array.isArray(items))
      throw new BadGatewayException('Invalid wx event page.');
    const events = (items as unknown[]).map(record);
    const positions = events.map((event) => cursor(event?.cursor));
    if (
      positions.some((position) => position === undefined) ||
      events.some(
        (event) =>
          event?.accountId !== undefined && event.accountId !== account,
      )
    )
      throw new BadGatewayException('Invalid wx event position or account.');
    const end = [
      after ?? '0',
      cursor(page?.nextCursor),
      ...positions,
    ].reduce<string>(
      (latest, position) =>
        position !== undefined && BigInt(position) > BigInt(latest)
          ? position
          : latest,
      '0',
    );
    return { events, end };
  }

  private async snapshot(account: string, reset = false) {
    // Capture an event checkpoint before reading the profile, so messages arriving during
    // the snapshot can be replayed and deduplicated instead of falling into a gap.
    const start = await this.events(account);
    const firstPage = await this.wx.api.messages.searchMessages({
      path: { a: account },
      query: { pageQuery: { limit: 80 } },
      timeoutMs: 5000,
    });
    const items = new Map<string, Message>();
    const visited = new Set<string>();
    let page = firstPage;
    for (let count = 0; count < 2; count++) {
      if (!Array.isArray(page?.items))
        throw new BadGatewayException('Invalid wx message page.');
      for (const raw of page.items) {
        const message = received(raw, account);
        if (message)
          items.set(JSON.stringify([message.threadId, message.id]), message);
      }
      const next = page.nextCursor;
      if (
        items.size >= displayLimit ||
        !next ||
        visited.has(next) ||
        count === 1
      )
        break;
      visited.add(next);
      page = await this.wx.api.messages.searchMessages({
        path: { a: account },
        query: { pageQuery: { limit: 80, cursor: next } },
        timeoutMs: 5000,
      });
    }
    return {
      cursor: cursor(firstPage.asOfEventCursor) ?? start.end,
      reset,
      hasMore: false,
      snapshot: true,
      items: [...items.values()]
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
        .slice(0, displayLimit),
    };
  }

  private async delta(account: string, after: string) {
    let page: Awaited<ReturnType<WorkspaceInbox['events']>>;
    try {
      page = await this.events(account, after);
    } catch (error) {
      if (error instanceof WxApiError && error.code === 'event_cursor_expired')
        return this.snapshot(account, true);
      throw error;
    }
    const seen = new Map<
      string,
      { messageId: string; threadId: string; at?: string }
    >();
    for (const event of page.events) {
      const position = cursor(event?.cursor);
      if (
        !position ||
        BigInt(position) <= BigInt(after) ||
        event?.kind !== 'message.committed'
      )
        continue;
      const data = record(event.data);
      const messageId = id(data?.messageId);
      const threadId = id(data?.threadId);
      if (
        messageId &&
        threadId &&
        data?.direction === 'incoming' &&
        data.origin === 'live'
      )
        seen.set(JSON.stringify([threadId, messageId]), {
          messageId,
          threadId,
          at: typeof event.createdAt === 'string' ? event.createdAt : undefined,
        });
    }
    const pending = [...seen.values()];
    const items: Message[] = [];
    for (let offset = 0; offset < pending.length; offset += 8) {
      const results = await Promise.all(
        pending.slice(offset, offset + 8).map(async (item) => {
          try {
            const raw = await this.wx.api.messages.getMessage({
              path: { a: account, id: item.messageId },
              timeoutMs: 4000,
            });
            const message = received(raw, account, item.at);
            return message?.id === item.messageId &&
              message.threadId === item.threadId
              ? message
              : undefined;
          } catch (error) {
            if (error instanceof WxApiError && error.status === 404)
              return undefined;
            throw error;
          }
        }),
      );
      for (const result of results) if (result) items.push(result);
    }
    return {
      cursor: page.end,
      snapshot: false,
      reset: false,
      hasMore: page.events.length >= eventLimit && page.end !== after,
      items,
    };
  }

  async read(account: string, after: unknown) {
    const position = cursor(after);
    if (after !== undefined && position === undefined)
      throw new BadRequestException('Invalid message event cursor.');
    try {
      return await (position === undefined
        ? this.snapshot(account)
        : this.delta(account, position));
    } catch (error) {
      if (error instanceof WxApiError) {
        if (error.status === 403)
          throw new ForbiddenException(
            'The account token lacks message or event read permission.',
          );
        throw new BadGatewayException('Unable to read wx messages.');
      }
      throw error;
    }
  }
}
