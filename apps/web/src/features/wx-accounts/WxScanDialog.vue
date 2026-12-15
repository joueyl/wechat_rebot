<script setup lang="ts">
import {
  ElAlert,
  ElButton,
  ElDialog,
  ElForm,
  ElFormItem,
  ElInput,
  ElLoading,
  ElStep,
  ElSteps,
} from 'element-plus';
import 'element-plus/es/components/alert/style/css';
import 'element-plus/es/components/dialog/style/css';
import 'element-plus/es/components/loading/style/css';
import 'element-plus/es/components/steps/style/css';
import { computed, onUnmounted, ref } from 'vue';
import {
  cancelWxLogin,
  createWxAccount,
  getWxLogin,
  getWxLoginQr,
  startWxLogin,
  type WxAccount,
  type WxLoginOperation,
  wxRequestMessage,
} from '../../api/wx/accounts';
import { HttpError } from '../../api/request';
import LoginIcon from '../admin-login/LoginIcon.vue';
import WxAccountAvatar from './WxAccountAvatar.vue';

const props = defineProps<{
  account?: WxAccount;
  signedInAccount?: WxAccount;
}>();
const emit = defineEmits<{ closed: []; changed: [accountId?: string] }>();
const vLoading = ElLoading.directive;
const visible = ref(true);
const alias = ref('');
const accountId = ref(props.account?.id);
const operation = ref<WxLoginOperation>();
const busy = ref(false);
const closing = ref(false);
const uncertainCreate = ref(false);
const message = ref('');
const qrUrl = ref<string>();
const qrReady = ref(false);
const qrFailed = ref(false);
const polling = ref(false);
const pollFailed = ref(false);
const requests = new AbortController();
let qrVersion: string | undefined;
let startKey: string | undefined;
let timer: number | undefined;

const terminalStates = new Set([
  'succeeded',
  'failed',
  'cancelled',
  'expired',
  'needs_login',
  'needs_review',
]);
const state = computed(() => operation.value?.state);
const done = computed(() => !!state.value && terminalStates.has(state.value));
const step = computed(() =>
  state.value === 'succeeded' ? 3 : state.value === 'awaiting_approval' ? 1 : 0,
);
const preparingQr = computed(
  () =>
    (busy.value && !operation.value) ||
    state.value === 'queued' ||
    state.value === 'running' ||
    state.value === 'awaiting_scan',
);
const awaitingApproval = computed(() => state.value === 'awaiting_approval');
const qrPending = computed(
  () =>
    preparingQr.value &&
    !closing.value &&
    !qrReady.value &&
    !qrFailed.value &&
    !pollFailed.value,
);
const qrLoadingText = computed(() =>
  state.value === 'awaiting_scan' ? '正在加载二维码…' : '正在准备二维码…',
);
const qrPlaceholder = computed(() => {
  if (closing.value) return '正在取消';
  if (state.value === 'succeeded') return '微信登录成功';
  if (state.value === 'expired') return '二维码已过期';
  if (done.value) return '二维码已失效';
  if (operation.value) return '等待二维码更新';
  return '开始扫码后显示二维码';
});
const statusTitle = computed(() => {
  if (closing.value) return '正在取消扫码';
  if (busy.value && !operation.value) {
    return accountId.value ? '正在发起微信登录' : '正在创建微信账号';
  }
  switch (state.value) {
    case 'queued':
      return '等待微信服务处理';
    case 'running':
      return '正在准备二维码';
    case 'awaiting_scan':
      return qrReady.value
        ? '等待扫码'
        : qrFailed.value || pollFailed.value
          ? '二维码暂不可用'
          : '正在加载二维码';
    case 'awaiting_approval':
      return '等待手机确认';
    case 'succeeded':
      return '微信登录成功';
    case 'expired':
      return '二维码已过期';
    case 'cancelled':
      return '扫码已取消';
    case 'failed':
    case 'needs_login':
      return '微信登录未完成';
    case 'needs_review':
      return '暂无法确认登录结果';
    default:
      return operation.value ? '等待微信返回状态' : '等待开始扫码';
  }
});
const stateText = computed(() => {
  if (closing.value) return '正在向微信服务发送取消请求，请稍候。';
  if (busy.value && !operation.value)
    return '微信服务接收登录操作后，将自动获取二维码。';
  switch (state.value) {
    case 'queued':
      return '登录请求已受理，正在排队。';
    case 'running':
      return '微信服务正在生成登录二维码。';
    case 'awaiting_scan':
      if (qrReady.value) return '打开微信「扫一扫」，扫描二维码。';
      return qrFailed.value || pollFailed.value
        ? '系统会自动重试，无需再次发起登录。'
        : '二维码加载完成后即可扫码。';
    case 'awaiting_approval':
      return '已扫码，请在手机微信上确认登录。';
    case 'succeeded':
      return '微信登录成功，请返回账号列表查看状态。';
    case 'expired':
      return '二维码已过期，可以重新获取。';
    case 'failed':
    case 'needs_login':
      return '本次微信登录未完成，请重试。';
    case 'needs_review':
      return '请先返回账号列表刷新，检查微信是否已登录。';
    case 'cancelled':
      return '本次微信登录已取消。';
    default:
      return operation.value
        ? '正在等待微信服务返回下一步状态。'
        : '发起登录后，二维码将显示在上方。';
  }
});

