<script setup lang="ts">
import {
  ElAlert,
  ElButton,
  ElCard,
  ElInput,
  ElMessageBox,
  ElOption,
  ElSelect,
  ElTable,
  ElTableColumn,
} from 'element-plus';
import 'element-plus/es/components/message-box/style/css';
import 'element-plus/es/components/select/style/css';
import 'element-plus/es/components/table/style/css';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  ragConversations,
  ragScopes,
  searchRag,
  updateRagScope,
  type RagAction,
  type RagConversation,
  type RagHit,
  type RagScopeStatus,
  type RagStrategy,
} from '../../api/admin/bot';
import { useWorkspace } from '../wx-accounts/workspace-context';

const { account } = useWorkspace();
const route = useRoute();
const requests = new AbortController();
const items = ref<RagScopeStatus[]>([]);
const choices = ref<RagConversation[]>([]);
const selectedName = ref<RagConversation | null>(null);
const loadingChoices = ref(false);
let choiceRequest: AbortController | undefined;
const thread = ref(
  typeof route.query.thread === 'string'
    ? route.query.thread.slice(0, 200)
    : '',
);
const query = ref('');
const hits = ref<RagHit[]>();
const error = ref('');
const busy = ref(false);
const selected = computed(() =>
  items.value.find((item) => item.thread === thread.value.trim()),
);
const strategy = ref<RagStrategy>('local');
function conversationName(conversation: RagConversation) {
  return (
    conversation.name ||
    (conversation.kind === 'group' ? '未命名群聊' : '未知联系人')
  );
}
const options = computed(() => {
  const byThread = new Map(choices.value.map((item) => [item.thread, item]));
  for (const item of items.value)
    if (item.name || !byThread.has(item.thread))
      byThread.set(item.thread, item);
  if (
    selectedName.value?.thread === thread.value &&
    !byThread.get(thread.value)?.name
  )
    byThread.set(thread.value, selectedName.value);
  if (thread.value && !byThread.has(thread.value))
    byThread.set(thread.value, {
      thread: thread.value,
      name: null,
      kind: thread.value.endsWith('@chatroom') ? 'group' : 'direct',
    });
  return [...byThread.values()];
});
async function loadChoices(q = '') {
  choiceRequest?.abort();
  const request = new AbortController();
  choiceRequest = request;
  loadingChoices.value = true;
  try {
    const result = await ragConversations(
      account.value.id,
      q.slice(0, 256),
      request.signal,
    );
    if (!request.signal.aborted) choices.value = result.items;
  } catch {
    if (!request.signal.aborted) choices.value = [];
  } finally {
    if (choiceRequest === request) loadingChoices.value = false;
  }
}
watch(
  () => thread.value,
  () => {
    selectedName.value =
      options.value.find((option) => option.thread === thread.value) ?? null;
    strategy.value = selected.value?.strategy ?? 'local';
  },
);

async function run(task: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await task();
  } catch {
    if (!requests.signal.aborted)
      error.value = '操作失败，请确认微信账号和所选会话后重试。';
  } finally {
    busy.value = false;
  }
}
function refresh() {
  return run(async () => {
    const result = await ragScopes(
      account.value.id,
      requests.signal,
      thread.value,
    );
    items.value = result.items;
    selectedName.value = result.selected;
  });
}
async function update(action: RagAction) {
  const target = thread.value.trim();
  if (!target) return;
  if (
    action === 'enable' &&
    strategy.value !== 'local' &&
    selected.value?.strategy !== strategy.value
  ) {
    try {
      await ElMessageBox.confirm(
        '允许把此会话的聊天片段和检索问题发送给远程向量化服务吗？',
        '启用远程向量化',
        { type: 'warning' },
      );
    } catch {
      return;
    }
  }
  if (action === 'clear') {
    try {
      await ElMessageBox.confirm(
        '这会停止索引并删除此会话的索引，不会删除微信聊天记录。',
        '清空会话索引',
        { type: 'warning' },
      );
    } catch {
      return;
    }
  }
  await run(async () => {
    items.value = (
      await updateRagScope(
        account.value.id,
        target,
        action,
        requests.signal,
        action === 'enable' ? strategy.value : undefined,
      )
    ).items;
    hits.value = undefined;
  });
}
function search() {
  const target = thread.value.trim();
  const text = query.value.trim();
  if (!target || !text) return;
  return run(async () => {
    hits.value = undefined;
    const result = await searchRag(
      account.value.id,
      target,
      text,
      requests.signal,
    );
    if (target === thread.value.trim()) hits.value = result.items;
  });
}
onMounted(async () => {
  await refresh();
  strategy.value = selected.value?.strategy ?? 'local';
});
onUnmounted(() => {
  requests.abort();
  choiceRequest?.abort();
});
</script>

