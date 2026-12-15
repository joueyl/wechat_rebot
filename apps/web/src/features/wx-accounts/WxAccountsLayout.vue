<script setup lang="ts">
import { ElAlert, ElButton, ElDialog, ElTag } from 'element-plus';
import 'element-plus/es/components/dialog/style/css';
import 'element-plus/es/components/tag/style/css';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterView, useRoute, useRouter } from 'vue-router';
import {
  getWxLogout,
  listWxAccounts,
  startWxLogout,
  type WxAccount,
  wxRequestMessage,
} from '../../api/wx/accounts';
import { wxAccountStatus as status } from './account-status';
import { provideAccounts } from './accounts-context';
import WxScanDialog from './WxScanDialog.vue';

const router = useRouter();
const route = useRoute();
const accounts = ref<WxAccount[]>([]);
const loading = ref(true);
const errorMessage = ref('');
const page = ref(1);
// Match the account grid breakpoints so each page has two rows.
const gridBreakpoints = [580, 820, 1100].map((width) =>
  window.matchMedia(`(max-width: ${width}px)`),
);
function getPageSize() {
  const matched = gridBreakpoints.findIndex((query) => query.matches);
  return matched === -1 ? 10 : (matched + 2) * 2;
}
const pageSize = ref(getPageSize());
function syncPageSize() {
  const nextSize = getPageSize();
  if (nextSize === pageSize.value) return;
  const firstVisible = (page.value - 1) * pageSize.value;
  pageSize.value = nextSize;
  page.value = Math.floor(firstVisible / nextSize) + 1;
}
const highlighted = ref<string>();
const selected = ref<WxAccount>();
const detailsOpen = ref(false);
const scan = ref<{ account?: WxAccount; accountId?: string }>();
const confirmLogout = ref(false);
const logoutBusy = ref(false);
const logoutMessage = ref('');
const logoutSuccess = ref(false);
const logoutOperations = new Map<
  string,
  { key: string; operationId?: string }
>();
const logoutRequests = new AbortController();
watch(
  () => route.params.accountId,
  () => {
    selected.value = undefined;
    detailsOpen.value = false;
    scan.value = undefined;
  },
);
let request: AbortController | undefined;

