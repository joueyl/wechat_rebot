import { inject, provide, type InjectionKey, type Ref } from 'vue';
import type { WxAccount } from '../../api/wx/accounts';

interface AccountsContext {
  accounts: Ref<WxAccount[]>;
  loading: Ref<boolean>;
  errorMessage: Ref<string>;
  page: Ref<number>;
  pageSize: Ref<number>;
  pageCount: Readonly<Ref<number>>;
  visibleAccounts: Readonly<Ref<WxAccount[]>>;
  highlighted: Ref<string | undefined>;
  colorFor: (id: string) => string;
  refresh: (id?: string) => Promise<void>;
  openDetails: (account: WxAccount) => void;
  openScan: (account?: WxAccount) => void;
  workspaceRemoved: (id: string) => Promise<void>;
}

const accountsKey: InjectionKey<AccountsContext> = Symbol('wx-accounts');

export function provideAccounts(context: AccountsContext) {
  provide(accountsKey, context);
}

export function useAccounts() {
  const context = inject(accountsKey);
  if (!context) throw new Error('Missing account layout.');
  return context;
}
