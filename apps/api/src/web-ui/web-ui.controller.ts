import { Controller, Get, Render } from '@nestjs/common';

@Controller('ui')
export class WebUiController {
  @Get(['', '{*path}'])
  @Render('web-ui')
  render() {
    return { title: '管理员登录 · 微信机器人管理台' };
  }
}
