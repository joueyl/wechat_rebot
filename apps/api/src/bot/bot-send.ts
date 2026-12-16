import type { WxSchemas } from '@wechat-bot/wx';
import { setTimeout as delay } from 'node:timers/promises';
import type { WxService } from '../wx/wx.service';

export async function sendWechat(
  wx: WxService,
  signal: AbortSignal,
  account: string,
  thread: string,
  reply: string,
  key: string,
  quote: WxSchemas['QuoteSendReference'] | undefined,
  mentionUserIds: string[],
) {
  try {
    const result = await wx.api.messages.createSend({
      path: { a: account },
      headers: { 'Idempotency-Key': key },
      body: {
        threadId: thread,
        text: reply,
        // The wx API has a lower payload limit for native quote replies.
        ...(quote && Buffer.byteLength(reply, 'utf8') <= 16 * 1024
          ? { quote }
          : {}),
        ...(thread.endsWith('@chatroom') && mentionUserIds.length
          ? { mentions: { userIds: mentionUserIds } }
          : {}),
      },
      timeoutMs: 8000,
      signal,
    });
    let state = sendState(result);
    for (let attempt = 0; state === 'submitted' && attempt < 3; attempt++) {
      await delay(600, undefined, { signal });
      state = await lookupSend(wx, signal, account, key);
    }
    return state;
  } catch {
    return lookupSend(wx, signal, account, key);
  }
}

async function lookupSend(
  wx: WxService,
  signal: AbortSignal,
  account: string,
  key: string,
) {
  try {
    return sendState(
      await wx.api.messages.getSendByKey({
        path: { a: account },
        query: { sendKeyQuery: { key } },
        timeoutMs: 5000,
        signal,
      }),
    );
  } catch {
    return 'send_unknown';
  }
}

export function sendState(value: unknown) {
  const state =
    value && typeof value === 'object' && 'state' in value
      ? value.state
      : undefined;
  if (state === 'accepted' || state === 'succeeded') return 'sent';
  if (state === 'failed' || state === 'cancelled') return 'send_failed';
  if (state === 'queued' || state === 'running' || state === 'submitting')
    return 'submitted';
  return 'send_unknown';
}
