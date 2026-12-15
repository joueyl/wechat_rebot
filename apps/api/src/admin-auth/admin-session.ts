import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { AdminAuthService } from './admin-auth.service';

export const cookieName = 'wx_admin_session';
export const sessionPath = '/api/admin';

export function readSession(req: Request): string | undefined {
  const cookie = req.headers.cookie
    ?.split(';')
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${cookieName}=`));
  const id = cookie?.slice(cookieName.length + 1);
  return id && /^[a-zA-Z0-9_-]{43}$/.test(id) ? id : undefined;
}

@Injectable()
export class AdminSessionGuard implements CanActivate {
  constructor(private readonly auth: AdminAuthService) {}

  canActivate(context: ExecutionContext) {
    if (
      !this.auth.hasSession(
        readSession(context.switchToHttp().getRequest<Request>()),
      )
    ) {
      throw new UnauthorizedException('Administrator session required.');
    }
    return true;
  }
}
