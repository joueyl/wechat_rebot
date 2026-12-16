import { Injectable } from '@nestjs/common';
import type { WxSchemas } from '@wechat-bot/wx';
import { WxService } from '../wx/wx.service';
import type { Incoming } from './bot-rules';

type Candidate = {
  id: string;
  name: string;
  ref: string;
  currentSender?: true;
  quotedSender?: true;
  canMention?: false;
  canMatchName?: false;
};

const maximumMentions = 3;
const idPattern = /^(?!notify@all$)[^/\\\s\p{Cc}]{1,200}$/u;
const wechatId = /(?<![a-z0-9_-])wx[a-z0-9_-]+/gi;

export function hideWeChatIds(text: string) {
  return text.replace(wechatId, '该成员');
}

export function publicMemberNames(member: WxSchemas['NativeGroupMember']) {
  return [member.roomDisplayName, member.nickname, member.mentionName].flatMap(
    (value) => {
      const name = value?.trim();
      return name && name !== member.id && name === hideWeChatIds(name)
        ? [name]
        : [];
    },
  );
}

@Injectable()
export class BotMentions {
  constructor(private readonly wx: WxService) {}

  async memberByPublicName(
    account: string,
    room: string,
    name: string,
    signal?: AbortSignal,
  ) {
    const limit = AbortSignal.timeout(5000);
    const deadline = signal ? AbortSignal.any([signal, limit]) : limit;
    let cursor: string | undefined;
    let generation: string | undefined;
    let match: string | undefined;
    for (let i = 0; i < 10; i++) {
      const page = await this.wx.api.groups.listGroupMembers({
        path: { a: account, room },
        query: { pageQuery: { limit: 200, cursor } },
        signal: deadline,
        timeoutMs: 4000,
      });
      const coverage = page.coverage as { partial?: boolean } | undefined;
      if (coverage?.partial || (i > 0 && generation !== page.sourceGeneration))
        return;
      generation = page.sourceGeneration;
      for (const entry of page.items) {
        if (
          'deleted' in entry ||
          !idPattern.test(entry.id) ||
          !publicMemberNames(entry).includes(name)
        )
          continue;
        if (match && match !== entry.id) return;
        match = entry.id;
      }
      if (!page.nextCursor) {
        if (!match) return;
        const current = await this.wx.api.groups.getGroupMember({
          path: { a: account, id: room, username: match },
          signal: deadline,
          timeoutMs: 3000,
        });
        if (
          current.groupId === room &&
          current.state === 'present' &&
          current.member?.id === match &&
          publicMemberNames(current.member).includes(name)
        )
          return match;
        return;
      }
      cursor = page.nextCursor;
    }
  }

  async candidates(
    account: string,
    input: Incoming,
    evidenceSenders: readonly string[] = [],
  ): Promise<Candidate[]> {
    if (input.kind !== 'group') return [];
    const roster = new Map<string, string | undefined>();
    if (idPattern.test(input.senderId)) roster.set(input.senderId, undefined);
    const signal = AbortSignal.timeout(2500);
    const quoted = input.quotedSenderId;
    const page = this.wx.api.groups
      .listGroupMembers({
        path: { a: account, room: input.conversationId },
        query: { pageQuery: { limit: 60 } },
        signal,
        timeoutMs: 2400,
      })
      .catch(() => undefined);
    const lookup = (id: string | undefined) =>
      id && idPattern.test(id)
        ? this.wx.api.groups
            .getGroupMember({
              path: { a: account, id: input.conversationId, username: id },
              signal,
              timeoutMs: 2400,
            })
            .catch(() => undefined)
        : undefined;
    const primaryIds = [...new Set([input.senderId, quoted])];
    const evidenceIds = [...new Set(evidenceSenders)]
      .filter((id) => idPattern.test(id) && !primaryIds.includes(id))
      .slice(0, 8);
    const ids = [...primaryIds, ...evidenceIds];
    const [listed, checked] = await Promise.all([
      page,
      Promise.all(ids.map(async (id) => [id, await lookup(id)] as const)),
    ]);
    const add = (member: WxSchemas['NativeGroupMember']) => {
      if (!idPattern.test(member.id)) return;
      // Do not disclose private contact remarks to the model.
      const name = publicMemberNames(member)[0]?.slice(0, 64);
      if (name) roster.set(member.id, name);
      else if (!roster.has(member.id)) roster.set(member.id, undefined);
    };
    for (const [id, result] of checked)
      if (
        result?.groupId === input.conversationId &&
        result.state === 'present' &&
        result.member &&
        result.member.id === id
      )
        add(result.member);
    for (const member of listed?.items.slice(0, 60) ?? [])
      if (!('deleted' in member)) add(member);
    const coverage = listed?.coverage as { partial?: boolean } | undefined;
    const complete =
      listed &&
      !listed.nextCursor &&
      listed.items.length <= 60 &&
      !coverage?.partial;
    return [...roster.entries()].map(([id, name], index) => ({
      id,
      name: name ?? (id === input.senderId ? '当前发言人' : '未命名成员'),
      ...(name ? {} : { canMention: false as const }),
      ...(complete ? {} : { canMatchName: false as const }),
      ref: 'm' + (index + 1),
      ...(id === input.senderId ? { currentSender: true } : {}),
      ...(id === quoted ? { quotedSender: true } : {}),
    }));
  }
}

