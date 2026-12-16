import { BadRequestException } from '@nestjs/common';

export interface Persona {
  id: string;
  name: string;
  prompt: string;
  enabled: boolean;
}
export type ChatKind = 'direct' | 'group';
const profileLimits = {
  preferredName: 64,
  personality: 240,
  interests: 240,
  replyStyle: 240,
  reminderPreferences: 240,
  notes: 400,
} as const;
export type MemberProfile = Partial<Record<keyof typeof profileLimits, string>>;
export const replyProviders = ['openai', 'deepseek'] as const;
export type ReplyProvider = (typeof replyProviders)[number];
export type ReplyScene = 'chat' | 'rag';
export function replyProvider(value: unknown) {
  return one(value, replyProviders);
}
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
export interface Command {
  token: string;
  kind: 'account' | ChatKind;
  target: string;
  enabled: boolean;
  action: 'fixed' | 'chat' | 'rag';
  template: string;
  libraries: string[] | null;
}
export interface BotConfig {
  enabled: boolean;
  chatModel?: string;
  replyProviders?: Partial<
    Record<ReplyScene, { provider: ReplyProvider; model?: string }>
  >;
  embedModel?: string;
  personas: Persona[];
  defaults: Binding;
  conversations: ConversationBinding[];
  members: {
    groupId: string;
    senderId: string;
    supplement: string;
    profile?: MemberProfile;
    learnProfile?: boolean;
  }[];
  commands: Command[];
  libraries: {
    id: string;
    name: string;
    kind: 'account' | ChatKind;
    target: string;
  }[];
  distance: number;
}
export interface Incoming {
  receivedAt?: number;
  serverId?: string;
  kind: ChatKind;
  conversationId: string;
  senderId: string;
  text: string;
  quotedText?: string;
  quotedSenderId?: string;
  imageSource?: 'message' | 'quote';
  mentioned: boolean;
  messageId: string;
}

export const emptyConfig = (): BotConfig => ({
  enabled: false,
  personas: [],
  defaults: {
    personaId: '',
    supplement: '',
    libraries: [],
    mode: 'chat',
    respond: 'default',
  },
  conversations: [],
  members: [],
  commands: [],
  libraries: [],
  distance: 0.35,
});
export const newConversation = (
  kind: ChatKind,
  target: string,
): ConversationBinding => ({
  kind,
  target,
  enabled: true,
  personaId: '',
  supplement: '',
  libraries: null,
  mode: 'inherit',
  respond: 'default',
});
export const object = (x: unknown): Record<string, unknown> => {
  if (!x || typeof x !== 'object' || Array.isArray(x))
    throw new BadRequestException('需要 JSON 对象。');
  return x as Record<string, unknown>;
};
export function str(value: unknown, max: number, optional = false) {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (!optional && !value.trim())
  ) {
    throw new BadRequestException('文本字段缺失或超过长度限制。');
  }
  return value.trim();
}
export function key(value: unknown, optional = false) {
  const result = str(value, 200, optional);
  if (/[/\\\s\p{Cc}]/u.test(result) || result === '.' || result === '..')
    throw new BadRequestException('需要有效的微信或配置 ID。');
  return result;
}
export function modelId(value: unknown, optional = false) {
  const id = str(value, 120, optional);
  if (id && !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(id))
    throw new BadRequestException('模型名称无效。');
  return id || undefined;
}
function one<T extends string>(value: unknown, values: readonly T[]): T {
  const selected = values.find((x) => x === value);
  if (!selected) throw new BadRequestException('配置字段选项无效。');
  return selected;
}
function flag(value: unknown) {
  if (typeof value !== 'boolean')
    throw new BadRequestException('开关必须为布尔值。');
  return value;
}

