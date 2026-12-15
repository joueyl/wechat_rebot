import { DynamicModule, Module } from '@nestjs/common';
import { AdminAuthModule } from './admin-auth/admin-auth.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { BotModule } from './bot/bot.module';
import { ApiConfigModule } from './config/api-config.module';
import { WebUiModule } from './web-ui/web-ui.module';
import { WorkspaceModule } from './workspace/workspace.module';
import { WxModule } from './wx/wx.module';

@Module({
  imports: [
    ApiConfigModule,
    AdminAuthModule,
    WxModule,
    WorkspaceModule,
    BotModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {
  static withWebUi(): DynamicModule {
    return { module: AppModule, imports: [WebUiModule] };
  }
}
