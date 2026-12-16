export function chatStream(
  message:
    | string
    | { tool: string; args: Record<string, unknown> }
    | {
        query: string;
        confidence: 'high' | 'medium' | 'low';
        assumption?: string;
      },
  usage?: {
    prompt_tokens: number;
    prompt_cache_hit_tokens: number;
    prompt_tokens_details?: { cache_write_tokens: number };
  },
) {
  const delta =
    typeof message === 'string'
      ? { content: message }
      : {
          tool_calls: [
            {
              index: 0,
              id: 'call_search',
              type: 'function',
              function: {
                name: 'tool' in message ? message.tool : 'web_search',
                arguments: JSON.stringify(
                  'tool' in message ? message.args : message,
                ),
              },
            },
          ],
        };
  const chunk = (choice: unknown) =>
    'data: ' +
    JSON.stringify({ id: 'chat', model: 'fixture', choices: [choice] }) +
    '\n\n';
  return new Response(
    chunk({ index: 0, delta, finish_reason: null }) +
      chunk({
        index: 0,
        delta: {},
        finish_reason: typeof message === 'string' ? 'stop' : 'tool_calls',
      }) +
      (usage
        ? 'data: ' + JSON.stringify({ choices: [], usage }) + '\n\n'
        : '') +
      'data: [DONE]\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } },
  );
}

export function responsesStream(
  message: string,
  usage?: {
    input_tokens: number;
    input_tokens_details: { cached_tokens: number };
  },
) {
  const item = { id: 'msg_1', type: 'message', role: 'assistant', content: [] };
  const events = [
    { type: 'response.output_item.added', item },
    {
      type: 'response.output_item.done',
      item: { ...item, content: [{ type: 'output_text', text: message }] },
    },
    {
      type: 'response.completed',
      response: { id: 'resp_1', status: 'completed', usage },
    },
  ];
  return new Response(
    events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''),
    {
      headers: { 'Content-Type': 'text/event-stream' },
    },
  );
}
