import { chatStream } from '../../test/pi-stream-fixtures';
import { readApiConfig } from '../config/api-config';
import { BotModel } from './bot-model';
import { BotProviders } from './bot-providers';
import { emptyConfig, newConversation, type Incoming } from './bot-rules';
import { BotService } from './bot-service';
import { BotStore, vector } from './bot-store';

describe('conversation knowledge tool', () => {
  const config = readApiConfig({
    NODE_ENV: 'test',
    BOT_DEEPSEEK_API_KEY: 'fixture',
    BOT_OPENAI_API_KEY: 'fixture',
  });
  const group = 'group@chatroom';
  const person = 'contact';
  const other = 'other';
  let store: BotStore;
  let service: BotService;
  let model: BotModel;

  beforeEach(() => {
    store = new BotStore(config);
    model = new BotModel(config, new BotProviders(config, store));
    service = new BotService(store, model);
    const rules = emptyConfig();
    rules.replyProviders = { chat: { provider: 'deepseek' } };
    rules.libraries = [
      { id: 'group', name: '群规', kind: 'group', target: group },
      { id: 'contact', name: '私聊资料', kind: 'direct', target: person },
    ];
    rules.conversations = [
      {
        ...newConversation('group', group),
        knowledgeTool: true,
        libraries: ['group', 'contact'],
        supplement: '群组简短偏好',
      },
      {
        ...newConversation('direct', person),
        knowledgeTool: true,
        libraries: ['group', 'contact'],
        supplement: '联系人简短偏好',
        profile: { personality: '联系人自述慢热' },
      },
      {
        ...newConversation('direct', other),
        knowledgeTool: false,
        libraries: ['contact'],
      },
    ];
    rules.members = [
      {
        groupId: group,
        senderId: 'author',
        supplement: '成员专属偏好',
        profile: { interests: '成员自述爱好骑行', replyStyle: '先给结论' },
      },
    ];
    store.save('a', 0, rules);
    for (const [id, text] of [
      ['group', '群规正文'],
      ['contact', '私聊资料正文'],
    ]) {
      store.publish(
        'a',
        store.read('a').revision,
        id,
        id,
        id,
        text,
        model.modelKey,
        [{ text, embedding: vector([1, 0]) }],
      );
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
    store.onModuleDestroy();
  });

  const input = (
    kind: Incoming['kind'],
    conversationId: string,
    senderId: string,
  ): Incoming => ({
    kind,
    conversationId,
    senderId,
    text: '报销时间是什么？',
    mentioned: kind === 'group',
    messageId: 'fixture',
  });

  it.each([
    [
      'group',
      group,
      'author',
      '群规正文',
      '私聊资料正文',
      '群组简短偏好',
      '成员专属偏好',
    ],
    [
      'group',
      group,
      'other',
      '群规正文',
      '私聊资料正文',
      '群组简短偏好',
      undefined,
    ],
    [
      'direct',
      person,
      person,
      '私聊资料正文',
      '群规正文',
      '联系人简短偏好',
      undefined,
    ],
  ] as const)(
    'only gives %s %s/%s its private preferences and authorized evidence',
    async (kind, target, sender, allowed, denied, preference, member) => {
      const fetch = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          chatStream({
            tool: 'search_knowledge_base',
            args: { query: '报销时间' },
          }),
        )
        .mockResolvedValueOnce(
          Response.json({ data: [{ index: 0, embedding: [1, 0] }] }),
        )
        .mockResolvedValueOnce(chatStream('发给用户的答复'))
        .mockRejectedValue(new Error('unexpected call'));
      const { config: rules, revision } = store.read('a');
      const response = await service.reply(
        'a',
        rules,
        revision,
        input(kind, target, sender),
        true,
        true,
      );
      expect(response.answer).toBe('发给用户的答复');
      expect(response.evidence.map((item) => item.body)).toEqual([allowed]);
      expect(fetch.mock.calls).toHaveLength(3);
      const body = fetch.mock.calls.map(([, init]) => init?.body as string);
      expect(body[0]).toContain('web_search');
      expect(body[0]).toContain('search_knowledge_base');
      expect(body[0]).not.toMatch(/群规正文|私聊资料正文/);
      expect(body[0]).toContain(preference);
      if (member) expect(body[0]).toContain(member);
      else expect(body[0]).not.toContain('成员专属偏好');
      for (const request of body)
        expect(request).not.toMatch(/成员自述爱好骑行|联系人自述慢热/);
      expect(JSON.parse(body[1])).toMatchObject({ input: ['报销时间'] });
      expect(body[2]).toContain(allowed);
      expect(body[2]).not.toContain(denied);
    },
  );

  it('does not embed or retrieve if Pi skips the tool, or if the switch is off', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(chatStream('普通回复')));
    const embed = jest.spyOn(model, 'embed');
    const retrieve = jest.spyOn(store, 'retrieve');
    const { config: rules, revision } = store.read('a');
    for (const id of [person, other])
      await service.reply(
        'a',
        rules,
        revision,
        input('direct', id, id),
        true,
        true,
      );
    expect(fetch.mock.calls).toHaveLength(2);
    expect(fetch.mock.calls[0][1]?.body).toContain('search_knowledge_base');
    expect(fetch.mock.calls[1][1]?.body).not.toContain('search_knowledge_base');
    expect(embed).not.toHaveBeenCalled();
    expect(retrieve).not.toHaveBeenCalled();
  });
});
