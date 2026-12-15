import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureWebUi } from '../src/web-ui/web-ui.renderer';

describe('HTTP routes', () => {
  let app: NestExpressApplication | undefined;
  let webDist: string | undefined;

  afterEach(async () => {
    await app?.close();
    if (webDist) await rm(webDist, { recursive: true, force: true });
    app = undefined;
    webDist = undefined;
  });

  it('provides the original routes in development without /ui', async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    await app.init();

    const server = request(app.getHttpServer());
    await server.get('/').expect(200, 'Hello World!');
    await server.get('/api/health').expect(200, { status: 'ok' });
    await server.get('/ui').expect(404);
  });

  it('renders /ui with the built assets without replacing the API', async () => {
    webDist = await mkdtemp(join(tmpdir(), 'wechat-ui-test-'));
    await mkdir(join(webDist, '.vite'));
    await mkdir(join(webDist, 'assets'));
    await writeFile(
      join(webDist, '.vite', 'manifest.json'),
      JSON.stringify({
        'index.html': {
          file: 'assets/ui.js',
          css: ['assets/ui.css'],
        },
      }),
    );
    await writeFile(join(webDist, 'assets', 'ui.js'), 'export {};');
    await writeFile(join(webDist, 'assets', 'ui.css'), 'body {}');

    const module = await Test.createTestingModule({
      imports: [AppModule.withWebUi()],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    await configureWebUi(app, webDist);
    await app.init();

    const server = request(app.getHttpServer());
    await server.get('/').expect(200, 'Hello World!');
    await server.get('/api/health').expect(200, { status: 'ok' });
    await server.get('/api/unknown').expect(404);
    const ui = await server
      .get('/ui')
      .expect(200)
      .expect('Content-Type', /html/);
    expect(ui.text).toContain('src="/assets/ui.js"');
    expect(ui.text).toContain('href="/assets/ui.css"');
    await server
      .get('/ui/accounts/example/tasks')
      .expect(200)
      .expect('Content-Type', /html/)
      .expect(/data-router-base="\/ui"/);
    await server.get('/assets/ui.js').expect(200, 'export {};');
    await server.get('/assets/ui.css').expect(200, 'body {}');
  });
});
