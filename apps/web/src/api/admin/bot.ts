import { requestJson, requestVoid } from '../request';
import type { ReplyProvider, ReplyScene } from './bot-providers';

export type ChatKind = 'direct' | 'group';
export type Scope = 'account' | ChatKind;
export type MemberProfile = Partial<
  Record<
    | 'preferredName'
    | 'personality'
    | 'interests'
    | 'replyStyle'
    | 'reminderPreferences'
    | 'notes',
    string
  >
>;
export interface Binding {
  personaId: string;
  supplement: string;
  libraries: string[] | null;
  mode: 'chat' | 'rag';
  respond: 'default' | 'always' | 'off';
}
export interface ConversationBinding extends Omit<Binding, 'mode' | 'respond'> {
  kind: ChatKind;
  target: string;
  enabled: boolean;
  modelMentions?: boolean;
  imageReplies?: boolean;
  knowledgeTool?: boolean;
  profile?: MemberProfile;
  profileTool?: boolean;
  peerProfileTool?: boolean;
  learnProfile?: boolean;
  mode: Binding['mode'] | 'inherit';
  respond: Exclude<Binding['respond'], 'off'>;
}
export interface BotConfig {
  enabled: boolean;
  chatModel?: string;
  replyProviders?: Partial<
    Record<ReplyScene, { provider: ReplyProvider; model?: string }>
  >;
  embedModel?: string;
  distance: number;
  personas: { id: string; name: string; prompt: string; enabled: boolean }[];
  defaults: Binding;
  conversations: ConversationBinding[];
  members: {
    groupId: string;
    senderId: string;
    supplement: string;
    profile?: MemberProfile;
    learnProfile?: boolean;
  }[];
  commands: {
    token: string;
    kind: Scope;
    target: string;
    enabled: boolean;
    action: 'fixed' | 'chat' | 'rag';
    template: string;
    libraries: string[] | null;
  }[];
  libraries: { id: string; name: string; kind: Scope; target: string }[];
}
export interface LearnedProfile {
  groupId: string;
  senderId: string;
  traits: string[];
  traitIds: string[];
  pinned: boolean;
  updatedAt: number;
}
export interface BotSnapshot {
  learnedProfiles?: LearnedProfile[];
  learnedTraitOptions?: { id: string; label: string }[];
  revision: number;
  config: BotConfig;
  model: {
    configured: boolean;
    live: boolean;
    provider: string;
    chatModel: string;
    scenes: Record<ReplyScene, { provider: ReplyProvider; model: string }>;
    embedModel: string;
    modelKey: string;
  };
  documents: {
    id: string;
    title: string;
    kb: string;
    model: string | null;
    version: number;
    published: number;
  }[];
}
export interface PreviewInput {
  kind: ChatKind;
  conversationId: string;
  senderId: string;
  text: string;
  mentioned: boolean;
}
export type TokenUsage = Partial<
  Record<
    'webDecision' | 'generation',
    { inputTokens: number; cachedTokens: number }
  >
>;
export interface Preview {
  effectivePersona: string;
  instruction: string;
  persona: string;
  personaSource: string;
  command: string;
  commandSource: string;
  memberApplied: boolean;
  libraries: string[];
  action: string;
  provider: ReplyProvider | '';
  model: string;
  state: string;
  answer: string;
  retrievalMs: number;
  modelMs: number;
  tokenUsage?: TokenUsage;
  evidence: {
    id: number;
    body: string;
    title: string;
    version: number;
    distance: number;
  }[];
}
export interface Log {
  key: string;
  at: string;
  state: string;
  detail: {
    kind?: ChatKind;
    persona?: string;
    provider?: ReplyProvider | '';
    model?: string;
    command?: string;
    outcome?: string;
    retrievalMs?: number;
    modelMs?: number;
    tokenUsage?: TokenUsage;
  };
}

const path = (account: string) =>
  `/admin/bot/${encodeURIComponent(account)}` as const;
export const switchBotEmbedding = (
  account: string,
  model: string,
  signal?: AbortSignal,
) =>
  requestJson(
    `${path(account)}/embedding-model`,
    decode<{ revision: number; rebuilt: number }>,
    { method: 'POST', json: { model }, signal, timeoutMs: 180_000 },
  );
function decode<T>(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid bot response.');
  return value as T;
}

export interface RagConversation {
  thread: string;
  name: string | null;
  kind: ChatKind;
}
export interface RagScopeStatus extends RagConversation {
  enabled: number;
  complete: number;
  messages: number;
  vectors: number;
  updated: number;
  failed: number;
  strategy: RagStrategy;
}
export interface RagHit {
  message: string;
  body: string;
  sender: string;
  at: number;
}
export type RagAction = 'enable' | 'pause' | 'rebuild' | 'clear';
export type RagStrategy = 'local' | 'auto' | 'backup';
export const ragScopes = (
  account: string,
  signal?: AbortSignal,
  thread?: string,
) =>
  requestJson(
    `${path(account)}/rag${thread ? `?thread=${encodeURIComponent(thread)}` : ''}`,
    decode<{ items: RagScopeStatus[]; selected: RagConversation | null }>,
    { signal, timeoutMs: 8000 },
  );
