import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';

const localAddresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;

@Injectable()
export class LocalWebUiGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const { host, origin, forwarded } = req.headers;
    if (
      !localAddresses.has(req.socket.remoteAddress ?? '') ||
      !host ||
      !localHost.test(host) ||
      forwarded ||
      req.headers['x-real-ip'] ||
      Object.keys(req.headers).some((name) => name.startsWith('x-forwarded-'))
    ) {
      return false;
    }

    const expectedOrigin = URL.parse(`${req.protocol}://${host}`)?.origin;
    const site = req.get('Sec-Fetch-Site');
    if (
      !expectedOrigin ||
      (site && site !== 'same-origin' && site !== 'none')
    ) {
      return false;
    }

    if (origin !== undefined) return origin === expectedOrigin;
    return req.method === 'GET' || req.method === 'HEAD';
  }
}
