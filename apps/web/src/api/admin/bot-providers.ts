import { requestJson } from '../request';

export type ReplyProvider = 'openai' | 'deepseek';
export type ReplyScene = 'chat' | 'rag';
export interface ProviderStatus {
  id: ReplyProvider;
  source: 'web' | 'environment' | 'unconfigured' | 'unavailable';
  configured: boolean;
  defaultModel: string;
  embedding: boolean;
}
export const providerLabel: Record<ReplyProvider, string> = {
  openai: 'OpenAI',
  deepseek: 'DeepSeek',
};

const path = '/admin/bot-providers';
function decode(value: unknown) {
  if (
    !value ||
    typeof value !== 'object' ||
    !('items' in value) ||
    !Array.isArray(value.items)
  )
    throw new Error('Invalid provider status.');
  return value.items as ProviderStatus[];
}
export const readProviders = (signal?: AbortSignal) =>
  requestJson(path, decode, { signal });
export const setProviderKey = (
  provider: ReplyProvider,
  apiKey: string | null,
  signal?: AbortSignal,
) =>
  requestJson(`${path}/${provider}`, decode, {
    method: 'PATCH',
    json: { apiKey },
    signal,
  });
