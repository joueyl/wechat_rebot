import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { LocalWebUiGuard } from '../web-ui/local-web-ui.guard';
import {
  AdminAuthService,
  adminUsername,
  sessionLifetimeMs,
} from './admin-auth.service';
import { cookieName, readSession, sessionPath } from './admin-session';

function cookieOptions(req: Request): CookieOptions {
  return {
    path: sessionPath,
    sameSite: 'strict',
    httpOnly: true,
    secure: req.secure,
  };
}

function parseCredentials(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Send a username and password.');
  }
  const { username, password } = body as Record<string, unknown>;
  if (
    typeof username !== 'string' ||
    !username.trim() ||
    username.length > 128 ||
    typeof password !== 'string' ||
    !password ||
    password.length > 1024
  ) {
    throw new BadRequestException('Send a valid username and password.');
  }
  return { username: username.trim(), password };
}

@Controller('api/admin')
@UseGuards(LocalWebUiGuard)
export class AdminAuthController {
  constructor(private readonly auth: AdminAuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!req.is('application/json')) {
      throw new HttpException(
        'Use application/json.',
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      );
    }
    const { username, password } = parseCredentials(body);
    const retryAfter = this.auth.retryAfter();
    if (retryAfter) {
      res.setHeader('Retry-After', String(retryAfter));
      throw new HttpException(
        'Too many login attempts.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const session = this.auth.authenticate(
      username,
      password,
      readSession(req),
    );
    if (!session)
      throw new UnauthorizedException('Invalid username or password.');
    res.cookie(cookieName, session, {
      ...cookieOptions(req),
      maxAge: sessionLifetimeMs,
    });
    return { username: adminUsername };
  }

  @Get('session')
  session(@Req() req: Request) {
    if (!this.auth.hasSession(readSession(req))) {
      throw new UnauthorizedException('Administrator session required.');
    }
    return { username: adminUsername };
  }

  @Delete('session')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.auth.revoke(readSession(req));
    res.clearCookie(cookieName, cookieOptions(req));
  }
}
