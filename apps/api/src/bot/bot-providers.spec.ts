import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readApiConfig } from '../config/api-config';
import { BotModel } from './bot-model';
import { BotProviders } from './bot-providers';
import { BotStore } from './bot-store';
import { chatStream, responsesStream } from '../../test/pi-stream-fixtures';

function requestUrl(input: Parameters<typeof fetch>[0]) {
  return typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input.url;
}

describe('Model providers', () => {
  it('persists encrypted keys across restarts and falls back to environment only when cleared', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'wechat-providers-'));
    const db = join(directory, 'bot.sqlite');
    const envKey = randomUUID();
    const managedKey = randomUUID();
    const api = readApiConfig(
      { BOT_DB_PATH: db, BOT_DEEPSEEK_API_KEY: envKey },
      directory,
    );
    const store = new BotStore(api);
    const restored = new BotStore(api);
    try {
      const providers = new BotProviders(api, store);
      expect(providers.credential('deepseek')).toBe(envKey);
      expect(
        JSON.stringify(providers.update('deepseek', managedKey)),
      ).not.toContain(managedKey);
      expect(store.providerSecret('deepseek')).toBeDefined();
      expect(
        Buffer.from(store.providerSecret('deepseek')!).includes(
          Buffer.from(managedKey),
        ),
      ).toBe(false);
      expect(await readFile(`${db}.providers.key`)).toHaveLength(32);
      store.onModuleDestroy();
      const reopened = new BotProviders(api, restored);
      expect(reopened.credential('deepseek')).toBe(managedKey);
      expect(reopened.update('deepseek', null)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'deepseek', source: 'environment' }),
        ]),
      );
      expect(reopened.credential('deepseek')).toBe(envKey);
    } finally {
      store.onModuleDestroy();
      restored.onModuleDestroy();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('uses the selected DeepSeek key and model on the official chat endpoint, not for embeddings', async () => {
    const deepseek = randomUUID();
    const openai = randomUUID();
    const config = readApiConfig({
      NODE_ENV: 'test',
      BOT_DEEPSEEK_API_KEY: deepseek,
      BOT_OPENAI_API_KEY: openai,
    });
    const store = new BotStore(config);
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(chatStream(' DeepSeek reply '))
      .mockResolvedValueOnce(
        Response.json({ data: [{ index: 0, embedding: [1, 0] }] }),
      );
    try {
      const model = new BotModel(config, new BotProviders(config, store));
      await expect(
        model.generate('system', 'question', 'deepseek-v4-pro', 'deepseek'),
      ).resolves.toBe('DeepSeek reply');
      expect(fetch.mock.calls[0][0]).toBe(
        'https://api.deepseek.com/chat/completions',
      );
      expect(
        new Headers(fetch.mock.calls[0][1]?.headers).get('authorization'),
      ).toBe(`Bearer ${deepseek}`);
      expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toMatchObject({
        model: 'deepseek-v4-pro',
        thinking: { type: 'disabled' },
      });
      expect(
        JSON.parse(fetch.mock.calls[0][1]?.body as string),
      ).not.toHaveProperty('tools');
      await model.embed(['fragment']);
      expect(fetch.mock.calls[1][0]).toBe(
        'https://api.openai.com/v1/embeddings',
      );
      expect(
        new Headers(fetch.mock.calls[1][1]?.headers).get('authorization'),
      ).toBe(`Bearer ${openai}`);
    } finally {
      fetch.mockRestore();
      store.onModuleDestroy();
    }
  });

  it('executes the web tool inside the DeepSeek Pi Agent with isolated arguments and ranked sources', async () => {
    const config = readApiConfig({
      NODE_ENV: 'test',
      BOT_DEEPSEEK_API_KEY: randomUUID(),
    });
    const store = new BotStore(config);
    const plan = {
      query: '温州 2026-12-16 天气预报',
      confidence: 'medium',
      assumption: '按当地今天查询',
    } as const;
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        chatStream(
          { tool: 'request_web_search', args: {} },
          { prompt_tokens: 1200, prompt_cache_hit_tokens: 1000 },
        ),
      )
      .mockResolvedValueOnce(
        chatStream(plan, { prompt_tokens: 680, prompt_cache_hit_tokens: 256 }),
      )
      .mockResolvedValueOnce(
        Response.json({
          results: [
            {
              url: 'https://example.com/weather',
              title: '公开预报',
              summary: '有雨',
            },
            { url: 'javascript:alert(1)', summary: '不应返回' },
          ],
        }),
      )
      .mockResolvedValueOnce(
        chatStream('建议带伞。', {
          prompt_tokens: 2200,
          prompt_cache_hit_tokens: 1152,
          prompt_tokens_details: { cache_write_tokens: 128 },
        }),
      );
    try {
      const model = new BotModel(config, new BotProviders(config, store));
      const capture = jest.fn();
      const tokenUsage = {};
      await expect(
        model.generate(
          '内部人设',
          '内部群历史与知识库',
          'deepseek-flash',
          'deepseek',
          undefined,
          { question: '温州天气', isCurrent: () => true, capture },
          tokenUsage,
        ),
      ).resolves.toBe('建议带伞。');
      expect(tokenUsage).toEqual({
        webDecision: { inputTokens: 680, cachedTokens: 256 },
        generation: { inputTokens: 3400, cachedTokens: 2152 },
      });
      expect(fetch.mock.calls.map(([url]) => requestUrl(url))).toEqual([
        'https://api.deepseek.com/chat/completions',
        'https://api.deepseek.com/chat/completions',
        'https://api.deepseek.com/v1/tools/search',
        'https://api.deepseek.com/chat/completions',
      ]);
      expect(fetch.mock.calls[0][1]?.body).toContain('request_web_search');
      expect(fetch.mock.calls[0][1]?.body).toContain('内部群历史与知识库');
      expect(fetch.mock.calls[1][1]?.body as string).toContain('web_search');
      expect(fetch.mock.calls[1][1]?.body as string).toContain('温州天气');
      expect(fetch.mock.calls[1][1]?.body as string).not.toContain(
        '内部群历史与知识库',
      );
      expect(fetch.mock.calls[1][1]?.body as string).not.toContain('内部人设');
      const body = JSON.parse(fetch.mock.calls[1][1]?.body as string) as {
        messages: [
          { role: 'system'; content: string },
          { role: 'user'; content: { type: 'text'; text: string }[] },
        ];
      };
      expect(body.messages[0].content).not.toMatch(
        /\d{4}-\d{2}-\d{2}|温州天气/u,
      );
      expect(JSON.parse(body.messages[1].content[0].text)).toMatchObject({
        question: '温州天气',
        clock: {
          chinaDate: expect.any(String) as unknown,
          utc: expect.any(String) as unknown,
        },
      });
      expect(fetch.mock.calls[3][1]?.body as string).not.toContain(
        '内部群历史与知识库',
      );
      expect(JSON.parse(fetch.mock.calls[2][1]?.body as string)).toEqual({
        query: plan.query,
        count: 5,
        need_content: false,
      });
      expect(fetch.mock.calls[3][1]?.body as string).toContain(
        'https://example.com/weather',
      );
      expect(capture).toHaveBeenCalledWith({
        state: 'found',
        plan,
        sources: [
          {
            url: 'https://example.com/weather',
            title: '公开预报',
            summary: '有雨',
            date: '',
          },
        ],
      });
    } finally {
      fetch.mockRestore();
      store.onModuleDestroy();
    }
  });

  it('keeps OpenAI on Pi and replies with one request when no branch is taken', async () => {
    const config = readApiConfig({
      NODE_ENV: 'test',
      BOT_DEEPSEEK_API_KEY: randomUUID(),
      BOT_OPENAI_API_KEY: randomUUID(),
    });
    const store = new BotStore(config);
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      responsesStream('普通回复', {
        input_tokens: 4050,
        input_tokens_details: { cached_tokens: 3072 },
      }),
    );
    try {
      const model = new BotModel(config, new BotProviders(config, store));
      const capture = jest.fn();
      const tokenUsage = {};
      await expect(
        model.generate(
          '内部人设',
          '内部聊天数据',
          'gpt-4.1-mini',
          'openai',
          undefined,
          { question: '解释一下汇率', isCurrent: () => true, capture },
          tokenUsage,
        ),
      ).resolves.toBe('普通回复');
      expect(tokenUsage).toEqual({
        generation: { inputTokens: 4050, cachedTokens: 3072 },
      });
      expect(fetch.mock.calls.map(([url]) => requestUrl(url))).toEqual([
        'https://api.openai.com/v1/responses',
      ]);
      expect(fetch.mock.calls[0][1]?.body as string).toContain('web_search');
      expect(fetch.mock.calls[0][1]?.body).toContain('内部聊天数据');
      expect(capture).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
      store.onModuleDestroy();
    }
  });

  it('counts a tool-free request only as generation and skips missing usage', async () => {
    const config = readApiConfig({
      NODE_ENV: 'test',
      BOT_DEEPSEEK_API_KEY: randomUUID(),
    });
    const store = new BotStore(config);
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        chatStream('回复', { prompt_tokens: 777, prompt_cache_hit_tokens: 64 }),
      )
      .mockResolvedValueOnce(chatStream('无用量'));
    try {
      const model = new BotModel(config, new BotProviders(config, store));
      const generate = (usage: object) =>
        model.generate(
          '提示',
          '问题',
          'deepseek-flash',
          'deepseek',
          undefined,
          undefined,
          usage,
        );
      const tokenUsage = {};
      const missing = {};
      await generate(tokenUsage);
      await generate(missing);
      expect(tokenUsage).toEqual({
        generation: { inputTokens: 777, cachedTokens: 64 },
      });
      expect(missing).toEqual({});
    } finally {
      fetch.mockRestore();
      store.onModuleDestroy();
    }
  });

  it('does not search for weather keywords if Pi chooses not to call the tool', async () => {
    const config = readApiConfig({
      NODE_ENV: 'test',
      BOT_DEEPSEEK_API_KEY: randomUUID(),
    });
    const store = new BotStore(config);
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(chatStream('请提供预报内容，我帮你分析。'))
      .mockRejectedValue(new Error('unexpected search request'));
    const capture = jest.fn();
    try {
      const model = new BotModel(config, new BotProviders(config, store));
      await expect(
        model.generate(
          '私有人设',
          '私有历史',
          'deepseek-flash',
          'deepseek',
          undefined,
          {
            question: '不用联网，帮我解读今天的温州天气预报。',
            isCurrent: () => true,
            capture,
          },
        ),
      ).resolves.toContain('请提供预报');
      expect(capture).not.toHaveBeenCalled();
      expect(fetch.mock.calls.map(([url]) => requestUrl(url))).toEqual([
        'https://api.deepseek.com/chat/completions',
      ]);
    } finally {
      fetch.mockRestore();
      store.onModuleDestroy();
    }
  });

  it('does not issue a search request when the tool call has low confidence', async () => {
    const config = readApiConfig({
      NODE_ENV: 'test',
      BOT_DEEPSEEK_API_KEY: randomUUID(),
    });
    const store = new BotStore(config);
    const plan = {
      query: '朝阳 天气',
      confidence: 'low',
      assumption: '确认具体城市',
    } as const;
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        chatStream({ tool: 'request_web_search', args: {} }),
      )
      .mockResolvedValueOnce(chatStream(plan))
      .mockRejectedValue(new Error('unexpected second request'));
    try {
      const model = new BotModel(config, new BotProviders(config, store));
      const capture = jest.fn();
      await model.generate(
        'system',
        'private',
        'deepseek-flash',
        'deepseek',
        undefined,
        { question: '朝阳天气', isCurrent: () => true, capture },
      );
      expect(capture).toHaveBeenCalledWith({ state: 'clarify', plan });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(
        fetch.mock.calls.every(
          ([url]) => !requestUrl(url).includes('/tools/search'),
        ),
      ).toBe(true);
    } finally {
      fetch.mockRestore();
      store.onModuleDestroy();
    }
  });
});
