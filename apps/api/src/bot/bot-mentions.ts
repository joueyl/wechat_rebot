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
};

const maximumMentions = 3;
const idPattern = /^(?!notify@all$)[^/\\\s\p{Cc}]{1,200}$/u;
const wechatId = /(?<![a-z0-9_-])wx[a-z0-9_-]+/gi;

export function hideWeChatIds(text: string) {
  return text.replace(wechatId, '该成员');
}

function publicName(member: WxSchemas['NativeGroupMember']) {
  for (const value of [
    member.roomDisplayName,
    member.nickname,
    member.mentionName,
  ]) {
    const name = value?.trim().slice(0, 64);
    if (name && name !== member.id && name === hideWeChatIds(name)) return name;
  }
}

@Injectable()
export class BotMentions {
  constructor(private readonly wx: WxService) {}

  async candidates(account: string, input: Incoming): Promise<Candidate[]> {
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
    const [listed, sender, found] = await Promise.all([
      page,
      lookup(input.senderId),
      quoted !== input.senderId ? lookup(quoted) : undefined,
    ]);
    const add = (member: WxSchemas['NativeGroupMember']) => {
      if (!idPattern.test(member.id)) return;
      // Do not disclose private contact remarks to the model.
      const name = publicName(member);
      if (name) roster.set(member.id, name);
      else if (!roster.has(member.id)) roster.set(member.id, undefined);
    };
    if (
      sender?.groupId === input.conversationId &&
      sender.state === 'present' &&
      sender.member?.id === input.senderId
    )
      add(sender.member);
    if (
      found?.groupId === input.conversationId &&
      found.state === 'present' &&
      found.member &&
      found.member.id === quoted
    )
      add(found.member);
    for (const member of listed?.items.slice(0, 60) ?? [])
      if (!('deleted' in member)) add(member);
    return [...roster.entries()].slice(0, 62).map(([id, name], index) => ({
      id,
      name: name ?? (id === input.senderId ? '当前发言人' : '未命名成员'),
      ...(name ? {} : { canMention: false as const }),
      ref: 'm' + (index + 1),
      ...(id === input.senderId ? { currentSender: true } : {}),
      ...(id === quoted ? { quotedSender: true } : {}),
    }));
  }
}

export function decodeMentionReply(
  raw: string,
  candidates: readonly Candidate[],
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
      mentionUserIds?: unknown;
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
    targets = value.mentionTargets ?? value.mentionUserIds;
  }
  const byRef = new Map(candidates.map((member) => [member.ref, member]));
  const byId = new Map(candidates.map((member) => [member.id, member]));
  const byName = new Map<string, Candidate | null>();
  for (const member of candidates)
    byName.set(member.name, byName.has(member.name) ? null : member);
  const ids = new Set<string>();
  const select = (member: Candidate | null | undefined) => {
    if (member && member.canMention !== false && ids.size < maximumMentions)
      ids.add(member.id);
  };
  if (Array.isArray(targets))
    for (const target of targets as unknown[]) {
      if (typeof target !== 'string') continue;
      select(byRef.get(target) ?? byId.get(target) ?? byName.get(target));
    }
  const literal = (value: string) =>
    value.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  const keys = (values: Iterable<string>) =>
    [...values]
      .sort((a, b) => b.length - a.length)
      .map(literal)
      .join('|');
  // Recover native mentions when the model writes @name as regular text.
  // Exact matching avoids guessing between similar names.
  const inline = new RegExp(
    '(?<![a-zA-Z0-9_./%+-])[@＠](' +
      keys(new Set([...byName.keys(), ...byId.keys()])) +
      ')(?=$|[\\s\\p{P}\\p{S}])',
    'gu',
  );
  text = text.replace(inline, (_match, target: string, offset: number) => {
    const member = byId.get(target) ?? byName.get(target);
    select(member);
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
