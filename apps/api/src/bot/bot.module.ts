import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { ApiConfigModule } from '../config/api-config.module';
import { WxModule } from '../wx/wx.module';
import { WorkspaceStore } from '../workspace/workspace-store';
import { TaskReminders } from '../workspace/task-reminders';
import { BotController } from './bot.controller';
import { BotImages } from './bot-images';
import { BotMentions } from './bot-mentions';
import { BotModel } from './bot-model';
import { BotProviderController } from './bot-provider.controller';
import { BotProviders } from './bot-providers';
import { BotRagController, BotRagIndexer } from './bot-rag';
import { BotRagEmbedding } from './bot-rag-embedding';
import { BotService } from './bot-service';
import { BotStore } from './bot-store';
import { BotWorker } from './bot-worker';

@Module({
  imports: [AdminAuthModule, ApiConfigModule, WxModule],
  controllers: [BotController, BotProviderController, BotRagController],
  providers: [
    WorkspaceStore,
    TaskReminders,
    BotModel,
    BotStore,
    BotService,
    BotWorker,
    BotProviders,
    BotRagIndexer,
    BotRagEmbedding,
    BotMentions,
    BotImages,
  ],
  exports: [BotStore, WorkspaceStore, TaskReminders],
})
export class BotModule {}