function memberProfile(value: unknown): MemberProfile | undefined {
  if (value === undefined) return;
  const raw = object(value);
  const profile: MemberProfile = {};
  for (const [name, value] of Object.entries(raw)) {
    if (!Object.hasOwn(profileLimits, name))
      throw new BadRequestException('未知成员档案字段。');
    const field = name as keyof MemberProfile;
    const text = str(value, profileLimits[field], true);
    if (/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(text))
      throw new BadRequestException('成员档案请使用单行文本。');
    if (text) profile[field] = text;
  }
  return Object.keys(profile).length ? profile : undefined;
}
function rows<T>(
  value: unknown,
  transform: (row: Record<string, unknown>) => T,
) {
  if (!Array.isArray(value) || value.length > 200)
    throw new BadRequestException('每类最多 200 条配置。');
  return value.map((x) => transform(object(x)));
}
function libraries(value: unknown): string[] | null {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length > 40)
    throw new BadRequestException('知识库绑定无效。');
  return [...new Set(value.map((x) => key(x)))];
}
function binding(value: Record<string, unknown>): Binding {
  return {
    personaId: key(value.personaId, true),
    supplement: str(value.supplement, 4000, true),
    libraries: libraries(value.libraries),
    mode: one(value.mode, ['chat', 'rag']),
    respond: one(value.respond, ['default', 'always', 'off']),
  };
}
function unique(values: string[]) {
  if (new Set(values).size !== values.length)
    throw new BadRequestException('同一配置范围内的 ID 或命令重复。');
}
export function parseConfig(value: unknown): BotConfig {
  const raw = object(value);
  const routes =
    raw.replyProviders === undefined ? {} : object(raw.replyProviders);
  const scenarios: NonNullable<BotConfig['replyProviders']> = {};
  for (const [scene, value] of Object.entries(routes)) {
    if (scene !== 'chat' && scene !== 'rag')
      throw new BadRequestException('未知的回复场景。');
    const route = object(value);
    scenarios[scene] = {
      provider: replyProvider(route.provider),
      model: modelId(route.model ?? '', true),
    };
  }
  const result: BotConfig = {
    chatModel: modelId(raw.chatModel ?? '', true),
    replyProviders: Object.keys(scenarios).length ? scenarios : undefined,
    embedModel: modelId(raw.embedModel ?? '', true),
    enabled: flag(raw.enabled),
    defaults: binding(object(raw.defaults)),
    personas: rows(raw.personas, (x) => ({
      id: key(x.id),
      name: str(x.name, 100),
      prompt: str(x.prompt, 6000),
      enabled: flag(x.enabled),
    })),
    conversations: rows(raw.conversations, (x) => {
      const inherited = x.mode === 'inherit';
      const previous = binding({ ...x, mode: inherited ? 'chat' : x.mode });
      const enabled = x.enabled === undefined ? true : flag(x.enabled);
      const kind = one(x.kind, ['direct', 'group']);
      const modelMentions =
        x.modelMentions === undefined ? false : flag(x.modelMentions);
      const imageReplies =
        x.imageReplies === undefined ? false : flag(x.imageReplies);
      if (kind === 'group' && x.profile !== undefined)
        throw new BadRequestException('群成员档案请配置到对应成员。');
      const profile = memberProfile(x.profile);
      return {
        ...previous,
        mode: inherited ? 'inherit' : previous.mode,
        respond: previous.respond === 'off' ? 'default' : previous.respond,
        enabled: enabled && previous.respond !== 'off',
        kind,
        ...(kind === 'group' && modelMentions ? { modelMentions: true } : {}),
        ...(imageReplies ? { imageReplies: true } : {}),
        ...(profile ? { profile } : {}),
        ...(x.profileTool === undefined
          ? {}
          : { profileTool: flag(x.profileTool) }),
        ...(kind === 'group' && x.peerProfileTool !== undefined
          ? { peerProfileTool: flag(x.peerProfileTool) }
          : {}),
        ...(x.learnProfile === undefined
          ? {}
          : { learnProfile: flag(x.learnProfile) }),
        ...(x.knowledgeTool === undefined
          ? {}
          : { knowledgeTool: flag(x.knowledgeTool) }),
        target: key(x.target),
      };
    }),
    members: rows(raw.members, (x) => {
      const profile = memberProfile(x.profile);
      const learnProfile =
        x.learnProfile === undefined ? false : flag(x.learnProfile);
      const supplement = str(x.supplement ?? '', 4000, true);
      return {
        groupId: key(x.groupId),
        senderId: key(x.senderId),
        supplement,
        ...(profile ? { profile } : {}),
        ...(learnProfile ? { learnProfile: true } : {}),
      };
    }).filter(
      (member) => member.supplement || member.profile || member.learnProfile,
    ),
    commands: rows(raw.commands, (x) => {
      const token = str(x.token, 40);
      if (!/^\/[\p{L}\p{N}_-]+$/u.test(token))
        throw new BadRequestException('触发词必须是完整的 /命令。');
      const kind = one(x.kind, ['account', 'direct', 'group']);
      return {
        token,
        kind,
        target: kind === 'account' ? '' : key(x.target),
        enabled: flag(x.enabled),
        action: one(x.action, ['fixed', 'chat', 'rag']),
        template: str(x.template, 4000, !x.enabled || x.action !== 'fixed'),
        libraries: libraries(x.libraries),
      };
    }),
    libraries: rows(raw.libraries, (x) => {
      const kind = one(x.kind, ['account', 'direct', 'group']);
      return {
        id: key(x.id),
        name: str(x.name, 100),
        kind,
        target: kind === 'account' ? '' : key(x.target),
      };
    }),
    distance: typeof raw.distance === 'number' ? raw.distance : Number.NaN,
  };
  if (
    !Number.isFinite(result.distance) ||
    result.distance < 0 ||
    result.distance > 1
  )
    throw new BadRequestException('相似距离阈值须在 0–1。');
  unique(result.personas.map((x) => x.id));
  unique(result.libraries.map((x) => x.id));
  unique(result.conversations.map((x) => JSON.stringify([x.kind, x.target])));
  unique(result.members.map((x) => JSON.stringify([x.groupId, x.senderId])));
  unique(
    result.commands.map((x) => JSON.stringify([x.kind, x.target, x.token])),
  );
  for (const row of [result.defaults, ...result.conversations]) {
    if (
      row.personaId &&
      !result.personas.some((p) => p.id === row.personaId && p.enabled)
    ) {
      throw new BadRequestException('引用的人设不存在或已停用，请先调整绑定。');
    }
  }
  for (const row of [
    result.defaults,
    ...result.conversations,
    ...result.commands,
  ]) {
    if (row.libraries?.some((id) => !result.libraries.some((x) => x.id === id)))
      throw new BadRequestException('引用的知识库不存在。');
  }
  return result;
}

