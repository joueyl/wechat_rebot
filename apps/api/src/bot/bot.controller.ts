import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminSessionGuard } from '../admin-auth/admin-session';
import { LocalWebUiGuard } from '../web-ui/local-web-ui.guard';
import { WxLoginService } from '../wx/login/wx-login.service';
import { WxService } from '../wx/wx.service';
import {
  key,
  modelId,
  newConversation,
  object,
  parseConfig,
  parseIncoming,
  str,
} from './bot-rules';
import { BotService } from './bot-service';
import { learnedTraits, parseLearnedTraits } from './bot-profile-learning';
import { BotWorker } from './bot-worker';

@Controller('api/admin/bot/:accountId')
@UseGuards(LocalWebUiGuard, AdminSessionGuard)
export class BotController {
  constructor(
    private readonly bot: BotService,
    private readonly worker: BotWorker,
    private readonly login: WxLoginService,
    private readonly wx: WxService,
  ) {}

  @Get()
  async read(@Param('accountId') account: string) {
    await this.login.accountForWorkspace(account);
    const stored = this.bot.store.read(account);
    return {
      ...stored,
      documents: this.bot.store.docs(account),
      learnedProfiles: this.bot.store.learnedProfiles(account),
      learnedTraitOptions: Object.entries(learnedTraits).map(([id, label]) => ({
        id,
        label,
      })),
      model: this.bot.models(stored.config),
    };
  }

  @Patch('learned-profile')
  async editLearnedProfile(
    @Param('accountId') account: string,
    @Query('thread') thread: string,
    @Query('sender') sender: string,
    @Body() body: unknown,
  ) {
    const target = key(thread);
    const member = key(sender);
    const data = object(body);
    if (
      typeof data.updatedAt !== 'number' ||
      !Number.isSafeInteger(data.updatedAt) ||
      data.updatedAt <= 0 ||
      Object.keys(data).some(
        (name) => !['updatedAt', 'traits', 'resume'].includes(name),
      ) ||
      (data.resume !== undefined &&
        (data.resume !== true || data.traits !== undefined))
    )
      throw new BadRequestException('学习档案参数无效。');
    const traits =
      data.resume === true
        ? 'resume'
        : Array.isArray(data.traits)
          ? parseLearnedTraits(JSON.stringify(data.traits))
          : undefined;
    if (!traits?.length)
      throw new BadRequestException('请选择有效标签，清空请使用删除。');
    await this.login.accountForWorkspace(account);
    return this.bot.store.editLearnedProfile(
      account,
      target,
      member,
      data.updatedAt,
      traits,
    );
  }

  @Delete('learned-profile')
  @HttpCode(204)
  async clearLearnedProfile(
    @Param('accountId') account: string,
    @Query('thread') thread: string,
    @Query('sender') sender: string,
  ) {
    const target = key(thread);
    const member = key(sender);
    await this.login.accountForWorkspace(account);
    this.bot.store.clearLearnedProfile(account, target, member);
  }

  @Post('embedding-model')
  @HttpCode(200)
  async switchEmbedding(
    @Param('accountId') account: string,
    @Body() body: unknown,
  ) {
    await this.login.accountForWorkspace(account);
    const model = modelId(object(body).model);
    if (!model) throw new BadRequestException('模型名称不能为空。');
    return this.bot.switchEmbedding(account, model);
  }

  @Patch()
  async save(@Param('accountId') account: string, @Body() body: unknown) {
    const x = object(body);
    if (
      typeof x.revision !== 'number' ||
      !Number.isSafeInteger(x.revision) ||
      x.revision < 0
    )
      throw new BadRequestException('缺少配置版本。');
    const config = parseConfig(x.config);
    await this.login.accountForWorkspace(account);
    return { revision: this.bot.store.save(account, x.revision, config) };
  }

