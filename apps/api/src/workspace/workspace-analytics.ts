import { BadGatewayException, Injectable } from '@nestjs/common';
import { WxLoginService } from '../wx/login/wx-login.service';

const dayMs = 24 * 60 * 60 * 1000;
const utc8Ms = 8 * 60 * 60 * 1000;
const maxPages = 5;
const dayKey = (value: number) =>
  new Date(value + utc8Ms).toISOString().slice(0, 10);

@Injectable()
export class WorkspaceAnalytics {
  constructor(private readonly wx: WxLoginService) {}

  async read(accountId: string, days: 7 | 30, now = Date.now()) {
    const series = Array.from({ length: days }, (_, index) => ({
      date: dayKey(now - (days - index - 1) * dayMs),
      received: 0,
      sent: 0,
    }));
    const byDate = new Map(series.map((day) => [day.date, day]));
    const messages = new Set<string>();
    const chats = new Set<string>();
    const cursors = new Set<string>();
    let cursor: string | undefined;
    let partial = false;
    for (let index = 0; index < maxPages; index++) {
      const page = await this.wx.readMessagePage(accountId, cursor);
      if (!page || !Array.isArray(page.items)) {
        throw new BadGatewayException('wx returned an invalid message page.');
      }
      const { coverage } = page;
      if (
        coverage &&
        typeof coverage === 'object' &&
        'partial' in coverage &&
        coverage.partial === true
      ) {
        partial = true;
      }
      for (const message of page.items) {
        if (
          !('direction' in message) ||
          message.accountId !== accountId ||
          !message.createdAt ||
          (message.direction !== 'incoming' &&
            message.direction !== 'outgoing') ||
          typeof message.id !== 'string' ||
          typeof message.threadId !== 'string'
        )
          continue;
        const at = Date.parse(message.createdAt);
        if (!Number.isFinite(at) || at > now) continue;
        const day = byDate.get(dayKey(at));
        const id = JSON.stringify([message.threadId, message.id]);
        if (!day || messages.has(id)) continue;
        messages.add(id);
        chats.add(message.threadId);
        if (message.direction === 'incoming') day.received++;
        else day.sent++;
      }
      const next = page.nextCursor;
      if (!next) break;
      if (cursors.has(next) || index === maxPages - 1) {
        partial = true;
        break;
      }
      cursors.add(next);
      cursor = next;
    }
    return {
      days,
      series,
      received: series.reduce((sum, day) => sum + day.received, 0),
      sent: series.reduce((sum, day) => sum + day.sent, 0),
      activeChats: chats.size,
      partial,
    };
  }
}
