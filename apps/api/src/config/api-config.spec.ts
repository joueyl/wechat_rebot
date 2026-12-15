import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readApiConfig } from './api-config';

describe('API environment', () => {
  let apiDir: string;

  beforeEach(async () => {
    apiDir = await mkdtemp(join(tmpdir(), 'wechat-api-env-'));
  });

  afterEach(async () => {
    await rm(apiDir, { recursive: true, force: true });
  });

  it('uses defaults when no file exists', () => {
    const config = readApiConfig({}, apiDir);
    expect(config.port).toBe(3000);
    expect(config.wx).toMatchObject({ autoStart: true, port: 6174 });
  });

  it('loads .env values, respects overrides and resolves local paths', async () => {
    await writeFile(
      join(apiDir, '.env'),
      'PORT=3100\nWX_PORT=6175\nWX_AUTO_START=0\nAGENT_WECHAT_DATA_DIR=local-data\nWX_API_TOKEN=\n',
    );
    const config = readApiConfig({ PORT: '3200' }, apiDir);
    expect(config.port).toBe(3200);
    expect(config.wx).toEqual({
      autoStart: false,
      port: 6175,
      dataDir: resolve(apiDir, 'local-data'),
      token: undefined,
    });
  });

  it('ignores the local file when NODE_ENV=test', async () => {
    await writeFile(join(apiDir, '.env'), 'PORT=3100');
    expect(readApiConfig({ NODE_ENV: 'test' }, apiDir).port).toBe(3000);
  });

  it('loads the administrator password only from the server configuration', async () => {
    const filePassword = ' file-fixture ';
    const processPassword = ' process-fixture ';
    await writeFile(join(apiDir, '.env'), `ADMIN_PASSWORD="${filePassword}"`);
    expect(readApiConfig({}, apiDir).adminPassword).toBe(filePassword);
    expect(
      readApiConfig({ ADMIN_PASSWORD: processPassword }, apiDir).adminPassword,
    ).toBe(processPassword);
    expect(
      readApiConfig({ ADMIN_PASSWORD: '' }, apiDir).adminPassword,
    ).toBeUndefined();
    expect(
      readApiConfig({ NODE_ENV: 'test' }, apiDir).adminPassword,
    ).toBeUndefined();
  });

  it('rejects unknown file keys but not unrelated process environment variables', async () => {
    expect(readApiConfig({ UNRELATED: '1' }, apiDir).port).toBe(3000);
    await writeFile(join(apiDir, '.env'), 'WX_PORRT=6174');
    expect(() => readApiConfig({}, apiDir)).toThrow('WX_PORRT');
  });

  it.each([
    [{ PORT: 'not-a-port' }, 'PORT must be an integer'],
    [{ WX_PORT: '65536' }, 'WX_PORT must be an integer'],
    [{ WX_AUTO_START: 'true' }, 'WX_AUTO_START must be 0 or 1'],
    [{ PORT: '6174' }, 'PORT and WX_PORT must differ'],
  ])('rejects invalid settings %#', (env, error) => {
    expect(() => readApiConfig(env, apiDir)).toThrow(error);
  });
});
