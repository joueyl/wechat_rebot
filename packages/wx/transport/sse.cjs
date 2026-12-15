function readWxEvents(response) {
  const contentType = response.headers
    .get('content-type')
    ?.split(';')[0]
    .trim();
  if (!response.body || contentType !== 'text/event-stream') {
    if (response.body) void response.body.cancel().catch(() => {});
    throw new Error('wx did not return an SSE stream.');
  }
  return parseWxEvents(response.body);
}

async function* parseWxEvents(body) {
  const { EventSourceParserStream } = await import('eventsource-parser/stream');
  const events = body.pipeThrough(new TextDecoderStream()).pipeThrough(
    new EventSourceParserStream({
      maxBufferSize: 1024 * 1024,
      onError: 'terminate',
    }),
  );
  for await (const event of events) {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      throw new Error('wx returned an invalid SSE JSON payload.');
    }
    if (
      !data ||
      typeof data.kind !== 'string' ||
      typeof data.cursor !== 'string' ||
      typeof data.createdAt !== 'string' ||
      !Object.hasOwn(data, 'data')
    ) {
      throw new Error('wx returned an invalid event envelope.');
    }
    yield data;
  }
}

module.exports = { readWxEvents };
