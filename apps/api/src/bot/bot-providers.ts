import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { API_CONFIG, type ApiConfig } from '../config/api-config';
import { type ReplyProvider, replyProviders } from './bot-rules';
import { BotStore } from './bot-store';

export const deepseekDefaultModel = 'deepseek-flash';

@Injectable()
export class BotProviders {
  private readonly ephemeralKey = randomBytes(32);

  constructor(
    @Inject(API_CONFIG) private readonly api: ApiConfig,
    private readonly store: BotStore,
  ) {}

  private environment(id: ReplyProvider) {
    return id === 'openai'
      ? this.api.bot?.apiKey
      : this.api.bot?.deepseekApiKey;
  }

  private key(create: boolean) {
    const db = this.api.bot?.db;
    if (!db || db === ':memory:') return this.ephemeralKey;
    const file = `${db}.providers.key`;
    let key: Buffer;
    try {
      key = readFileSync(file);
    } catch (error) {
      if (!create || (error as NodeJS.ErrnoException).code !== 'ENOENT')
        throw error;
      try {
        writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600 });
      } catch (writeError) {
        if ((writeError as NodeJS.ErrnoException).code !== 'EEXIST')
          throw writeError;
      }
      key = readFileSync(file);
    }
    if (key.length !== 32) throw new Error('Invalid provider key file.');
    return key;
  }

  private decrypt(id: ReplyProvider, stored: Uint8Array) {
    const data = Buffer.from(stored);
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key(false),
      data.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(id));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([
      decipher.update(data.subarray(28)),
      decipher.final(),
    ]).toString('utf8');
  }

  list() {
    return replyProviders.map((id) => {
      const stored = this.store.providerSecret(id);
      let source: 'web' | 'environment' | 'unconfigured' | 'unavailable' =
        this.environment(id) ? 'environment' : 'unconfigured';
      if (stored) {
        try {
          this.decrypt(id, stored);
          source = 'web';
        } catch {
          source = 'unavailable';
        }
      }
      return {
        id,
        source,
        configured: source === 'web' || source === 'environment',
        defaultModel:
          id === 'openai'
            ? (this.api.bot?.chatModel ?? 'gpt-4.1-mini')
            : deepseekDefaultModel,
        embedding: id === 'openai',
      };
    });
  }

  credential(id: ReplyProvider) {
    try {
      const stored = this.store.providerSecret(id);
      const value = stored ? this.decrypt(id, stored) : this.environment(id);
      if (value) return value;
    } catch {
      throw new ServiceUnavailableException({
        code: 'bot_provider_unavailable',
        message: 'Stored provider credential is unavailable.',
      });
    }
    throw new ServiceUnavailableException({
      code: 'bot_model_unconfigured',
      message: 'No key configured for this provider.',
    });
  }

  update(id: ReplyProvider, value: unknown) {
    if (
      value !== null &&
      (typeof value !== 'string' || !/^[\x21-\x7e]{1,1024}$/.test(value))
    )
      throw new BadRequestException('请输入有效的 API Key，或使用清除操作。');
    // Open the DB first so its configured directory exists before creating the local key.
    const hasStoredSecrets = replyProviders.some((provider) =>
      this.store.providerSecret(provider),
    );
    if (value === null) {
      this.store.saveProviderSecret(id, null);
    } else {
      try {
        const iv = randomBytes(12);
        const cipher = createCipheriv(
          'aes-256-gcm',
          this.key(!hasStoredSecrets),
          iv,
        );
        cipher.setAAD(Buffer.from(id));
        const ciphertext = Buffer.concat([
          cipher.update(value, 'utf8'),
          cipher.final(),
        ]);
        this.store.saveProviderSecret(
          id,
          Buffer.concat([iv, cipher.getAuthTag(), ciphertext]),
        );
      } catch {
        throw new ServiceUnavailableException({
          code: 'bot_provider_unavailable',
          message: 'Unable to store this provider credential.',
        });
      }
    }
    return this.list();
  }
}
