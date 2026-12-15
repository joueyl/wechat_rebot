import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

export const API_CONFIG = Symbol('API_CONFIG');

export interface ApiConfig {
  readonly port: number;
  readonly adminPassword?: string;
  readonly workspaceDb?: string;
  readonly bot?: {
    readonly db: string;
    readonly live: boolean;
    readonly apiKey?: string;
    readonly deepseekApiKey?: string;
    readonly chatModel: string;
    readonly embedModel: string;
    readonly ragEmbedding?: { baseUrl: string; key: string; model: string };
  };
  readonly wx: {
    readonly autoStart: boolean;
    readonly port: number;
    readonly dataDir: string;
    readonly token?: string;
  };
}

const envKeys = new Set([
  'PORT',
  'ADMIN_PASSWORD',
  'WORKSPACE_DB_PATH',
  'BOT_DB_PATH',
  'BOT_LIVE',
  'BOT_OPENAI_API_KEY',
  'BOT_DEEPSEEK_API_KEY',
  'BOT_CHAT_MODEL',
  'BOT_EMBED_MODEL',
  'BOT_RAG_EMBED_BASE_URL',
  'BOT_RAG_EMBED_API_KEY',
  'BOT_RAG_EMBED_MODEL',
  'WX_AUTO_START',
  'WX_PORT',
  'AGENT_WECHAT_DATA_DIR',
  'WX_API_TOKEN',
]);

function readEnvFile(path: string) {
  let contents: string;
  try {
    contents = readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error('Unable to read apps/api/.env.');
  }

  const values = parseEnv(contents);
  for (const key of Object.keys(values)) {
    if (!envKeys.has(key)) {
      throw new Error(`Unsupported variable in apps/api/.env: ${key}.`);
    }
  }
  return values;
}

function parsePort(name: 'PORT' | 'WX_PORT', value: string): number {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`${name} must be an integer from 1 to 65535.`);
  }
  return port;
}

export function readApiConfig(
  env = process.env,
  apiDir = join(__dirname, '../..'),
): ApiConfig {
  const fileEnv =
    env.NODE_ENV === 'test' ? {} : readEnvFile(join(apiDir, '.env'));
  const config = { ...fileEnv, ...env };
  const adminPassword = config.ADMIN_PASSWORD;
  if (adminPassword && adminPassword.length > 1024) {
    throw new Error('ADMIN_PASSWORD must not exceed 1024 characters.');
  }
  const port = parsePort('PORT', config.PORT ?? '3000');
  const wxPort = parsePort('WX_PORT', config.WX_PORT ?? '6174');
  const wxAutoStart = config.WX_AUTO_START ?? '1';
  if (config.BOT_LIVE !== undefined && !['0', '1'].includes(config.BOT_LIVE)) {
    throw new Error('BOT_LIVE must be 0 or 1.');
  }

  if (wxAutoStart !== '0' && wxAutoStart !== '1') {
    throw new Error('WX_AUTO_START must be 0 or 1.');
  }
  if (wxAutoStart === '1' && wxPort === port) {
    throw new Error('PORT and WX_PORT must differ when WX_AUTO_START is 1.');
  }

  const token = config.WX_API_TOKEN?.trim() || undefined;
  if (token && /\s/.test(token)) {
    throw new Error('WX_API_TOKEN must not contain whitespace.');
  }
  const url = config.BOT_RAG_EMBED_BASE_URL?.trim();
  const embedKey = config.BOT_RAG_EMBED_API_KEY?.trim();
  const embedModel = config.BOT_RAG_EMBED_MODEL?.trim();
  let ragEmbedding: NonNullable<ApiConfig['bot']>['ragEmbedding'];
  if (url || embedKey || embedModel) {
    const endpoint = URL.parse(url ?? '');
    if (
      !endpoint ||
      (endpoint.protocol !== 'https:' &&
        !(
          endpoint.protocol === 'http:' &&
          ['127.0.0.1', '[::1]', 'localhost'].includes(endpoint.hostname)
        )) ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash ||
      !embedKey ||
      !embedModel ||
      !/^[\w.:-]+(?:\/[\w.:-]+)*$/.test(embedModel) ||
      embedModel.length > 120
    )
      throw new Error('Invalid BOT_RAG_EMBED_* configuration.');
    ragEmbedding = {
      baseUrl: endpoint.href.replace(/\/+$/, ''),
      key: embedKey,
      model: embedModel,
    };
  }

  return {
    port,
    adminPassword: adminPassword?.trim() ? adminPassword : undefined,
    workspaceDb:
      env.NODE_ENV === 'test'
        ? ':memory:'
        : resolve(
            apiDir,
            config.WORKSPACE_DB_PATH || '../../.wx-data/workbench.sqlite',
          ),
    wx: {
      autoStart: wxAutoStart === '1',
      port: wxPort,
      dataDir: resolve(
        apiDir,
        config.AGENT_WECHAT_DATA_DIR || '../../.wx-data',
      ),
      token,
    },
    bot: {
      db:
        env.NODE_ENV === 'test'
          ? ':memory:'
          : resolve(apiDir, config.BOT_DB_PATH || '../../.wx-data/bot.sqlite'),
      live: env.NODE_ENV !== 'test' && config.BOT_LIVE === '1',
      apiKey: config.BOT_OPENAI_API_KEY?.trim() || undefined,
      deepseekApiKey: config.BOT_DEEPSEEK_API_KEY?.trim() || undefined,
      chatModel: config.BOT_CHAT_MODEL?.trim() || 'gpt-4.1-mini',
      embedModel: config.BOT_EMBED_MODEL?.trim() || 'text-embedding-3-small',
      ragEmbedding,
    },
  };
}
