import { Module } from '@nestjs/common';
import { AdminAuthModule } from '../admin-auth/admin-auth.module';
import { BotModule } from '../bot/bot.module';
import { ApiConfigModule } from '../config/api-config.module';
import { WxModule } from '../wx/wx.module';
import { WorkspaceAnalytics } from './workspace-analytics';
import { WorkspaceController } from './workspace.controller';
import { WorkspaceInbox } from './workspace-inbox';
import { WorkspaceStore } from './workspace-store';

@Module({
  imports: [ApiConfigModule, AdminAuthModule, WxModule, BotModule],
  controllers: [WorkspaceController],
  providers: [WorkspaceStore, WorkspaceAnalytics, WorkspaceInbox],
})
export class WorkspaceModule {}
