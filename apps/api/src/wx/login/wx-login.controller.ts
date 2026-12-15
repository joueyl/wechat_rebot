import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { LocalWebUiGuard } from '../../web-ui/local-web-ui.guard';
import { WxLoginService } from './wx-login.service';

@Controller('api/wx/accounts')
@UseGuards(LocalWebUiGuard)
export class WxLoginController {
  constructor(private readonly login: WxLoginService) {}

  @Get()
  list() {
    return this.login.listAccounts();
  }

  @Post()
  create(@Body() body: unknown) {
    return this.login.createAccount(body);
  }

  @Get(':accountId/avatar')
  async avatar(@Param('accountId') accountId: string) {
    const { buffer, contentType } = await this.login.avatar(accountId);
    return new StreamableFile(buffer, { type: contentType });
  }

  @Post(':accountId/avatar/refresh')
  @HttpCode(HttpStatus.ACCEPTED)
  async refreshAvatar(@Param('accountId') accountId: string) {
    await this.login.refreshOwnAvatar(accountId);
    return { accepted: true };
  }

  @Post(':accountId/logout')
  @HttpCode(HttpStatus.ACCEPTED)
  logout(
    @Param('accountId') accountId: string,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.login.logout(accountId, key);
  }

  @Get(':accountId/logout/:operationId')
  logoutStatus(
    @Param('accountId') accountId: string,
    @Param('operationId') operationId: string,
  ) {
    return this.login.logoutStatus(accountId, operationId);
  }

  @Post(':accountId/login')
  @HttpCode(HttpStatus.ACCEPTED)
  start(
    @Param('accountId') accountId: string,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.login.start(accountId, key);
  }

  @Get(':accountId/login/:operationId')
  status(
    @Param('accountId') accountId: string,
    @Param('operationId') operationId: string,
  ) {
    return this.login.status(accountId, operationId);
  }

  @Get(':accountId/login/:operationId/qr')
  async qr(
    @Param('accountId') accountId: string,
    @Param('operationId') operationId: string,
  ) {
    const image = await this.login.qr(accountId, operationId);
    return new StreamableFile(image, { type: 'image/png' });
  }

  @Delete(':accountId/login/:operationId')
  cancel(
    @Param('accountId') accountId: string,
    @Param('operationId') operationId: string,
  ) {
    return this.login.cancel(accountId, operationId);
  }
}
