import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { API_CONFIG, type ApiConfig } from '../config/api-config';
import type { BotImage } from './bot-images';
import { BotProviders } from './bot-providers';
import type { ReplyProvider } from './bot-rules';
import { vector } from './bot-store';

export class BotModelFailure extends Error {
  constructor(
    readonly code:
      | 'model_http_error'
      | 'model_image_rejected'
      | 'model_timeout'
      | 'model_connection'
      | 'model_output_limit'
      | 'model_invalid_response',
    readonly status?: number,
  ) {
    super(code);
  }
}

@Injectable()
export class BotModel {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    private readonly providers: BotProviders,
  ) {}
  get status() {
    return {
      configured: this.providers
        .list()
        .some((provider) => provider.id === 'openai' && provider.configured),
      live: this.config.bot?.live ?? false,
      provider: 'openai',
      chatModel: this.config.bot?.chatModel ?? 'gpt-4.1-mini',
      embedModel: this.config.bot?.embedModel ?? 'text-embedding-3-small',
    };
  }
  get modelKey() {
    return `openai:${this.status.embedModel}:plain-v1`;
  }
  async embed(input: string[], model = this.status.embedModel) {
    const response = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      signal: AbortSignal.timeout(20_000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.providers.credential('openai')}`,
      },
      body: JSON.stringify({ model, input }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ServiceUnavailableException({
        code: 'bot_embedding_failed',
        message: 'Embedding service unavailable.',
      });
    }
    const data: unknown = await response.json();
    if (
      !data ||
      typeof data !== 'object' ||
      !('data' in data) ||
      !Array.isArray(data.data)
    )
      throw new Error('Invalid embedding response.');
    const embeddings = new Map<number, Float32Array>();
    for (const item of data.data as unknown[]) {
      if (
        !item ||
        typeof item !== 'object' ||
        !('index' in item) ||
        !('embedding' in item) ||
        typeof item.index !== 'number'
      )
        throw new Error('Invalid embedding entry.');
      embeddings.set(item.index, vector(item.embedding));
    }
    return input.map((_, index) => {
      const value = embeddings.get(index);
      if (!value || value.length !== embeddings.get(0)?.length)
        throw new Error('Embedding dimensions do not match.');
      return value;
    });
  }
  async supportsImages(provider: ReplyProvider, model: string) {
    if (provider === 'deepseek')
      return ['deepseek-flash', 'deepseek-v4-flash-vision-exp'].includes(model);
    const [{ createModels }, { openaiProvider }] = await Promise.all([
      import('@earendil-works/pi-ai'),
      import('@earendil-works/pi-ai/providers/openai'),
    ]);
    const catalog = createModels();
    catalog.setProvider(openaiProvider());
    return catalog.getModel('openai', model)?.input.includes('image') === true;
  }

  async generate(
    systemPrompt: string,
    input: string,
    chatModel = this.status.chatModel,
    provider: ReplyProvider = 'openai',
    image?: BotImage,
  ) {
    const apiKey = this.providers.credential(provider);
    if (provider === 'deepseek') {
      if (image && !(await this.supportsImages(provider, chatModel)))
        throw new ServiceUnavailableException(
          'DeepSeek model does not accept images.',
        );
      return this.deepseek(systemPrompt, input, chatModel, apiKey, image);
    }
    const [{ Agent }, { createModels }, { openaiProvider }] = await Promise.all(
      [
        import('@earendil-works/pi-agent-core'),
        import('@earendil-works/pi-ai'),
        import('@earendil-works/pi-ai/providers/openai'),
      ],
    );
    const models = createModels();
    models.setProvider(openaiProvider());
    const model = models.getModel('openai', chatModel);
    if (!model || (image && !model.input.includes('image')))
      throw new ServiceUnavailableException({
        code: 'bot_model_unknown',
        message: 'Chat model is not in the Pi OpenAI catalog.',
      });
    const agent = new Agent({
      initialState: { model, systemPrompt, messages: [], tools: [] },
      streamFn: (selected, context, options) =>
        models.streamSimple(selected, context, { ...options, maxTokens: 600 }),
      getApiKey: () => apiKey,
      maxRetryDelayMs: 0,
    });
    const timer = setTimeout(() => agent.abort(), 25_000);
    try {
      await agent.prompt(input, image ? [image] : undefined);
      const answer = agent.state.messages.at(-1);
      if (answer?.role !== 'assistant' || answer.stopReason !== 'stop')
        throw new Error('Incomplete model response.');
      const reply = answer.content
        .flatMap((item) => (item.type === 'text' ? [item.text] : []))
        .join('\n')
        .trim();
      if (!reply || reply.length > 2500)
        throw new Error('Empty or oversized model response.');
      return reply;
    } finally {
      clearTimeout(timer);
    }
  }

  private async deepseek(
    systemPrompt: string,
    input: string,
    model: string,
    apiKey: string,
    image?: BotImage,
  ) {
    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(25_000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: image
              ? [
                  { type: 'text', text: input },
                  {
                    type: 'image_url',
                    image_url: {
                      url: `data:${image.mimeType};base64,${image.data}`,
                    },
                  },
                ]
              : input,
          },
        ],
        thinking: { type: 'disabled' },
        max_tokens: image ? 1000 : 600,
        stream: false,
      }),
    }).catch((error: unknown) => {
      throw new BotModelFailure(
        error instanceof Error &&
          (error.name === 'TimeoutError' || error.name === 'AbortError')
          ? 'model_timeout'
          : 'model_connection',
      );
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new BotModelFailure(
        image && [400, 413, 415, 422].includes(response.status)
          ? 'model_image_rejected'
          : 'model_http_error',
        response.status,
      );
    }
    const data = (await response.json().catch(() => null)) as {
      choices?: { finish_reason?: string; message?: { content?: unknown } }[];
    } | null;
    const choice = Array.isArray(data?.choices) ? data.choices[0] : undefined;
    const reply =
      typeof choice?.message?.content === 'string'
        ? choice.message.content.trim()
        : '';
    if (choice?.finish_reason === 'length')
      throw new BotModelFailure('model_output_limit');
    if (choice?.finish_reason !== 'stop' || !reply || reply.length > 2500)
      throw new BotModelFailure('model_invalid_response');
    return reply;
  }
}
