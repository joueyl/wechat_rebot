import type { WxOperations } from '@wechat-bot/wx';

// Compiled by pnpm typecheck; not executed as a network test.
export async function checkWxTypes(api: WxOperations) {
  const eventStream = await api.events.streamEvents({
    path: { a: 'account' },
    query: { eventQuery: { after: '9007199254740993' } },
  });
  for await (const event of eventStream) {
    const cursor: string = event.cursor;
    void cursor;
  }

  const alternateStream = await api.events.listEvents({
    path: { a: 'account' },
    stream: true,
  });
  const file = await api.media.getMediaContent({
    path: { a: 'account', id: 'asset' },
  });
  const socket = await api.calls.openCallControlSocket({
    path: { a: 'account' },
  });

  // @ts-expect-error sending requires an explicit idempotency key
  void api.messages.createSend({ path: { a: 'account' }, body: {} });
  // @ts-expect-error the account and message path parameters are required
  void api.messages.getMessage();
  void api.media.uploadSource({
    path: { a: 'account' },
    // @ts-expect-error multipart uploads require FormData
    body: { file: 'not-a-form' },
  });

  return { alternateStream, file, socket };
}
