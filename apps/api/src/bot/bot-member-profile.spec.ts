import { readApiConfig } from '../config/api-config';
import {
  emptyConfig,
  newConversation,
  parseConfig,
  resolveRules,
  type Incoming,
} from './bot-rules';
import { BotStore } from './bot-store';

const group = 'one@chatroom';
const otherGroup = 'two@chatroom';
const account = 'a';
const member = 'member';
const request: Incoming = {
  kind: 'group',
  conversationId: group,
  senderId: member,
  messageId: 'm',
  text: '你好',
  mentioned: true,
};

describe('member profiles', () => {
  it('stores a structured profile without requiring a legacy supplement, and removal takes effect', () => {
    const db = new BotStore(readApiConfig({ NODE_ENV: 'test' }));
    try {
      const config = emptyConfig();
      config.members.push({
        groupId: group,
        senderId: member,
        supplement: '',
        profile: {
          preferredName: ' 小明 ',
          personality: '我慢热',
          notes: ' ',
        },
      });
      config.conversations.push({
        ...newConversation('direct', member),
        profile: { interests: '喜欢徒步' },
      });
      const revision = db.save(account, 0, parseConfig(config));
      const saved = db.read(account).config;
      expect(resolveRules(saved, request).memberProfile).toEqual({
        preferredName: '小明',
        personality: '我慢热',
      });
      expect(
        resolveRules(saved, { ...request, senderId: 'other' }).memberProfile,
      ).toBeUndefined();
      expect(
        resolveRules(saved, { ...request, conversationId: otherGroup })
          .memberProfile,
      ).toBeUndefined();
      expect(
        resolveRules(db.read('other').config, request).memberProfile,
      ).toBeUndefined();
      expect(
        resolveRules(saved, {
          ...request,
          kind: 'direct',
          conversationId: member,
        }).memberProfile,
      ).toEqual({ interests: '喜欢徒步' });
      expect(
        resolveRules(saved, {
          ...request,
          kind: 'direct',
          conversationId: member,
          senderId: 'other',
        }).memberProfile,
      ).toBeUndefined();
      saved.members = [];
      db.save(account, revision, saved);
      expect(
        resolveRules(db.read(account).config, request).memberProfile,
      ).toBeUndefined();
    } finally {
      db.onModuleDestroy();
    }
  });

  it.each([
    { personality: 'x'.repeat(241) },
    { interests: '第一行\n第二行' },
    { arbitrary: '不支持' },
  ])('rejects invalid fields: %j', (profile) => {
    expect(() =>
      parseConfig({
        ...emptyConfig(),
        members: [{ groupId: group, senderId: member, profile }],
      }),
    ).toThrow();
  });
});