export const ragConversations = (
  account: string,
  q: string,
  signal?: AbortSignal,
) =>
  requestJson(
    `${path(account)}/rag/conversations?${new URLSearchParams({ q })}`,
    decode<{ items: RagConversation[] }>,
    { signal },
  );
export const updateRagScope = (
  account: string,
  thread: string,
  action: RagAction,
  signal?: AbortSignal,
  strategy?: RagStrategy,
) =>
  requestJson(
    `${path(account)}/rag/scope`,
    decode<{ items: RagScopeStatus[] }>,
    {
      method: 'POST',
      json: { thread, action, strategy },
      signal,
      timeoutMs: 11_000,
    },
  );
export const searchRag = (
  account: string,
  thread: string,
  query: string,
  signal?: AbortSignal,
) =>
  requestJson(`${path(account)}/rag/search`, decode<{ items: RagHit[] }>, {
    method: 'POST',
    json: { thread, query },
    signal,
    timeoutMs: 10_000,
  });

export interface RagEmbeddingStatus {
  id: 'openai' | 'backup' | 'local';
  model?: string;
  state: string;
  dimensions?: number;
  ms?: number;
}
export const ragEmbeddings = (account: string, signal?: AbortSignal) =>
  requestJson(
    `${path(account)}/rag/embedding`,
    decode<{ items: RagEmbeddingStatus[] }>,
    { signal },
  );
export const testRagEmbedding = (
  account: string,
  id: 'openai' | 'backup',
  signal?: AbortSignal,
) =>
  requestJson(
    `${path(account)}/rag/embedding/${id}/test`,
    decode<{ state: string }>,
    {
      method: 'POST',
      signal,
      timeoutMs: 12_000,
    },
  );
export const clearLearnedProfile = (
  account: string,
  thread: string,
  sender: string,
  signal?: AbortSignal,
) =>
  requestVoid(
    `${path(account)}/learned-profile?${new URLSearchParams({ thread, sender })}`,
    { method: 'DELETE', signal },
  );

export const updateLearnedProfile = (
  account: string,
  item: LearnedProfile,
  traits: string[] | 'resume',
  signal?: AbortSignal,
) =>
  requestJson(
    `${path(account)}/learned-profile?${new URLSearchParams({ thread: item.groupId, sender: item.senderId })}`,
    decode<LearnedProfile>,
    {
      method: 'PATCH',
      json: {
        updatedAt: item.updatedAt,
        ...(traits === 'resume' ? { resume: true } : { traits }),
      },
      signal,
    },
  );

export const readBot = (account: string, signal?: AbortSignal) =>
  requestJson(path(account), decode<BotSnapshot>, { signal });
export const saveBot = (
  account: string,
  revision: number,
  config: BotConfig,
  signal?: AbortSignal,
) =>
  requestJson(path(account), decode<{ revision: number }>, {
    method: 'PATCH',
    json: { revision, config },
    signal,
  });
export const setBotConversationEnabled = (
  account: string,
  revision: number,
  kind: ChatKind,
  target: string,
  enabled: boolean,
  signal?: AbortSignal,
) =>
  requestJson(
    `${path(account)}/conversations/enabled`,
    decode<{ revision: number }>,
    {
      method: 'PATCH',
      json: { revision, kind, target, enabled },
      signal,
    },
  );
export const previewBot = (
  account: string,
  message: PreviewInput,
  generate: boolean,
  signal?: AbortSignal,
) =>
  requestJson(`${path(account)}/preview`, decode<Preview>, {
    method: 'POST',
    json: { message, generate },
    signal,
    timeoutMs: 52_000,
  });
export const publishBotDocument = (
  account: string,
  body: { title: string; libraryId: string; text: string },
  signal?: AbortSignal,
) =>
  requestVoid(`${path(account)}/documents`, {
    method: 'POST',
    json: body,
    signal,
    timeoutMs: 75_000,
  });
export const rebuildBotDocument = (
  account: string,
  id: string,
  signal?: AbortSignal,
  replacement?: { title: string; text: string },
) =>
  requestVoid(`${path(account)}/documents/${encodeURIComponent(id)}/rebuild`, {
    method: 'POST',
    json: replacement,
    signal,
    timeoutMs: 75_000,
  });
export const withdrawBotDocument = (
  account: string,
  id: string,
  signal?: AbortSignal,
) =>
  requestVoid(`${path(account)}/documents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    signal,
  });
export const botLogs = (account: string, signal?: AbortSignal) =>
  requestJson(`${path(account)}/logs`, decode<{ items: Log[] }>, { signal });
export const reconcileBotSend = (
  account: string,
  key: string,
  signal?: AbortSignal,
) =>
  requestVoid(`${path(account)}/logs/${encodeURIComponent(key)}/reconcile`, {
    method: 'POST',
    signal,
  });
export const botCatalog = (
  account: string,
  kind: ChatKind | 'member',
  groupId: string,
  search: string,
  cursor?: string,
  signal?: AbortSignal,
) =>
  requestJson(
    `${path(account)}/catalog?${new URLSearchParams({ kind, groupId, search, cursor: cursor ?? '' })}`,
    decode<{
      items: { id: string; name: string }[];
      nextCursor: string | null;
    }>,
    { signal },
  );