  @Patch('conversations/enabled')
  async setConversationEnabled(
    @Param('accountId') account: string,
    @Body() body: unknown,
  ) {
    const { kind, enabled, revision, target: rawTarget } = object(body);
    if (
      (kind !== 'direct' && kind !== 'group') ||
      typeof enabled !== 'boolean' ||
      typeof revision !== 'number' ||
      !Number.isSafeInteger(revision) ||
      revision < 0
    )
      throw new BadRequestException('缺少有效的会话类别、开关或配置版本。');
    const target = key(rawTarget);
    await this.login.accountForWorkspace(account);
    const { config } = this.bot.store.read(account);
    const row = config.conversations.find(
      (item) => item.kind === kind && item.target === target,
    );
    if (row) row.enabled = enabled;
    else
      config.conversations.push({ ...newConversation(kind, target), enabled });
    return {
      revision: this.bot.store.save(account, revision, parseConfig(config)),
    };
  }

  @Get('catalog')
  async catalog(
    @Param('accountId') account: string,
    @Query('kind') kind: unknown,
    @Query('groupId') groupId?: string,
    @Query('cursor') cursor?: string,
    @Query('search') search?: string,
  ) {
    await this.login.accountForWorkspace(account);
    const query = {
      pageQuery: {
        limit: 50,
        ...(cursor ? { cursor: str(cursor, 8192) } : {}),
        ...(search ? { search: str(search, 256) } : {}),
      },
    };
    const page =
      kind === 'group'
        ? await this.wx.api.groups.listGroups({ path: { a: account }, query })
        : kind === 'member'
          ? await this.wx.api.groups.listGroupMembers({
              path: { a: account, room: key(groupId) },
              query,
            })
          : kind === 'direct'
            ? await this.wx.api.contacts.listContacts({
                path: { a: account },
                query,
              })
            : undefined;
    if (!page) throw new BadRequestException('请选择联系人、群组或群成员。');
    return {
      nextCursor: page.nextCursor,
      items: (page.items as unknown[]).flatMap((item) => {
        if (
          !item ||
          typeof item !== 'object' ||
          !('id' in item) ||
          !('displayName' in item) ||
          typeof item.id !== 'string'
        )
          return [];
        return [
          {
            id: item.id,
            name:
              typeof item.displayName === 'string' ? item.displayName : item.id,
          },
        ];
      }),
    };
  }

  @Post('preview')
  @HttpCode(200)
  async preview(@Param('accountId') account: string, @Body() body: unknown) {
    const x = object(body);
    const input = parseIncoming(x.message);
    await this.login.accountForWorkspace(account);
    const { revision, config } = this.bot.store.read(account);
    return this.bot.reply(
      account,
      config,
      revision,
      input,
      x.generate === true,
    );
  }

  @Post('documents')
  async publish(@Param('accountId') account: string, @Body() body: unknown) {
    await this.login.accountForWorkspace(account);
    return this.bot.publish(account, body);
  }

  @Post('documents/:id/rebuild')
  async rebuild(
    @Param('accountId') account: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.login.accountForWorkspace(account);
    return this.bot.publish(account, body ?? {}, key(id));
  }

  @Delete('documents/:id')
  @HttpCode(204)
  async withdraw(@Param('accountId') account: string, @Param('id') id: string) {
    await this.login.accountForWorkspace(account);
    this.bot.store.withdraw(account, key(id));
  }

  @Get('logs')
  async logs(@Param('accountId') account: string) {
    await this.login.accountForWorkspace(account);
    return { items: this.bot.store.logs(account) };
  }

  @Post('logs/:key/reconcile')
  @HttpCode(204)
  async reconcile(
    @Param('accountId') account: string,
    @Param('key') logKey: string,
  ) {
    await this.login.accountForWorkspace(account);
    if (!/^bot-[a-f0-9]{64}$/.test(logKey))
      throw new BadRequestException('发送记录 ID 无效。');
    await this.worker.reconcile(account, logKey);
  }
}
