<script setup lang="ts">
import {
  ElAlert,
  ElButton,
  ElCard,
  ElInput,
  ElMessageBox,
  ElTag,
} from 'element-plus';
import 'element-plus/es/components/message-box/style/css';
import { onMounted, onUnmounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import {
  providerLabel,
  readProviders,
  setProviderKey,
  type ProviderStatus,
  type ReplyProvider,
} from '../../api/admin/bot-providers';
import { HttpError } from '../../api/request';
import { useWorkspace } from '../wx-accounts/workspace-context';

const { account } = useWorkspace();
const request = new AbortController();
const items = ref<ProviderStatus[]>([]);
const editing = ref<ReplyProvider>();
const key = ref('');
const busy = ref(false);
const error = ref('');
const notice = ref('');
const sourceLabels = {
  web: '已保存后台密钥',
  environment: '使用服务端环境变量',
  unconfigured: '未配置',
  unavailable: '本地密钥不可读取',
};

function close() {
  editing.value = undefined;
  key.value = '';
}
function start(id: ReplyProvider) {
  close();
  editing.value = id;
  notice.value = '';
}
async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    await action();
  } catch (reason) {
    if (!request.signal.aborted)
      error.value =
        reason instanceof HttpError && reason.status === 400
          ? '密钥格式无效，请检查是否含空白或多余字符。'
          : '操作未完成，请检查管理员登录状态和服务端密钥文件权限后重试。';
  } finally {
    busy.value = false;
  }
}
function load() {
  return run(async () => {
    items.value = await readProviders(request.signal);
  });
}
function save() {
  const id = editing.value;
  const value = key.value.trim();
  if (!id || !value) return;
  return run(async () => {
    items.value = await setProviderKey(id, value, request.signal);
    close();
    notice.value = '密钥已保存。请在账号的回复调试中验证模型是否可用。';
  });
}
async function clear(id: ReplyProvider) {
  try {
    await ElMessageBox.confirm(
      '此操作会影响所有使用该提供商的账号；如果服务器已设置环境变量，将改用环境变量的密钥。',
      '清除后台密钥',
      { type: 'warning', confirmButtonText: '清除', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  await run(async () => {
    items.value = await setProviderKey(id, null, request.signal);
    close();
    notice.value = '后台密钥已清除。';
  });
}
onMounted(load);
onUnmounted(() => {
  close();
  request.abort();
});
</script>

<template>
  <section class="providers-page" aria-label="模型提供商设置">
    <ElAlert
      v-if="error"
      :title="error"
      type="error"
      show-icon
      :closable="false"
    />
    <ElAlert
      v-if="notice"
      :title="notice"
      type="success"
      show-icon
      :closable="false"
    />
    <div class="provider-actions">
      <RouterLink
        :to="{
          name: 'account-bot',
          params: { accountId: account.id, section: 'models' },
        }"
      >
        配置当前账号的场景提供商
      </RouterLink>
      <ElButton :loading="busy" @click="load">刷新状态</ElButton>
    </div>
    <div class="provider-grid">
      <ElCard v-for="item in items" :key="item.id" shadow="never">
        <header class="provider-actions">
          <h2>{{ providerLabel[item.id] }}</h2>
          <ElTag :type="item.configured ? 'success' : 'info'" effect="plain">{{
            sourceLabels[item.source]
          }}</ElTag>
        </header>
        <p>默认对话模型：{{ item.defaultModel }}</p>
        <p>
          {{
            item.embedding
              ? '支持普通对话、知识问答生成及知识库向量化。'
              : '支持普通对话及知识问答生成，不参与向量化。'
          }}
        </p>
        <form
          v-if="editing === item.id"
          class="provider-editor"
          @submit.prevent="save"
        >
          <ElInput
            v-model="key"
            type="password"
            aria-label="API Key"
            placeholder="输入新的 API Key"
            autocomplete="off"
            maxlength="1024"
            :disabled="busy"
          />
          <div class="provider-actions">
            <ElButton
              native-type="submit"
              class="wx-primary"
              type="primary"
              :disabled="!key.trim()"
              :loading="busy"
              >保存密钥</ElButton
            >
            <ElButton :disabled="busy" @click="close">取消</ElButton>
          </div>
        </form>
        <div v-else class="provider-actions">
          <ElButton :disabled="busy" @click="start(item.id)">{{
            item.configured ? '更换密钥' : '配置密钥'
          }}</ElButton>
          <ElButton
            v-if="item.source === 'web' || item.source === 'unavailable'"
            :disabled="busy"
            text
            type="danger"
            @click="clear(item.id)"
            >清除后台密钥</ElButton
          >
        </div>
      </ElCard>
    </div>
    <p class="provider-note">
      密钥保存在服务端，不会在后台回显。「已配置」只表示已保存，实际可用性请通过生成预览验证。
    </p>
  </section>
</template>

<style scoped>
.providers-page,
.provider-editor {
  display: grid;
  gap: 14px;
}
.provider-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 265px), 1fr));
  gap: 14px;
}
.provider-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.provider-actions h2 {
  margin: 0;
  font-size: 17px;
}
.provider-actions a {
  color: var(--accent);
}
.provider-note {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.provider-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
