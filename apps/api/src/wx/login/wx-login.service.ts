import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { WxApiError, type WxSchemas } from '@wechat-bot/wx';
import { randomUUID } from 'node:crypto';
import { WxService } from '../wx.service';

type LoginOperation = WxSchemas['NativeOperation'];

function record(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function identifier(value: string, name: string): string {
  if (
    !value.trim() ||
    value.length > 200 ||
    value === '.' ||
    value === '..' ||
    value.includes('/') ||
    value.includes('\\') ||
    /\p{Cc}/u.test(value)
  ) {
    throw new BadRequestException(`Invalid ${name}.`);
  }
  return value;
}

function publicAccount(value: unknown) {
  const item = record(value);
  if (!item || typeof item.id !== 'string' || !item.id) {
    throw new BadGatewayException('wx returned an invalid account.');
  }
  return {
    id: item.id,
    alias: typeof item.alias === 'string' ? item.alias : null,
    authenticated: item.authenticated === true,
    connection: typeof item.connection === 'string' ? item.connection : null,
  };
}

function publicOperation(
  operation: Pick<
    LoginOperation,
    'id' | 'accountId' | 'state' | 'createdAt' | 'updatedAt'
  >,
) {
  return {
    id: operation.id,
    accountId: operation.accountId,
    state: operation.state,
    createdAt: operation.createdAt,
    updatedAt: operation.updatedAt,
  };
}

function text(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function validKey(key?: string) {
  if (key !== undefined && !/^[!-~]{1,200}$/.test(key)) {
    throw new BadRequestException('Invalid Idempotency-Key.');
  }
}

function logoutOperation(
  value: unknown,
  accountId: string,
  expectedId?: string,
) {
  const item = record(value);
  if (
    !item ||
    item.kind !== 'logout' ||
    item.accountId !== accountId ||
    typeof item.id !== 'string' ||
    !item.id ||
    (expectedId && item.id !== expectedId) ||
    typeof item.state !== 'string' ||
    typeof item.createdAt !== 'string' ||
    typeof item.updatedAt !== 'string'
  ) {
    throw new BadGatewayException('wx returned an invalid logout operation.');
  }
  return publicOperation({
    id: item.id,
    accountId,
    state: item.state,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  });
}

const avatarTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

function wxErrorMessage(error: WxApiError): string {
  switch (error.code) {
    case 'account_not_found':
      return '未找到 wx 账号。请先创建账号，再使用返回的账号 ID。';
    case 'account_alias_conflict':
      return '该账号别名已存在。请选择已有账号，或换一个别名。';
    case 'not_found':
      return '资源不存在。请检查账号 ID 和本次登录返回的操作 ID。';
    case 'login_challenge_superseded':
      return '二维码已更新，请重新查询当前登录状态并获取二维码。';
    default:
      return error.status === 403
        ? 'wx 拒绝此操作，请检查后端令牌的权限。'
        : 'wx 拒绝此请求，请根据响应中的 code 检查。';
  }
}

@Injectable()
export class WxLoginService {
  private readonly avatarRefresh = new Map<string, number>();

  constructor(private readonly wx: WxService) {}

  async accountForWorkspace(accountId: string) {
    const a = identifier(accountId, 'account ID');
    const value = await this.call(() =>
      this.wx.api.accounts.getAccount({ path: { a } }),
    );
    const account = publicAccount(value);
    if (account.id !== a)
      throw new NotFoundException('Use the canonical account ID.');
    return account;
  }

  async readMessagePage(accountId: string, cursor?: string) {
    const a = identifier(accountId, 'account ID');
    return this.call(() =>
      this.wx.api.messages.searchMessages({
        path: { a },
        query: { pageQuery: { limit: 200, cursor } },
      }),
    );
  }

  async removeWorkspaceAccount(accountId: string) {
    const account = await this.accountForWorkspace(accountId);
    if (account.authenticated) {
      throw new HttpException(
        {
          code: 'account_still_signed_in',
          message: 'Sign out before removing the account.',
        },
        409,
      );
    }
    const result = await this.call(() =>
      this.wx.api.accounts.removeAccount({
        path: { a: accountId },
        body: { confirmAccountId: accountId },
      }),
    );
    if (result.accountId !== accountId || !result.removed) {
      throw new BadGatewayException('wx did not confirm account removal.');
    }
  }

  async listAccounts() {
    const result = record(
      await this.call(() => this.wx.api.accounts.listAccounts()),
    );
    if (!Array.isArray(result?.items)) {
      throw new BadGatewayException('wx returned an invalid account list.');
    }
    const items = result.items.map((value: unknown) => ({
      account: publicAccount(value),
      ownUsername: text(record(value)?.ownUsername),
    }));
    const enriched: Awaited<ReturnType<WxLoginService['withProfile']>>[] = [];
    for (let index = 0; index < items.length; index += 8) {
      enriched.push(
        ...(await Promise.all(
          items
            .slice(index, index + 8)
            .map(({ account, ownUsername }) =>
              this.withProfile(account, ownUsername),
            ),
        )),
      );
    }
    return { items: enriched };
  }

  private async withProfile(
    account: ReturnType<typeof publicAccount>,
    ownUsername: string | null,
  ) {
    if (!account.authenticated || !ownUsername) {
      return { ...account, nickname: null, wechatId: null };
    }
    try {
      const contact = await this.call(() =>
        this.wx.api.contacts.getContact({
          path: { a: account.id, id: ownUsername },
        }),
      );
      if (contact.username === ownUsername) {
        return {
          ...account,
          nickname: text(contact.nickname) ?? text(contact.displayName),
          wechatId: text(contact.alias) ?? ownUsername,
        };
      }
    } catch {
      // An unavailable self contact must not prevent account management.
    }
    return { ...account, nickname: null, wechatId: ownUsername };
  }

  private async ownContact(accountId: string) {
    const a = identifier(accountId, 'account ID');
    const account = record(
      await this.call(() => this.wx.api.accounts.getAccount({ path: { a } })),
    );
    const id = text(account?.ownUsername);
    if (account?.authenticated !== true || !id) {
      throw new NotFoundException('Account avatar not available.');
    }
    return { a, id };
  }

  async avatar(accountId: string) {
    const path = await this.ownContact(accountId);
    return this.call(async () => {
      const response = await this.wx.api.contacts.getAvatar({ path });
      const contentType = response.headers
        .get('content-type')
        ?.split(';')[0]
        .trim()
        .toLowerCase();
      if (!contentType || !avatarTypes.has(contentType)) {
        await response.body?.cancel();
        throw new BadGatewayException(
          'wx returned an unsupported avatar type.',
        );
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      return { buffer, contentType };
    });
  }

  async refreshOwnAvatar(accountId: string) {
    const path = await this.ownContact(accountId);
    const key = JSON.stringify(path);
    const now = Date.now();
    for (const [key, expiry] of this.avatarRefresh) {
      if (expiry <= now) this.avatarRefresh.delete(key);
    }
    if (this.avatarRefresh.has(key) || this.avatarRefresh.size >= 256) return;
    this.avatarRefresh.set(key, now + 60_000);
    try {
      await this.call(() => this.wx.api.contacts.refreshAvatar({ path }));
    } catch (error) {
      this.avatarRefresh.delete(key);
      throw error;
    }
  }

  async logout(accountId: string, key?: string) {
    const a = identifier(accountId, 'account ID');
    validKey(key);
    const value = await this.call(() =>
      this.wx.api.auth.logout({
        path: { a },
        headers: { 'Idempotency-Key': key ?? randomUUID() },
      }),
    );
    return logoutOperation(value, a);
  }

  async logoutStatus(accountId: string, operationId: string) {
    const a = identifier(accountId, 'account ID');
    const id = identifier(operationId, 'operation ID');
    const operation = await this.call(() =>
      this.wx.api.accounts.getAccountOperation({ path: { a, id } }),
    );
    if (operation.kind !== 'logout')
      throw new NotFoundException('Logout operation not found.');
    return logoutOperation(operation, a, id);
  }

  async createAccount(body: unknown) {
    const input = record(body ?? {});
    if (!input || Object.keys(input).some((key) => key !== 'alias')) {
      throw new BadRequestException(
        'Only the optional alias field is accepted.',
      );
    }
    if (input.alias !== undefined && typeof input.alias !== 'string') {
      throw new BadRequestException('alias must be a string.');
    }
    const alias = input.alias?.trim();
    if (alias !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(alias)) {
      throw new BadRequestException({
        code: 'invalid_account_alias',
        message:
          '账号别名须为 1–64 个英文字母、数字、下划线或短横线，也可以省略。',
      });
    }
    const created = publicAccount(
      await this.call(() =>
        this.wx.api.accounts.createAccount({ body: { alias } }),
      ),
    );
    return { id: created.id, alias: created.alias ?? alias ?? null };
  }

  async start(accountId: string, key?: string) {
    const a = identifier(accountId, 'account ID');
    validKey(key);
    const operation = await this.call(() =>
      this.wx.api.auth.login({
        path: { a },
        body: { strategy: 'qr' },
        ...(key === undefined ? {} : { headers: { 'Idempotency-Key': key } }),
      }),
    );
    if (operation.kind !== 'login') {
      throw new BadGatewayException('wx returned an invalid login operation.');
    }
    return publicOperation(operation);
  }

  async status(accountId: string, operationId: string) {
    const { operation } = await this.findLogin(accountId, operationId);
    return publicOperation(operation);
  }

  async qr(accountId: string, operationId: string) {
    const { path } = await this.findLogin(accountId, operationId);
    return this.call(async () => {
      const response = await this.wx.api.auth.getAccountOperationQr({ path });
      const type = response.headers.get('content-type')?.split(';')[0].trim();
      if (type !== 'image/png') {
        await response.body?.cancel();
        throw new BadGatewayException('wx returned an invalid QR image.');
      }
      return Buffer.from(await response.arrayBuffer());
    });
  }

  async cancel(accountId: string, operationId: string) {
    const { path } = await this.findLogin(accountId, operationId);
    const operation = await this.call(() =>
      this.wx.api.accounts.cancelAccountOperation({ path }),
    );
    return publicOperation(operation);
  }

  private async findLogin(accountId: string, operationId: string) {
    const path = {
      a: identifier(accountId, 'account ID'),
      id: identifier(operationId, 'operation ID'),
    };
    const operation = await this.call(() =>
      this.wx.api.accounts.getAccountOperation({ path }),
    );
    if (operation.kind !== 'login') {
      throw new NotFoundException('Login operation not found.');
    }
    return { path, operation };
  }

  private async call<T>(request: () => Promise<T>): Promise<T> {
    if (!this.wx.hasCredentialSource) {
      throw new ServiceUnavailableException({
        code: 'wx_token_not_configured',
        message: 'Configure WX_API_TOKEN on the backend.',
      });
    }
    try {
      return await request();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof WxApiError) {
        if (error.status === 401) {
          throw new ServiceUnavailableException({
            code: 'wx_token_rejected',
            message: 'wx rejected the configured server token.',
          });
        }
        if (error.status >= 400 && error.status < 500) {
          throw new HttpException(
            {
              code: error.code ?? 'wx_request_rejected',
              message: wxErrorMessage(error),
            },
            error.status,
          );
        }
      }
      throw new BadGatewayException({
        code: 'wx_unavailable',
        message: 'wx did not complete the request.',
      });
    }
  }
}
