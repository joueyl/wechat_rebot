import type { WxAccount } from '../../api/wx/accounts';

export function wxAccountStatus(account: WxAccount) {
  if (account.connection === 'expired')
    return { text: '登录过期', type: 'warning' } as const;
  if (!account.authenticated)
    return { text: '未登录', type: 'warning' } as const;
  if (account.connection === 'connected' || account.connection === 'online') {
    return { text: '在线', type: 'success' } as const;
  }
  return {
    text: account.connection ? '离线' : '状态未知',
    type: 'info',
  } as const;
}

export function wxAccountName(account: WxAccount) {
  return account.nickname || account.alias || '微信账号';
}
