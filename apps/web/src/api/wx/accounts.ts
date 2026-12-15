import { HttpError, requestBlob, requestJson, requestVoid } from '../request';

interface AccountIdentity {
  id: string;
  alias: string | null;
}

export interface WxAccount extends AccountIdentity {
  authenticated: boolean;
  connection: string | null;
  nickname: string | null;
  wechatId: string | null;
}

export interface WxLoginOperation {
  id: string;
  accountId: string;
  state: string;
  updatedAt: string;
}

const accountsPath = '/wx/accounts';

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid wx response.');
  }
  return value as Record<string, unknown>;
}

function identity(data: unknown): AccountIdentity {
  const { id, alias } = record(data);
  if (
    typeof id !== 'string' ||
    !id ||
    (alias !== null && typeof alias !== 'string')
  ) {
    throw new Error('Invalid wx account.');
  }
  return { id, alias };
}

function account(data: unknown): WxAccount {
  const { authenticated, connection, nickname, wechatId } = record(data);
  if (
    typeof authenticated !== 'boolean' ||
    (connection !== null && typeof connection !== 'string')
  ) {
    throw new Error('Invalid wx account status.');
  }
  return {
    ...identity(data),
    authenticated,
    connection,
    nickname: typeof nickname === 'string' ? nickname : null,
    wechatId: typeof wechatId === 'string' ? wechatId : null,
  };
}

function operation(expectedAccount: string, expectedId?: string) {
  return (data: unknown): WxLoginOperation => {
    const { id, accountId, state, updatedAt } = record(data);
    if (
      typeof id !== 'string' ||
      !id ||
      (expectedId && id !== expectedId) ||
      accountId !== expectedAccount ||
      typeof state !== 'string' ||
      !state ||
      typeof updatedAt !== 'string'
    ) {
      throw new Error('Invalid wx login operation.');
    }
    return { id, accountId, state, updatedAt };
  };
}

function segment(id: string) {
  if (!id || id === '.' || id === '..' || /[/\\]/.test(id)) {
    throw new Error('Invalid wx identifier.');
  }
  return encodeURIComponent(id);
}

function loginPath(accountId: string) {
  return `${accountsPath}/${segment(accountId)}/login` as const;
}

function logoutPath(accountId: string) {
  return `${accountsPath}/${segment(accountId)}/logout` as const;
}

export function wxAvatarSrc(accountId: string) {
  return `/api${accountsPath}/${segment(accountId)}/avatar` as const;
}

export function refreshWxAvatar(accountId: string, signal?: AbortSignal) {
  return requestVoid(`${accountsPath}/${segment(accountId)}/avatar/refresh`, {
    method: 'POST',
    signal,
  });
}

export function startWxLogout(
  accountId: string,
  key: string,
  signal?: AbortSignal,
) {
  return requestJson(logoutPath(accountId), operation(accountId), {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    signal,
  });
}

export function getWxLogout(
  accountId: string,
  operationId: string,
  signal?: AbortSignal,
) {
  return requestJson(
    `${logoutPath(accountId)}/${segment(operationId)}`,
    operation(accountId, operationId),
    { signal },
  );
}

function operationPath(accountId: string, operationId: string) {
  return `${loginPath(accountId)}/${segment(operationId)}` as const;
}

export function listWxAccounts(signal?: AbortSignal) {
  return requestJson(
    accountsPath,
    (data) => {
      const { items } = record(data);
      if (!Array.isArray(items)) throw new Error('Invalid wx account list.');
      return items.map(account);
    },
    { signal },
  );
}

export function createWxAccount(alias: string, signal?: AbortSignal) {
  return requestJson(accountsPath, identity, {
    method: 'POST',
    json: alias ? { alias } : {},
    signal,
  });
}

export function startWxLogin(
  accountId: string,
  key: string,
  signal?: AbortSignal,
) {
  return requestJson(loginPath(accountId), operation(accountId), {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    signal,
  });
}

export function getWxLogin(
  accountId: string,
  operationId: string,
  signal?: AbortSignal,
) {
  return requestJson(
    operationPath(accountId, operationId),
    operation(accountId, operationId),
    { signal },
  );
}

export function getWxLoginQr(
  accountId: string,
  operationId: string,
  signal?: AbortSignal,
) {
  return requestBlob(
    `${operationPath(accountId, operationId)}/qr`,
    'image/png',
    { signal },
  );
}

export function cancelWxLogin(
  accountId: string,
  operationId: string,
  signal?: AbortSignal,
) {
  return requestJson(
    operationPath(accountId, operationId),
    operation(accountId, operationId),
    {
      method: 'DELETE',
      signal,
    },
  );
}

export function wxRequestMessage(error: unknown, fallback: string) {
  if (!(error instanceof HttpError)) return fallback;
  if (error.code === 'account_alias_conflict')
    return '账号别名已存在，请换一个别名或从列表选择已有账号。';
  if (error.code === 'wx_token_not_ready')
    return '微信服务正在启动，请稍后重试。';
  if (
    error.code === 'wx_token_not_configured' ||
    error.code === 'wx_token_rejected'
  ) {
    return '微信服务尚未配置或令牌未通过验证，请检查服务端配置。';
  }
  if (error.status === 403)
    return '请求被拒绝，请确认使用本机地址，且服务端已配置对应权限。';
  return fallback;
}