function clearQr() {
  if (qrUrl.value) URL.revokeObjectURL(qrUrl.value);
  qrUrl.value = undefined;
  qrVersion = undefined;
  qrReady.value = false;
  qrFailed.value = false;
}

function onQrLoad(event: Event) {
  const image = event.currentTarget;
  if (image instanceof HTMLImageElement && image.src === qrUrl.value) {
    qrReady.value = true;
  }
}

function onQrError(event: Event) {
  const image = event.currentTarget;
  if (image instanceof HTMLImageElement && image.src === qrUrl.value) {
    clearQr();
    qrFailed.value = true;
    message.value = '二维码无法显示，正在等待重新获取。';
  }
}

function schedule() {
  window.clearTimeout(timer);
  if (!closing.value && !done.value && !requests.signal.aborted) {
    timer = window.setTimeout(() => void poll(), 2000);
  }
}

async function applyOperation(next: WxLoginOperation) {
  if (closing.value || requests.signal.aborted) return;
  const wasAwaitingApproval = awaitingApproval.value;
  operation.value = next;
  if (next.state === 'succeeded') emit('changed', next.accountId);
  if (next.state === 'awaiting_approval') return;
  if (next.state !== 'awaiting_scan') {
    clearQr();
    return;
  }
  const version = `${next.id}:${next.updatedAt}`;
  if (!wasAwaitingApproval && qrVersion === version) return;
  clearQr();
  try {
    const image = await getWxLoginQr(next.accountId, next.id, requests.signal);
    if (closing.value || requests.signal.aborted) return;
    qrUrl.value = URL.createObjectURL(image);
    qrVersion = version;
  } catch (error) {
    if (!closing.value && !requests.signal.aborted) {
      qrFailed.value = true;
      message.value = wxRequestMessage(
        error,
        '二维码暂时不可用，正在等待更新。',
      );
    }
  }
}

async function poll() {
  const active = operation.value;
  if (
    !active ||
    polling.value ||
    done.value ||
    closing.value ||
    requests.signal.aborted
  )
    return;
  polling.value = true;
  try {
    const next = await getWxLogin(active.accountId, active.id, requests.signal);
    if (closing.value || requests.signal.aborted) return;
    pollFailed.value = false;
    message.value = '';
    await applyOperation(next);
  } catch (error) {
    if (!closing.value && !requests.signal.aborted) {
      if (error instanceof HttpError && error.status === 404) {
        clearQr();
        operation.value = { ...active, state: 'expired' };
        message.value = '本次扫码已经失效，请重新获取二维码。';
        return;
      }
      if (!awaitingApproval.value) clearQr();
      pollFailed.value = true;
      message.value = wxRequestMessage(
        error,
        '暂时无法查询扫码状态，正在重试。',
      );
    }
  } finally {
    polling.value = false;
    schedule();
  }
}

async function begin() {
  if (
    busy.value ||
    closing.value ||
    uncertainCreate.value ||
    (operation.value && !done.value)
  )
    return;
  message.value = '';
  const label = alias.value.trim();
  if (!accountId.value && label && !/^[A-Za-z0-9_-]{1,64}$/.test(label)) {
    message.value = '别名只允许 1–64 个英文字母、数字、下划线或短横线。';
    return;
  }
  busy.value = true;
  pollFailed.value = false;
  if (done.value) {
    operation.value = undefined;
    startKey = undefined;
  }
  try {
    if (!accountId.value) {
      const created = await createWxAccount(label, requests.signal);
      if (requests.signal.aborted) return;
      accountId.value = created.id;
      emit('changed', created.id);
    }
    startKey ??= crypto.randomUUID();
    const next = await startWxLogin(accountId.value, startKey, requests.signal);
    await applyOperation(next);
    schedule();
  } catch (error) {
    if (requests.signal.aborted) return;
    uncertainCreate.value =
      !accountId.value &&
      (!(error instanceof HttpError) || error.status >= 500);
    if (uncertainCreate.value) emit('changed');
    message.value = uncertainCreate.value
      ? wxRequestMessage(
          error,
          '无法确认账号是否已创建，请返回列表刷新后再试。',
        )
      : wxRequestMessage(
          error,
          accountId.value ? '无法发起扫码，请重试。' : '无法创建账号，请重试。',
        );
  } finally {
    busy.value = false;
  }
}

