import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { API_CONFIG, type ApiConfig } from '../config/api-config';

export const adminUsername = 'admin';
export const sessionLifetimeMs = 8 * 60 * 60 * 1000;
const failureWindowMs = 60 * 1000;
const maxFailures = 5;
const maxSessions = 64;
const digest = (value: string) => createHash('sha256').update(value).digest();
const usernameDigest = digest(adminUsername);

@Injectable()
export class AdminAuthService {
  private readonly passwordDigest?: Buffer;
  private readonly sessions = new Map<string, number>();
  private failures = 0;
  private failureDeadline = 0;

  constructor(@Inject(API_CONFIG) config: ApiConfig) {
    if (config.adminPassword)
      this.passwordDigest = digest(config.adminPassword);
  }

  retryAfter(now = Date.now()) {
    if (now >= this.failureDeadline) {
      this.failures = 0;
      this.failureDeadline = 0;
    }
    return this.failures >= maxFailures
      ? Math.ceil((this.failureDeadline - now) / 1000)
      : 0;
  }

  authenticate(username: string, password: string, previousId?: string) {
    if (!this.passwordDigest) {
      throw new ServiceUnavailableException(
        'Administrator login is not configured.',
      );
    }
    const validUsername = timingSafeEqual(digest(username), usernameDigest);
    const validPassword = timingSafeEqual(
      digest(password),
      this.passwordDigest,
    );
    const now = Date.now();
    if (!validUsername || !validPassword) {
      if (!this.failures) this.failureDeadline = now + failureWindowMs;
      this.failures++;
      return undefined;
    }
    this.failures = 0;
    this.failureDeadline = 0;
    this.revoke(previousId);
    for (const [id, expiresAt] of this.sessions) {
      if (expiresAt <= now) this.sessions.delete(id);
    }
    if (this.sessions.size >= maxSessions) {
      for (const oldestId of this.sessions.keys()) {
        this.sessions.delete(oldestId);
        break;
      }
    }
    const id = randomBytes(32).toString('base64url');
    this.sessions.set(id, now + sessionLifetimeMs);
    return id;
  }

  hasSession(id?: string) {
    if (!id) return false;
    const expiresAt = this.sessions.get(id);
    if (expiresAt === undefined) return false;
    if (expiresAt > Date.now()) return true;
    this.sessions.delete(id);
    return false;
  }

  revoke(id?: string) {
    if (id) this.sessions.delete(id);
  }
}
