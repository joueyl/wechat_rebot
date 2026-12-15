import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { API_CONFIG, readApiConfig } from '../src/config/api-config';

describe('Local administrator authentication', () => {
  let app: NestExpressApplication | undefined;
  let origin: string;
  const loginPath = '/api/admin/login';
  const sessionPath = '/api/admin/session';
  const password = randomBytes(24).toString('base64url');
  const credentials = { username: 'admin', password };

  async function start(adminPassword?: string) {
    const testingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(API_CONFIG)
      .useValue(
        readApiConfig({
          NODE_ENV: 'test',
          WX_AUTO_START: '0',
          ADMIN_PASSWORD: adminPassword,
        }),
      )
      .compile();
    app = testingModule.createNestApplication<NestExpressApplication>();
    await app.listen(0, '127.0.0.1');
    origin = await app.getUrl();
    return request(origin);
  }

  afterEach(async () => {
    jest.restoreAllMocks();
    await app?.close();
    app = undefined;
  });

  it('returns a private session, rotates it at login, and revokes it at logout', async () => {
    const server = await start(password);
    await server.get(sessionPath).expect(401);
    const signedIn = await server
      .post(loginPath)
      .set('Origin', origin)
      .send(credentials)
      .expect(200, { username: 'admin' })
      .expect('Cache-Control', 'no-store');
    const initial = signedIn.get('Set-Cookie')?.[0] ?? '';
    expect(initial).toMatch(/^wx_admin_session=[\w-]{43};/);
    expect(initial).toContain('HttpOnly');
    expect(initial).toContain('SameSite=Strict');
    expect(initial).toContain('Path=/api/admin');
    const firstCookie = initial.split(';')[0];
    await server
      .get(sessionPath)
      .set('Cookie', firstCookie)
      .expect(200, { username: 'admin' });
    const rotated = await server
      .post(loginPath)
      .set('Origin', origin)
      .set('Cookie', firstCookie)
      .send(credentials)
      .expect(200);
    const secondCookie = rotated.get('Set-Cookie')?.[0].split(';')[0] ?? '';
    expect(secondCookie).not.toBe(firstCookie);
    await server.get(sessionPath).set('Cookie', firstCookie).expect(401);
    await server.delete(sessionPath).set('Cookie', secondCookie).expect(403);
    await server.get(sessionPath).set('Cookie', secondCookie).expect(200);
    await server
      .delete(sessionPath)
      .set('Origin', origin)
      .set('Cookie', secondCookie)
      .expect(204);
    await server.get(sessionPath).set('Cookie', secondCookie).expect(401);
  });

  it('rejects cross-origin and malformed requests without issuing a session', async () => {
    const server = await start(password);
    await server.post(loginPath).send(credentials).expect(403);
    await server
      .post(loginPath)
      .set('Origin', 'http://localhost:5999')
      .send(credentials)
      .expect(403);
    await server
      .post(loginPath)
      .set('Origin', origin)
      .type('form')
      .send(credentials)
      .expect(415);
    await server
      .post(loginPath)
      .set('Origin', origin)
      .send({ username: 'admin' })
      .expect(400);
    const badUser = await server
      .post(loginPath)
      .set('Origin', origin)
      .send({ username: 'unknown', password })
      .expect(401);
    const badPassword = await server
      .post(loginPath)
      .set('Origin', origin)
      .send({ username: 'admin', password: 'incorrect' })
      .expect(401);
    expect(badUser.body).toEqual(badPassword.body);
    expect(badPassword.get('Set-Cookie')).toBeUndefined();
  });

  it('rejects credentials when no password is configured', async () => {
    const server = await start();
    await server
      .post(loginPath)
      .set('Origin', origin)
      .send(credentials)
      .expect(503);
    await server.get(sessionPath).expect(401);
  });

  it('throttles repeated failures and expires sessions on the server', async () => {
    const server = await start(password);
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    for (let index = 0; index < 5; index++) {
      await server
        .post(loginPath)
        .set('Origin', origin)
        .send({ username: 'admin', password: 'incorrect' })
        .expect(401);
    }
    await server
      .post(loginPath)
      .set('Origin', origin)
      .send(credentials)
      .expect(429)
      .expect('Retry-After', '60');
    clock.mockReturnValue(now + 60_000);
    const response = await server
      .post(loginPath)
      .set('Origin', origin)
      .send(credentials)
      .expect(200);
    const cookie = response.get('Set-Cookie')?.[0].split(';')[0] ?? '';
    clock.mockReturnValue(now + 60_000 + 8 * 60 * 60 * 1000);
    await server.get(sessionPath).set('Cookie', cookie).expect(401);
  });
});