<template>
  <section aria-label="会话记忆索引">
    <ElAlert
      v-if="error"
      :title="error"
      type="error"
      :closable="false"
      show-icon
    />
    <ElCard shadow="never">
      <p>
        会话默认不建索引。启用后，后台索引当前会话已保存的近期文本；相关片段可能随回复请求发送给当前聊天模型。
      </p>
      <form @submit.prevent="update('enable')">
        <label for="rag-thread">会话</label>
        <ElSelect
          id="rag-thread"
          v-model="thread"
          :disabled="busy"
          :loading="loadingChoices"
          placeholder="按名称或备注搜索联系人、群聊"
          filterable
          remote
          :remote-method="loadChoices"
          @visible-change="
            (open) => {
              if (open) void loadChoices();
            }
          "
          @change="hits = undefined"
        >
          <ElOption
            v-for="item in options"
            :key="item.thread"
            :value="item.thread"
            :label="conversationName(item)"
            :title="item.thread"
            >{{ conversationName(item) }} ·
            {{ item.kind === 'group' ? '群聊' : '私聊' }}</ElOption
          >
        </ElSelect>
        <ElSelect v-model="strategy" aria-label="向量化策略" :disabled="busy">
          <ElOption value="local" label="仅本地向量化" />
          <ElOption value="auto" label="自动（可能使用远程服务）" />
          <ElOption value="backup" label="指定备用向量化服务" />
        </ElSelect>
        <ElButton
          native-type="submit"
          type="primary"
          :disabled="busy || !thread.trim()"
          >保存并启用</ElButton
        >
        <ElButton
          :disabled="busy || !selected?.enabled"
          @click="update('pause')"
          >暂停</ElButton
        >
        <ElButton :disabled="busy || !selected" @click="update('rebuild')"
          >重新扫描</ElButton
        >
        <ElButton :disabled="busy || !selected" @click="update('clear')"
          >清空</ElButton
        >
        <ElButton :disabled="busy" @click="refresh">刷新进度</ElButton>
      </form>
      <ElTable :data="items" empty-text="尚无会话索引">
        <ElTableColumn label="会话">
          <template #default="{ row }"
            ><ElButton
              link
              :disabled="busy"
              :title="row.thread"
              @click="
                thread = row.thread;
                hits = undefined;
              "
              >{{ conversationName(row as RagScopeStatus) }}</ElButton
            ></template
          >
        </ElTableColumn>
        <ElTableColumn label="类型" width="85">
          <template #default="{ row }">{{
            row.kind === 'group' ? '群聊' : '私聊'
          }}</template>
        </ElTableColumn>
        <ElTableColumn label="状态">
          <template #default="{ row }">{{
            !row.enabled
              ? '已暂停'
              : row.failed
                ? '等待重试'
                : row.complete
                  ? '定期同步'
                  : '历史扫描中'
          }}</template>
        </ElTableColumn>
        <ElTableColumn prop="messages" label="索引条数" />
        <ElTableColumn prop="vectors" label="可用向量" />
        <ElTableColumn label="向量化">
          <template #default="{ row }">{{
            row.strategy === 'auto'
              ? '自动'
              : row.strategy === 'backup'
                ? '指定备用'
                : '仅本地'
          }}</template>
        </ElTableColumn>
      </ElTable>
    </ElCard>
    <ElCard shadow="never">
      <form @submit.prevent="search">
        <label for="rag-query">检索测试</label>
        <ElInput
          id="rag-query"
          v-model="query"
          maxlength="512"
          :disabled="busy"
          placeholder="输入要查找的问题"
        />
        <ElButton
          native-type="submit"
          :disabled="busy || !selected?.enabled || !query.trim()"
          >检索当前会话</ElButton
        >
      </form>
      <ElTable v-if="hits" :data="hits" empty-text="未命中聊天片段">
        <ElTableColumn prop="body" label="聊天片段" />
        <ElTableColumn prop="message" label="来源消息 ID" />
      </ElTable>
    </ElCard>
  </section>
</template>
