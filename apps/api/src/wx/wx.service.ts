import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { startWxDaemon, WxClient } from '@wechat-bot/wx';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { API_CONFIG, type ApiConfig } from '../config/api-config';

@Injectable()
export class WxService {
  private readonly logger = new Logger(WxService.name);
  private readonly client: WxClient;
  private isManagedDaemonReady: () => boolean = () => false;

  constructor(@Inject(API_CONFIG) private readonly config: ApiConfig) {
    this.client = new WxClient({
      port: config.wx.port,
      token: config.wx.token,
      getToken: config.wx.autoStart ? () => this.readManagedToken() : undefined,
    });
  }

  get api(): WxClient['api'] {
    return this.client.api;
  }

  get hasCredentialSource(): boolean {
    return Boolean(this.config.wx.token || this.config.wx.autoStart);
  }

  isOnline(): Promise<boolean> {
    return this.client.isOnline();
  }

  listAccounts(): ReturnType<WxClient['listAccounts']> {
    return this.client.listAccounts();
  }

  async start() {
    const { autoStart, port, dataDir } = this.config.wx;
    if (!autoStart) return;

    try {
      let ready = false;
      const child = await startWxDaemon({
        port,
        dataDir,
        onReady: () => {
          ready = true;
        },
      });
      this.isManagedDaemonReady = () =>
        ready &&
        !child.killed &&
        child.exitCode === null &&
        child.signalCode === null;
      child.once('spawn', () =>
        this.logger.log(
          `Started wx serve (127.0.0.1:${port}, PID: ${child.pid}).`,
        ),
      );
      child.once('error', () =>
        this.logger.error(
          'Could not launch wx; the Nest API is still running.',
        ),
      );
      child.once('exit', (code, signal) => {
        if (code === 0) return;
        this.logger.warn(
          `wx exited (${signal ?? code}); check port ${port}, data directory permissions, and whether another wx instance is running.`,
        );
      });
      child.unref();
    } catch {
      this.logger.error(
        'Could not resolve the installed wx executable. Run pnpm install and pnpm wx version to check it.',
      );
    }
  }

  private async readManagedToken(): Promise<string> {
    const unavailable = () =>
      new ServiceUnavailableException({
        code: 'wx_token_not_ready',
        message: 'The managed wx daemon or its automatic token is not ready.',
      });

    // Never send a previously stored owner token to an already-occupied port.
    if (!this.isManagedDaemonReady()) throw unavailable();

    let token: string;
    try {
      const file = await readFile(
        join(this.config.wx.dataDir, 'api-token'),
        'utf8',
      );
      token = file.trim();
    } catch {
      throw unavailable();
    }
    if (!this.isManagedDaemonReady() || !/^[A-Za-z0-9._~+/=-]+$/.test(token)) {
      throw unavailable();
    }
    return token;
  }
}
