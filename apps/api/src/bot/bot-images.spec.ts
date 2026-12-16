import { WxApiError } from '@wechat-bot/wx';
import sharp from 'sharp';
import { readApiConfig } from '../config/api-config';
import type { WxLoginService } from '../wx/login/wx-login.service';
import type { WxService } from '../wx/wx.service';
import { BotImages } from './bot-images';
import { BotModel } from './bot-model';
import { chatStream } from '../../test/pi-stream-fixtures';
import { BotProviders } from './bot-providers';
import { emptyConfig, newConversation } from './bot-rules';
import { BotService } from './bot-service';
import { BotStore } from './bot-store';
import { BotWorker } from './bot-worker';

const validPng = () =>
  sharp({
    create: { width: 64, height: 64, channels: 3, background: '#112233' },
  })
    .png()
    .toBuffer();
const fixture = async () => new Response(new Uint8Array(await validPng()));

describe('WeChat image replies', () => {
  it.each([
    {
      kind: 'direct',
      enabled: true,
      mentioned: false,
      supported: true,
      reads: 1,
      sends: 1,
    },
    {
      kind: 'group',
      enabled: true,
      mentioned: true,
      supported: true,
      reads: 1,
      sends: 1,
    },
    {
      kind: 'group',
      enabled: true,
      mentioned: false,
      supported: true,
      reads: 0,
      sends: 0,
    },
    {
      kind: 'direct',
      enabled: false,
      mentioned: false,
      supported: true,
      reads: 0,
      sends: 0,
    },
    {
      kind: 'direct',
      enabled: true,
      mentioned: false,
      supported: false,
      reads: 0,
      sends: 1,
    },
  ] as const)(
    'honors scope, actual group mention and model capability: %j',
    async ({ kind, enabled, mentioned, supported, reads, sends }) => {
      const store = new BotStore(readApiConfig({ NODE_ENV: 'test' }));
      let images: BotImages | undefined;
      try {
        const account = 'a';
        const thread = kind === 'group' ? 'team@chatroom' : 'contact';
        const messageId = 'msg-1';
        const config = emptyConfig();
        config.enabled = true;
        config.replyProviders = { chat: { provider: 'deepseek' } };
        config.conversations = [
          { ...newConversation(kind, thread), imageReplies: enabled },
        ];
        store.save(account, 0, config);
        const getMessageImage = jest.fn(fixture);
        const send = jest.fn(() => Promise.resolve({ state: 'accepted' }));
        const wx = {
          api: {
            media: { getMessageImage },
            messages: {
              getMessage: () =>
                Promise.resolve({
                  id: messageId,
                  accountId: account,
                  threadId: thread,
                  senderId: 'contact',
                  direction: 'incoming',
                  serverId: '777',
                  type: kind === 'group' ? 49 : 3,
                  appMessageType: kind === 'group' ? 57 : null,
                  quote:
                    kind === 'group'
                      ? {
                          embeddedImage: true,
                          state: 'embedded',
                          serverId: '999',
                        }
                      : null,
                  mentions: { self: mentioned },
                  body: kind === 'group' ? '@助手 图里有什么？' : null,
                }),
              createSend: send,
            },
          },
        } as unknown as WxService;
        const generate = jest.fn(() => Promise.resolve('这是一张测试图。'));
        const model = {
          modelKey: 'test',
          status: { chatModel: 'test' },
          generate,
          supportsImages: () => Promise.resolve(supported),
        } as unknown as BotModel;
        images = new BotImages(wx);
        const bot = new BotService(
          store,
          model,
          undefined,
          undefined,
          undefined,
          images,
        );
        const login = {
          accountForWorkspace: () => Promise.resolve({ authenticated: true }),
        } as unknown as WxLoginService;
        await new BotWorker(wx, login, bot).handle(
          account,
          {
            origin: 'live',
            direction: 'incoming',
            threadId: thread,
            messageId,
          },
          new Date().toISOString(),
        );
        expect(getMessageImage).toHaveBeenCalledTimes(reads);
        expect(generate).toHaveBeenCalledTimes(reads);
        expect(send).toHaveBeenCalledTimes(sends);
        if (reads) {
          expect(getMessageImage).toHaveBeenCalledWith(
            expect.objectContaining({ path: { a: account, id: messageId } }),
          );
          expect(generate).toHaveBeenCalledWith(
            expect.any(String),
            expect.stringContaining(
              kind === 'group' ? '图里有什么' : '请描述这张图片',
            ),
            'deepseek-flash',
            'deepseek',
            {
              type: 'image',
              data: expect.stringMatching(/^\/9j\//) as unknown,
              mimeType: 'image/jpeg',
            },
            undefined,
            {},
          );
          expect(send).toHaveBeenCalledWith(
            expect.objectContaining({
              body: {
                threadId: thread,
                text: '这是一张测试图。',
                quote: { messageId, serverId: '777' },
              },
            }),
          );
        }
        expect(JSON.stringify(store.logs(account))).not.toContain('/9j/');
      } finally {
        images?.onModuleDestroy();
        store.onModuleDestroy();
      }
    },
  );

  it('submits real image content parts to DeepSeek Flash', async () => {
    const config = readApiConfig({
      NODE_ENV: 'test',
      BOT_DEEPSEEK_API_KEY: 'fixture',
    });
    const store = new BotStore(config);
    const fetch = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(chatStream('测试结果'));
    try {
      const model = new BotModel(config, new BotProviders(config, store));
      const png = (await validPng()).toString('base64');
      const image = {
        type: 'image',
        data: png,
        mimeType: 'image/png',
      } as const;
      await expect(
        model.generate(
          'system',
          '图片是什么？',
          'deepseek-flash',
          'deepseek',
          image,
        ),
      ).resolves.toBe('测试结果');
      expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toMatchObject({
        messages: [
          { role: 'system', content: 'system' },
          {
            role: 'user',
            content: [
              { type: 'text', text: '图片是什么？' },
              {
                type: 'image_url',
                image_url: { url: 'data:image/png;base64,' + png },
              },
            ],
          },
        ],
      });
      await expect(
        model.generate(
          'system',
          '图片是什么？',
          'deepseek-v4-pro',
          'deepseek',
          image,
        ),
      ).rejects.toThrow('does not accept images');
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      fetch.mockRestore();
      store.onModuleDestroy();
    }
  });

  it('uses scoped download jobs for uncached quoted images and refuses mismatched assets', async () => {
    let messageId = 'reply-1';
    const getMediaContent = jest.fn(fixture);
    const media = {
      getMessageImage: () =>
        Promise.reject(new WxApiError('getMessageImage', 404)),
      startMediaTransfer: jest.fn(() =>
        Promise.resolve({ id: 'job_1', accountId: 'a', state: 'running' }),
      ),
      getMediaJob: () =>
        Promise.resolve({
          id: 'job_1',
          accountId: 'a',
          state: 'available',
          assetId: 'asset-1',
        }),
      getMediaAsset: () =>
        Promise.resolve({
          id: 'asset-1',
          accountId: 'a',
          messageId,
          kind: 'image',
        }),
      getMediaContent,
    };
    const images = new BotImages({ api: { media } } as unknown as WxService);
    try {
      await expect(images.read('a', 'reply-1', 'quote')).resolves.toEqual({
        type: 'image',
        mimeType: 'image/jpeg',
        data: expect.stringMatching(/^\/9j\//) as unknown,
      });
      expect(media.startMediaTransfer).toHaveBeenCalledWith(
        expect.objectContaining({
          path: { a: 'a', id: 'reply-1' },
          body: { messageId: 'reply-1', quality: 'best' },
        }),
      );
      messageId = 'foreign-message';
      await expect(images.read('a', 'reply-1', 'quote')).rejects.toMatchObject({
        reason: 'image_unavailable',
      });
      expect(getMediaContent).toHaveBeenCalledTimes(1);
    } finally {
      images.onModuleDestroy();
    }
  });

  it('does not trust the declared MIME type or read an oversized response', async () => {
    const getMessageImage = jest
      .fn()
      .mockResolvedValueOnce(
        new Response('not a png', { headers: { 'content-type': 'image/png' } }),
      )
      .mockResolvedValueOnce(
        new Response('oversized', { headers: { 'content-length': '8388609' } }),
      )
      .mockResolvedValueOnce(
        new Response(new Uint8Array((await validPng()).subarray(0, 24))),
      );
    const images = new BotImages({
      api: { media: { getMessageImage } },
    } as unknown as WxService);
    try {
      await expect(images.read('a', 'img', 'message')).rejects.toMatchObject({
        reason: 'image_format_unsupported',
      });
      await expect(images.read('a', 'img', 'message')).rejects.toMatchObject({
        reason: 'image_too_large',
      });
      await expect(images.read('a', 'img', 'message')).rejects.toMatchObject({
        reason: 'image_format_unsupported',
      });
    } finally {
      images.onModuleDestroy();
    }
  });

  it('reports a rejected image without including the provider response body', async () => {
    const config = readApiConfig({
      NODE_ENV: 'test',
      BOT_DEEPSEEK_API_KEY: 'fixture',
    });
    const store = new BotStore(config);
    const fetch = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        Response.json(
          { error: { message: 'private upstream payload' } },
          { status: 400 },
        ),
      );
    try {
      const model = new BotModel(config, new BotProviders(config, store));
      await expect(
        model.generate('system', 'question', 'deepseek-flash', 'deepseek', {
          type: 'image',
          mimeType: 'image/png',
          data: (await validPng()).toString('base64'),
        }),
      ).rejects.toMatchObject({
        code: 'model_image_rejected',
        status: 400,
        message: 'model_image_rejected',
      });
    } finally {
      fetch.mockRestore();
      store.onModuleDestroy();
    }
  });
});