export function parseIncoming(value: unknown): Incoming {
  const x = object(value);
  return {
    kind: one(x.kind, ['direct', 'group']),
    conversationId: key(x.conversationId),
    senderId: key(x.senderId),
    text: str(x.text, 6000),
    mentioned: flag(x.mentioned),
    messageId: key(x.messageId ?? 'preview'),
  };
}

export function conversationPolicy(
  config: BotConfig,
  kind: ChatKind,
  id: string,
) {
  const conversation = config.conversations.find(
    (x) => x.kind === kind && x.target === id,
  );
  const responseMode =
    conversation?.respond === 'always' ? 'always' : config.defaults.respond;
  return {
    conversation,
    responseMode,
    disabled: conversation?.enabled === false || responseMode === 'off',
  };
}

export function resolveRules(config: BotConfig, input: Incoming) {
  const { conversation, responseMode, disabled } = conversationPolicy(
    config,
    input.kind,
    input.conversationId,
  );
  const person = config.personas.find(
    (x) =>
      x.enabled &&
      x.id === (conversation?.personaId || config.defaults.personaId),
  );
  const member =
    input.kind === 'group'
      ? config.members.find(
          (x) =>
            x.groupId === input.conversationId && x.senderId === input.senderId,
        )
      : undefined;
  // A leading display mention is only stripped if wx metadata confirms a real self mention.
  const message =
    input.kind === 'group' && input.mentioned
      ? input.text
          .replace(/^@[^@\r\n\u2005]+\u2005|^@[^\s@]+(?:\s+|$)/u, '')
          .trim()
      : input.text;
  const commandMatch = /^(\/\S+)(?:\s+([\s\S]*))?$/u.exec(message);
  const token = commandMatch?.[1];
  const command = token
    ? (config.commands.find(
        (x) =>
          x.kind === input.kind &&
          x.target === input.conversationId &&
          x.token === token,
      ) ??
      config.commands.find((x) => x.kind === 'account' && x.token === token))
    : undefined;
  const defaultLibraries = (config.defaults.libraries ?? []).filter((id) =>
    config.libraries.some((k) => k.id === id && k.kind === 'account'),
  );
  const permitted = (conversation?.libraries ?? defaultLibraries).filter((id) =>
    config.libraries.some(
      (k) =>
        k.id === id &&
        (k.kind === 'account' ||
          (k.kind === input.kind && k.target === input.conversationId)),
    ),
  );
  const authorized = command?.libraries
    ? permitted.filter((x) => command.libraries?.includes(x))
    : permitted;
  const skip = disabled
    ? 'conversation_disabled'
    : token && !command
      ? 'unknown_command'
      : command && !command.enabled
        ? 'command_disabled'
        : input.kind === 'group' &&
            !command &&
            !input.mentioned &&
            responseMode !== 'always'
          ? 'not_triggered'
          : '';
  return {
    skip,
    // Context isolation only; never infer a need for search from the question.
    standaloneSearchInput:
      !token &&
      !input.quotedText &&
      !input.quotedSenderId &&
      !input.imageSource,
    modelMentions:
      input.kind === 'group' && conversation?.modelMentions === true,
    imageReplies: conversation?.imageReplies === true,
    knowledgeTool: conversation?.knowledgeTool,
    action:
      command?.action ??
      (conversation?.mode === 'inherit'
        ? config.defaults.mode
        : (conversation?.mode ?? config.defaults.mode)),
    question:
      (commandMatch ? commandMatch[2]?.trim() : message.trim()) ||
      (input.imageSource
        ? '请描述这张图片，并指出其中有用的信息。'
        : input.quotedText
          ? '请回应我引用的消息。'
          : ''),
    instruction: command?.template ?? '',
    command: command?.token ?? '',
    commandSource: command?.kind ?? '',
    personaName: person?.name ?? '',
    personaSource: person
      ? conversation?.personaId
        ? 'conversation'
        : 'account'
      : '',
    sharedSystem: [
      person?.prompt,
      config.defaults.supplement,
      conversation?.supplement,
    ]
      .filter(Boolean)
      .join('\n'),
    memberSupplement: member?.supplement,
    learnProfile: conversation?.learnProfile ?? member?.learnProfile === true,
    profileTool: conversation?.profileTool === true,
    peerProfileTool:
      input.kind === 'group' && conversation?.peerProfileTool === true,
    memberProfile:
      input.kind === 'group'
        ? member?.profile
        : input.senderId === input.conversationId
          ? conversation?.profile
          : undefined,
    system: [
      person?.prompt,
      config.defaults.supplement,
      conversation?.supplement,
      member?.supplement,
    ]
      .filter(Boolean)
      .join('\n'),
    memberApplied: !!member,
    authorized,
  };
}
