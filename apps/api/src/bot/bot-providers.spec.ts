import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readApiConfig } from '../config/api-config';
import { BotModel } from './bot-model';
import { BotProviders } from './bot-providers';
import { BotStore } from './bot-store';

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
      .mockResolvedValueOnce(
        Response.json({
          choices: [
            { finish_reason: 'stop', message: { content: ' DeepSeek reply ' } },
          ],
        }),
      )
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
});