const pageCount = computed(() =>
  Math.max(1, Math.ceil(accounts.value.length / pageSize.value)),
);
const visibleAccounts = computed(() =>
  accounts.value.slice(
    (page.value - 1) * pageSize.value,
    page.value * pageSize.value,
  ),
);
const palette = ['mint', 'blue', 'purple', 'amber', 'cyan', 'slate'] as const;
function colorFor(id: string) {
  let seed = 0;
  for (const char of id) seed = (seed * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return palette[seed % palette.length];
}

async function refresh(accountId?: string) {
  request?.abort();
  const current = new AbortController();
  request = current;
  loading.value = true;
  errorMessage.value = '';
  if (accountId) {
    highlighted.value = accountId;
    page.value = 1;
  }
  try {
    const items = await listWxAccounts(current.signal);
    if (current.signal.aborted) return;
    const highlight = highlighted.value;
    const existing = items.find((account) => account.id === highlight);
    accounts.value = existing
      ? [existing, ...items.filter((account) => account.id !== highlight)]
      : items;
    page.value = Math.min(page.value, pageCount.value);
    if (selected.value) {
      const id = selected.value.id;
      selected.value = accounts.value.find((account) => account.id === id);
      if (!selected.value) detailsOpen.value = false;
    }
  } catch (error) {
    if (!current.signal.aborted) {
      errorMessage.value = wxRequestMessage(
        error,
        '无法读取微信账号，请确认微信服务已启动，再重试。',
      );
    }
  } finally {
    if (!current.signal.aborted) loading.value = false;
  }
}

function openDetails(account: WxAccount) {
  selected.value = account;
  confirmLogout.value = false;
  logoutMessage.value = '';
  logoutSuccess.value = false;
  detailsOpen.value = true;
}

async function logoutAccount() {
  const account = selected.value;
  if (!account || logoutBusy.value) return;
  const { id } = account;
  const signal = logoutRequests.signal;
  logoutBusy.value = true;
  logoutMessage.value = '';
  logoutSuccess.value = false;
  try {
    const pending = logoutOperations.get(id) ?? { key: crypto.randomUUID() };
    logoutOperations.set(id, pending);
    let operation = pending.operationId
      ? await getWxLogout(id, pending.operationId, signal)
      : await startWxLogout(id, pending.key, signal);
    pending.operationId = operation.id;
    const deadline = Date.now() + 20_000;
    while (operation.state === 'queued' || operation.state === 'running') {
      if (Date.now() >= deadline) {
        logoutMessage.value = '微信仍在处理退出请求，可继续查看退出结果。';
        return;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
      if (signal.aborted) return;
      operation = await getWxLogout(id, operation.id, signal);
    }
    logoutOperations.delete(id);
    confirmLogout.value = false;
    if (operation.state === 'succeeded') {
      logoutSuccess.value = true;
      logoutMessage.value = '已退出微信，账号仍保留在列表中。';
    } else {
      logoutMessage.value = '微信未确认退出，请刷新账号状态后再试。';
    }
    await refresh();
  } catch (error) {
    if (!signal.aborted) {
      logoutMessage.value = wxRequestMessage(
        error,
        '暂无法确认退出结果，请重试查询。',
      );
    }
  } finally {
    logoutBusy.value = false;
  }
}

function openScan(account?: WxAccount) {
  detailsOpen.value = false;
  scan.value = { account, accountId: account?.id };
}

function scanChanged(accountId?: string) {
  if (scan.value && accountId) scan.value.accountId = accountId;
  void refresh(accountId);
}

async function workspaceRemoved(removed: string) {
  accounts.value = accounts.value.filter((account) => account.id !== removed);
  await router.replace({ name: 'accounts' });
  void refresh();
}

onMounted(() => {
  for (const query of gridBreakpoints)
    query.addEventListener('change', syncPageSize);
  void refresh();
});
onUnmounted(() => {
  for (const query of gridBreakpoints)
    query.removeEventListener('change', syncPageSize);
  request?.abort();
  logoutRequests.abort();
});

provideAccounts({
  accounts,
  loading,
  errorMessage,
  page,
  pageSize,
  pageCount,
  visibleAccounts,
  highlighted,
  colorFor,
  refresh,
  openDetails,
  openScan,
  workspaceRemoved,
});
</script>

<template>
  <RouterView v-slot="{ Component, route }">
    <component
      :is="Component"
      :key="String(route.params.accountId ?? 'list')"
    />
  </RouterView>
  <ElDialog
    v-model="detailsOpen"
    title="账号详情"
    class="wx-account-details"
    width="min(480px, calc(100vw - 32px))"
    align-center
    :show-close="!logoutBusy"
    :close-on-click-modal="!logoutBusy"
    :close-on-press-escape="!logoutBusy"
  >
    <dl v-if="selected" class="wx-details-list">
      <dt>微信昵称</dt>
      <dd>{{ selected.nickname || '暂不可用' }}</dd>
      <dt>微信号</dt>
      <dd>{{ selected.wechatId || '暂不可用' }}</dd>
      <dt>账号别名</dt>
      <dd>{{ selected.alias || '未设置' }}</dd>
      <dt>账号 ID</dt>
      <dd>{{ selected.id }}</dd>
      <dt>连接状态</dt>
      <dd>
        <ElTag :type="status(selected).type">{{ status(selected).text }}</ElTag>
      </dd>
      <dt>微信认证</dt>
      <dd>{{ selected.authenticated ? '已认证' : '未认证' }}</dd>
    </dl>
    <ElAlert
      v-if="logoutMessage"
      :title="logoutMessage"
      :type="logoutSuccess ? 'success' : 'warning'"
      :closable="false"
      show-icon
    />
    <p v-else-if="confirmLogout" class="wx-logout-confirm">
      确认退出此微信账号？账号不会被移除，之后仍可重新扫码。
    </p>
    <template #footer>
      <ElButton
        :disabled="logoutBusy"
        @click="confirmLogout ? (confirmLogout = false) : (detailsOpen = false)"
      >
        {{ confirmLogout ? '返回' : '关闭' }}
      </ElButton>
      <ElButton
        v-if="
          selected &&
          status(selected).text !== '在线' &&
          !confirmLogout &&
          !logoutBusy
        "
        class="wx-primary"
        type="primary"
        @click="openScan(selected)"
      >
        {{ selected.authenticated ? '重新扫码' : '扫码登录' }}
      </ElButton>
      <ElButton
        v-if="selected?.authenticated"
        type="danger"
        plain
        :loading="logoutBusy"
        @click="
          confirmLogout || logoutOperations.has(selected.id)
            ? logoutAccount()
            : (confirmLogout = true)
        "
      >
        {{
          logoutOperations.has(selected.id)
            ? '查看退出结果'
            : confirmLogout
              ? '确认退出微信'
              : '退出微信登录'
        }}
      </ElButton>
    </template>
  </ElDialog>
  <WxScanDialog
    v-if="scan"
    :account="scan.account"
    :signed-in-account="
      accounts.find(
        (account) => account.id === scan?.accountId && account.authenticated,
      )
    "
    @changed="scanChanged"
    @closed="scan = undefined"
  />
</template>

<style src="./wx-accounts.css"></style>
