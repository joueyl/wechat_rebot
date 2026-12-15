import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { API_CONFIG, type ApiConfig } from './config/api-config';
import { configureWebUi } from './web-ui/web-ui.renderer';
import { WxService } from './wx/wx.service';

async function bootstrap() {
  const serveWebUi = process.argv.includes('--serve-web');
  const app = await NestFactory.create<NestExpressApplication>(
    serveWebUi ? AppModule.withWebUi() : AppModule,
  );

  if (serveWebUi) await configureWebUi(app);

  await app.listen(app.get<ApiConfig>(API_CONFIG).port);
  await app.get(WxService).start();
}
void bootstrap();
