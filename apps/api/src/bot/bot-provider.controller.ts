import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Optional,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { AdminSessionGuard } from '../admin-auth/admin-session';
import { LocalWebUiGuard } from '../web-ui/local-web-ui.guard';
import { BotProviders } from './bot-providers';
import { BotRagEmbedding } from './bot-rag-embedding';
import { object, replyProvider } from './bot-rules';

@Controller('api/admin/bot-providers')
@UseGuards(LocalWebUiGuard, AdminSessionGuard)
export class BotProviderController {
  constructor(
    private readonly providers: BotProviders,
    @Optional() private readonly embedding?: BotRagEmbedding,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list() {
    return { items: this.providers.list() };
  }

  @Patch(':provider')
  @Header('Cache-Control', 'no-store')
  update(@Param('provider') provider: string, @Body() body: unknown) {
    const id = replyProvider(provider);
    const items = this.providers.update(id, object(body).apiKey);
    if (id === 'openai') void this.embedding?.test(id).catch(() => undefined);
    return { items };
  }
}
