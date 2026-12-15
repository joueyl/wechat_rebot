<script setup lang="ts">
import {
  ElAlert,
  ElButton,
  ElCard,
  ElTable,
  ElTableColumn,
} from 'element-plus';
import 'element-plus/es/components/table/style/css';
import { onMounted, onUnmounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import {
  ragEmbeddings,
  testRagEmbedding,
  type RagEmbeddingStatus,
} from '../../api/admin/bot';
import { useWorkspace } from '../wx-accounts/workspace-context';

const { account } = useWorkspace();
const request = new AbortController();
const items = ref<RagEmbeddingStatus[]>([]);
const busy = ref(false);
const error = ref('');
const names: Record<string, string> = {
  openai: 'OpenAI',
  backup: '独立备用服务',
  local: '内置本地模型',
};
const labels: Record<string, string> = {
  unknown: '未检测',
  unconfigured: '未配置',
  supported: '已验证支持',
  unsupported: '接口或模型不受支持',
  unauthorized: '密钥或权限异常',
  rate_limited: '请求受限',
  unavailable: '暂不可用',
  idle: '按需加载',
  working: '加载或运行中',
  ready: '已加载',
};
async function load(id?: 'openai' | 'backup') {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    if (id) await testRagEmbedding(account.value.id, id, request.signal);
    items.value = (await ragEmbeddings(account.value.id, request.signal)).items;
  } catch {
    if (!request.signal.aborted)
      error.value = '读取向量化状态失败，请稍后重试。';
  } finally {
    busy.value = false;
  }
}
onMounted(() => void load());
onUnmounted(() => request.abort());
</script>

<template>
  <ElCard shadow="never">
    <ElAlert
      v-if="error"
      :title="error"
      type="error"
      :closable="false"
      show-icon
    />
    <p>
      普通会话记忆默认只在本机向量化。会话选择「自动」时，依次使用已验证的聊天提供商、独立备用服务、本地模型；现有知识库配置不受影响。
    </p>
    <p>
      OpenAI 密钥在<RouterLink
        :to="{ name: 'account-providers', params: { accountId: account.id } }"
        >模型提供商</RouterLink
      >配置。
    </p>
    <p>
      独立备用服务在后端环境变量配置：<code>BOT_RAG_EMBED_BASE_URL</code>、<code
        >BOT_RAG_EMBED_API_KEY</code
      >
      和 <code>BOT_RAG_EMBED_MODEL</code>。修改后重启
      API。检测只发送固定样例，不使用聊天记录。
    </p>
    <ElButton :disabled="busy" @click="load()">刷新状态</ElButton>
    <ElTable :data="items">
      <ElTableColumn label="提供商">
        <template #default="{ row }">{{ names[row.id] }}</template>
      </ElTableColumn>
      <ElTableColumn prop="model" label="模型" />
      <ElTableColumn prop="dimensions" label="维度" />
      <ElTableColumn label="状态">
        <template #default="{ row }">{{
          labels[row.state] ?? row.state
        }}</template>
      </ElTableColumn>
      <ElTableColumn label="最近耗时">
        <template #default="{ row }">{{
          row.ms == null ? '—' : `${row.ms} ms`
        }}</template>
      </ElTableColumn>
      <ElTableColumn label="检测">
        <template #default="{ row }">
          <ElButton
            v-if="row.id !== 'local'"
            :disabled="busy || row.state === 'unconfigured'"
            @click="load(row.id)"
            >检测向量化</ElButton
          >
        </template>
      </ElTableColumn>
    </ElTable>
  </ElCard>
</template>