export function mentionRequestTarget(question: string) {
  const request = question
    .trim()
    .match(
      /^(?:(?:麻烦|请|帮我|帮忙)\s*){0,3}(?:再)?(?:提醒|通知|艾特|@|＠)\s*[@＠]?\s*(.+)$/u,
    )?.[1]
    ?.trim();
  if (
    !request ||
    !/[\p{L}\p{N}]/u.test(request) ||
    /[?？]|(?:吗|么)[。！!\s]*$|是什么意思|不要(?:发|通知|提醒|艾特|@)|别(?:发|通知|提醒|艾特|@)/u.test(
      request,
    )
  )
    return;
  return request;
}

export function allowedMentionRefs(
  question: string,
  candidates: readonly Candidate[],
  messages: readonly { sender: string; body: string }[] = [],
) {
  // Use the live request only. History can resolve a target, not authorize a ping.
  const request = mentionRequestTarget(question);
  const allowed = new Set<string>();
  if (!request) return allowed;
  const boundary =
    /^(?:$|[\s，,。！!：:]|一下|确认|提交|上交|交(?:周报|作业|材料)|完成|处理|查看|参加|回复|在[今明周])/u;
  const add = (matches: readonly Candidate[]) => {
    if (matches.length === 1 && matches[0].canMention !== false)
      allowed.add(matches[0].ref);
    return allowed;
  };
  const quoted = request.match(
    /^(?:这条消息的(?:作者|发言人)|被引用者|引用消息的(?:作者|发言人))/u,
  );
  if (quoted && boundary.test(request.slice(quoted[0].length)))
    return add(candidates.filter(({ quotedSender }) => quotedSender));
  const reminder = request.match(
    /^(?:发过?提醒|提醒)(.{2,120}?)(?:的(?:那个人|人|成员))[。！!\s]*$/u,
  );
  if (reminder) {
    const needle = reminder[1].trim().replace(/^[“"「『]|[”"」』]$/gu, '');
    if (needle.length < 2) return allowed;
    const authors = new Set(
      messages
        .filter(({ body }) => body.includes(needle))
        .map(({ sender }) => sender),
    );
    if (authors.size === 1)
      return add(candidates.filter(({ id }) => authors.has(id)));
    return allowed;
  }
  const matches = candidates.filter(
    ({ name, canMatchName, canMention }) =>
      canMatchName !== false &&
      canMention !== false &&
      request.startsWith(name) &&
      boundary.test(request.slice(name.length)),
  );
  return add(matches);
}

export function decodeMentionReply(
  raw: string,
  candidates: readonly Candidate[],
  allowedRefs: ReadonlySet<string> = new Set(),
) {
  let text = raw.trim();
  if (!candidates.length)
    return { text: hideWeChatIds(text), userIds: [] as string[] };
  const json = text.replace(
    /^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i,
    '$1',
  );
  let targets: unknown;
  if (json.startsWith('{')) {
    let value: {
      text?: unknown;
      mentionTargets?: unknown;
    };
    try {
      value = JSON.parse(json) as typeof value;
    } catch {
      // Never send malformed action JSON into a chat.
      throw new Error('Invalid structured reply.');
    }
    if (typeof value?.text !== 'string' || !value.text.trim())
      throw new Error('Empty structured reply.');
    text = value.text.trim();
    targets = value.mentionTargets;
  }
  const byRef = new Map(candidates.map((member) => [member.ref, member]));
  const byId = new Map(candidates.map((member) => [member.id, member]));
  const byName = new Map<string, Candidate | null>();
  for (const member of candidates)
    byName.set(member.name, byName.has(member.name) ? null : member);
  const ids = new Set<string>();
  if (Array.isArray(targets))
    for (const target of targets as unknown[]) {
      if (typeof target !== 'string' || !allowedRefs.has(target)) continue;
      const member = byRef.get(target);
      if (member && member.canMention !== false && ids.size < maximumMentions)
        ids.add(member.id);
    }
  const literal = (value: string) =>
    value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  const keys = (values: Iterable<string>) =>
    [...values]
      .sort((a, b) => b.length - a.length)
      .map(literal)
      .join('|');
  // Strip typed @ syntax without ever turning it into a native ping.
  const inline = new RegExp(
    '(?<![a-zA-Z0-9_./%+-])[@＠](' +
      keys(new Set([...byName.keys(), ...byId.keys()])) +
      ')(?=$|[\\s\\p{P}\\p{S}])',
    'gu',
  );
  text = text.replace(inline, (_match, target: string, offset: number) => {
    const member = byId.get(target) ?? byName.get(target);
    // wx inserts the mention ahead of the text. Avoid repeating it there.
    return member && offset === 0 && ids.has(member.id)
      ? ''
      : (member?.name ?? target);
  });
  const rawIds = new RegExp(
    '(?<![a-zA-Z0-9_-])(' + keys(byId.keys()) + ')(?![a-zA-Z0-9_-])',
    'g',
  );
  text = hideWeChatIds(
    text.replace(rawIds, (id) => byId.get(id)?.name ?? '该成员'),
  )
    .replace(/(?<![a-zA-Z0-9_./%+-])[@＠](?=[\p{L}\p{N}_])/gu, '')
    .replace(/^[\s,，:：、]+/u, '')
    .trim();
  if (!text) {
    text = ids.size ? '请看一下这条消息。' : '未能确认要通知的群成员。';
  }
  return { text, userIds: [...ids] };
}
