<script setup lang="ts">
import { ElButton, ElCard, ElEmpty, ElTag } from 'element-plus';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import {
  getWorkspaceInbox,
  type WorkspaceInboxMessage,
} from '../../../api/admin/workspace';
import { HttpError } from '../../../api/request';
import { useWorkspace } from '../workspace-context';

const { account } = useWorkspace();
const messages = ref<WorkspaceInboxMessage[]>([]);
const initialized = ref(false);
const paused = ref(false);
const hidden = ref(document.hidden);
const loading = ref(false);
const problem = ref('');
const resynced = ref(false);
const lastSync = ref<number>();
let cursor: string | undefined;
let request: AbortController | undefined;
let timer: number | undefined;
let failures = 0;
let ended = false;

const time = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const clock = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const typeLabels: Record<number, string> = {
  1: '文本',
  3: '图片',
  34: '语音',
  42: '名片',
  43: '视频',
  47: '表情',
  48: '位置',
  49: '分享 / 文件',
  10000: '系统消息',
};
const state = computed(() => {
  if (paused.value || hidden.value)
    return { label: '已暂停', type: 'info' as const };
  if (problem.value) return { label: '连接异常', type: 'warning' as const };
  if (!initialized.value) return { label: '正在连接', type: 'info' as const };
  return { label: '实时更新', type: 'success' as const };
});
const messageKey = (item: WorkspaceInboxMessage) =>
  JSON.stringify([item.threadId, item.id]);
const formatTime = (value: string) =>
  Number.isFinite(Date.parse(value)) ? time.format(new Date(value)) : '—';

function stop() {
  window.clearTimeout(timer);
  timer = undefined;
  request?.abort();
  request = undefined;
  loading.value = false;
}

async function poll() {
  if (ended || paused.value || hidden.value || request) return;
  window.clearTimeout(timer);
  const current = new AbortController();
  request = current;
  loading.value = true;
  let next = 2000;
  try {
    const page = await getWorkspaceInbox(
      account.value.id,
      cursor,
      current.signal,
    );
    if (current.signal.aborted) return;
    const merged = new Map(
      (page.snapshot ? [] : messages.value).map((item) => [
        messageKey(item),
        item,
      ]),
    );
    for (const message of page.items) merged.set(messageKey(message), message);
    messages.value = [...merged.values()]
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, 30);
    cursor = page.cursor;
    if (page.reset) resynced.value = true;
    initialized.value = true;
    problem.value = '';
    lastSync.value = Date.now();
    failures = 0;
    if (page.hasMore) next = 150;
  } catch (error) {
    if (current.signal.aborted) return;
    failures++;
    next = Math.min(15000, 2000 * 2 ** failures);
    problem.value =
      error instanceof HttpError && error.status === 401
        ? '管理员会话已失效，请重新登录后台。'
        : error instanceof HttpError && error.status === 403
          ? '无法读取消息，请检查该账号的微信接入令牌是否有读取权限。'
          : '暂时无法读取消息，正在自动重试。';
  } finally {
    if (request === current) {
      request = undefined;
      loading.value = false;
      if (!ended && !paused.value && !hidden.value)
        timer = window.setTimeout(() => void poll(), next);
    }
  }
}
function togglePause() {
  paused.value = !paused.value;
  if (paused.value) stop();
  else void poll();
}
function visibility() {
  hidden.value = document.hidden;
  if (hidden.value) stop();
  else void poll();
}
onMounted(() => {
  document.addEventListener('visibilitychange', visibility);
  void poll();
});
onUnmounted(() => {
  ended = true;
  document.removeEventListener('visibilitychange', visibility);
  stop();
});
</script>

<template>
  <ElCard shadow="never" class="workspace-inbox">
    <header class="wx-workspace-card-head">
      <div class="inbox-title">
        <h2 id="inbox-title">实时收件</h2>
        <ElTag :type="state.type" size="small" effect="plain" role="status">{{
          state.label
        }}</ElTag>
      </div>
      <div class="inbox-actions">
        <ElButton
          size="small"
          :disabled="paused || hidden || loading"
          @click="poll"
          >刷新</ElButton
        >
        <ElButton size="small" @click="togglePause">{{
          paused ? '继续接收' : '暂停'
        }}</ElButton>
      </div>
    </header>
    <div class="inbox-meta">
      <span
        >当前账号全部私聊和群聊 · 最近 {{ messages.length }} 条收到的消息</span
      >
      <small v-if="lastSync">更新于 {{ clock.format(lastSync) }}</small>
    </div>
    <p v-if="problem" class="inbox-problem" role="status">{{ problem }}</p>
    <p v-else-if="resynced" class="inbox-meta" role="status">
      中断时间较长，已重新加载最近收到的消息。
    </p>
    <ol
      v-if="messages.length"
      class="inbox-list"
      aria-labelledby="inbox-title"
      tabindex="0"
    >
      <li
        v-for="item in messages"
        :key="messageKey(item)"
        class="inbox-message"
      >
        <div class="inbox-row">
          <ElTag
            :type="item.kind === 'group' ? 'success' : 'info'"
            size="small"
            effect="plain"
          >
            {{ item.kind === 'group' ? '群聊' : '私聊' }}
          </ElTag>
          <strong :title="item.threadId">{{ item.threadId }}</strong>
          <time :datetime="item.at">{{ formatTime(item.at) }}</time>
        </div>
        <small
          v-if="item.kind === 'group' && item.senderId"
          class="inbox-sender"
          >发送者：{{ item.senderId }}</small
        >
        <p class="inbox-content">
          <span v-if="item.recalled" class="inbox-sender">[消息已撤回]</span>
          <template v-else>
            <span v-if="item.type !== 1 || !item.text" class="inbox-sender"
              >[{{
                item.type === null
                  ? '消息'
                  : typeLabels[item.type] || '其他消息'
              }}]</span
            >
            {{ item.text }}<span v-if="item.truncated">…</span>
          </template>
        </p>
      </li>
    </ol>
    <ElEmpty
      v-else
      :image-size="56"
      :description="
        problem
          ? '消息暂不可用'
          : initialized
            ? '暂无收到的消息'
            : paused
              ? '接收已暂停'
              : '正在读取最近消息…'
      "
    />
  </ElCard>
</template>

<style scoped>
.workspace-inbox {
  min-width: 0;
  align-self: start;
}
.inbox-title,
.inbox-actions,
.inbox-meta,
.inbox-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.inbox-actions {
  flex-wrap: wrap;
}
.inbox-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.inbox-meta {
  justify-content: space-between;
  flex-wrap: wrap;
}
.inbox-meta,
.inbox-sender,
time {
  color: var(--muted);
  font-size: 12px;
}
.inbox-problem {
  color: var(--el-color-warning-dark-2);
  font-size: 13px;
}
.inbox-list {
  padding: 0;
  margin: 10px 0 0;
  list-style: none;
  max-height: min(39vh, 360px);
  overflow: auto;
}
.inbox-list:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
.inbox-message {
  padding: 10px 4px;
  border-top: 1px solid var(--line);
  min-width: 0;
}
.inbox-row strong {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}
.inbox-row time {
  margin-left: auto;
  white-space: nowrap;
}
.inbox-content {
  margin: 5px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 14px;
}
</style>
