import { Module } from '@nestjs/common';
import { ApiConfigModule } from '../config/api-config.module';
import { LocalWebUiGuard } from '../web-ui/local-web-ui.guard';
import { WxLoginController } from './login/wx-login.controller';
import { WxLoginService } from './login/wx-login.service';
import { WxService } from './wx.service';

@Module({
  imports: [ApiConfigModule],
  controllers: [WxLoginController],
  providers: [WxService, WxLoginService, LocalWebUiGuard],
  exports: [WxService, WxLoginService],
})
export class WxModule {}