async function closeDialog(finish: () => void) {
  if (busy.value || closing.value) return;
  const active = operation.value;
  if (!active || done.value) {
    finish();
    return;
  }
  closing.value = true;
  window.clearTimeout(timer);
  try {
    const result = await cancelWxLogin(
      active.accountId,
      active.id,
      requests.signal,
    );
    operation.value = result;
    if (result.state === 'succeeded') emit('changed', result.accountId);
    finish();
  } catch (error) {
    if (requests.signal.aborted) return;
    if (error instanceof HttpError && error.status === 404) {
      finish();
      return;
    }
    message.value = wxRequestMessage(error, '未能取消扫码，请重试。');
    closing.value = false;
    schedule();
  }
}

onUnmounted(() => {
  requests.abort();
  window.clearTimeout(timer);
  clearQr();
});
</script>

<template>
  <ElDialog
    v-model="visible"
    class="wx-scan-dialog"
    :title="account ? '重新登录微信账号' : '添加微信账号'"
    width="min(512px, calc(100vw - 32px))"
    align-center
    :close-on-click-modal="false"
    :show-close="!busy && !closing"
    :before-close="closeDialog"
    @closed="emit('closed')"
  >
    <p class="wx-scan-description">
      {{
        account
          ? `为「${account.alias || account.id}」恢复微信登录。`
          : '将新的微信账号连接到管理台。'
      }}
    </p>
    <ElSteps :active="step" align-center finish-status="success">
      <ElStep title="扫码" />
      <ElStep title="手机确认" />
      <ElStep title="完成" />
    </ElSteps>
    <div
      v-loading="qrPending"
      class="wx-code-box"
      :class="{
        'is-qr-ready': qrReady,
        'is-awaiting-approval': awaitingApproval,
      }"
      :element-loading-text="qrLoadingText"
      :aria-busy="qrPending"
    >
      <img
        v-if="qrUrl"
        :key="qrUrl"
        :src="qrUrl"
        :class="{ 'is-qr-hidden': !qrReady }"
        :aria-hidden="awaitingApproval"
        alt="微信扫码登录二维码"
        width="156"
        height="156"
        @load="onQrLoad"
        @error="onQrError"
      />
      <div v-if="awaitingApproval" class="wx-qr-overlay">
        <span class="wx-qr-check"><LoginIcon name="check" :size="27" /></span>
        <strong>已扫码</strong>
        <small>请在手机上确认</small>
      </div>
      <span v-else-if="!qrPending && !qrReady" class="wx-qr-placeholder">
        {{ qrPlaceholder }}
      </span>
    </div>
    <ElForm
      v-if="!accountId && !uncertainCreate && !busy"
      label-position="top"
      @submit.prevent="begin"
    >
      <ElFormItem label="账号别名（可选）" for="wx-account-alias">
        <ElInput
          id="wx-account-alias"
          v-model="alias"
          maxlength="64"
          placeholder="例如 support-wechat"
        />
      </ElFormItem>
    </ElForm>
    <div
      v-if="state === 'succeeded' && signedInAccount"
      class="wx-signed-in-profile"
    >
      <WxAccountAvatar
        :account-id="signedInAccount.id"
        :name="signedInAccount.nickname || signedInAccount.alias || '微信账号'"
        :enabled="!!signedInAccount.wechatId"
      />
      <div>
        <strong>{{
          signedInAccount.nickname || signedInAccount.alias || '微信账号'
        }}</strong>
        <p>{{ signedInAccount.wechatId || '微信号暂不可用' }}</p>
      </div>
    </div>
    <div class="wx-scan-status">
      <ElAlert
        :title="statusTitle"
        :description="stateText"
        :type="state === 'succeeded' ? 'success' : done ? 'warning' : 'info'"
        :closable="false"
        show-icon
      />
      <p
        v-if="!done"
        class="wx-scan-poll"
        :class="{ 'is-poll-hidden': !operation || closing }"
      >
        {{
          pollFailed
            ? '状态查询失败，正在自动重试'
            : polling
              ? '正在查询最新状态…'
              : '每 2 秒自动检查状态'
        }}
      </p>
    </div>
    <ElAlert
      v-if="message"
      :title="message"
      type="warning"
      :closable="false"
      show-icon
    />
    <template #footer>
      <ElButton
        v-if="state !== 'succeeded'"
        :disabled="busy || closing"
        @click="closeDialog(() => (visible = false))"
      >
        {{ operation && !done ? '取消扫码' : '关闭' }}
      </ElButton>
      <ElButton
        v-if="state === 'succeeded'"
        class="wx-primary"
        type="primary"
        @click="visible = false"
        >完成</ElButton
      >
      <ElButton
        v-else-if="(!operation || done) && !uncertainCreate"
        class="wx-primary"
        type="primary"
        :loading="busy"
        @click="begin"
      >
        {{ done ? '重新获取二维码' : accountId ? '开始扫码' : '创建并扫码' }}
      </ElButton>
    </template>
  </ElDialog>
</template>
