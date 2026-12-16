<script setup lang="ts">
import {
  ElAlert,
  ElButton,
  ElCard,
  ElCheckbox,
  ElForm,
  ElFormItem,
  ElInput,
  ElInputNumber,
  ElOption,
  ElSelect,
  ElSwitch,
  ElTable,
  ElTableColumn,
  ElTag,
} from 'element-plus';
import 'element-plus/es/components/alert/style/css';
import 'element-plus/es/components/checkbox/style/css';
import 'element-plus/es/components/input-number/style/css';
import 'element-plus/es/components/select/style/css';
import 'element-plus/es/components/switch/style/css';
import 'element-plus/es/components/table/style/css';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import {
  botLogs,
  previewBot,
  publishBotDocument,
  readBot,
  rebuildBotDocument,
  reconcileBotSend,
  saveBot,
  switchBotEmbedding,
  withdrawBotDocument,
  type BotConfig,
  type BotSnapshot,
  type Log,
  type Preview,
  type PreviewInput,
  type TokenUsage,
} from '../../api/admin/bot';
import { HttpError } from '../../api/request';
import {
  providerLabel,
  readProviders,
  type ProviderStatus,
  type ReplyProvider,
  type ReplyScene,
} from '../../api/admin/bot-providers';
import { useWorkspace } from '../wx-accounts/workspace-context';

const props = defineProps<{ section: string }>();
function tokenCounts(counts: TokenUsage['generation']) {
  return counts ? `${counts.inputTokens} / ${counts.cachedTokens}` : '—';
}
const { account } = useWorkspace();
const sections = [
  ['rules', '账号默认规则'],
  ['commands', '账号命令'],
  ['models', '场景提供商'],
  ['preview', '回复调试'],
  ['logs', '执行记录'],
] as const;
const scopeOptions = [
  ['account', '账号公开 / 默认'],
  ['direct', '指定私聊'],
  ['group', '指定群组'],
] as const;
const snapshot = ref<BotSnapshot>();
const config = ref<BotConfig>();
const providers = ref<ProviderStatus[]>([]);
const sceneRows = [
  ['chat', '普通对话 / 人设任务'],
  ['rag', '知识问答（生成回答）'],
] as const;
const accountCommands = computed(
  () =>
    config.value?.commands.flatMap((command, i) =>
      command.kind === 'account' ? [{ command, i }] : [],
    ) ?? [],
);
const initial = ref('');
const dirty = computed(
  () => !!config.value && JSON.stringify(config.value) !== initial.value,
);
const busy = ref(false);
const error = ref('');
const success = ref('');
const controller = new AbortController();
const targetEmbedding = ref('');
const doc = ref({ id: '', title: '', libraryId: '', text: '' });
const preview = ref<PreviewInput>({
  kind: 'direct',
  conversationId: '',
  senderId: '',
  text: '',
  mentioned: false,
});
const outcome = ref<Preview>();
const logs = ref<Log[]>([]);
const display: Record<string, string> = {
  processing: '处理中',
  submit_started: '待核对',
  submitted: '已提交',
  sent: '微信已接受',
  send_failed: '发送失败',
  send_unknown: '发送待核对',
  not_sent: '已阻止发送',
  failed: '处理失败',
  preview: '仅预览规则',
  generated: '模型已生成',
  fixed: '固定回复',
  task: '待办请求',
  no_evidence: '资料不足',
  retrieval_error: '检索失败',
  model_error: '模型不可用',
  provider_unconfigured: '所选提供商没有可用密钥',
  unknown_command: '未知命令',
  command_disabled: '命令已禁用',
  conversation_disabled: '会话已禁用',
  not_triggered: '未触发',
  need_question: '需补充问题',
  config_changed: '配置已变更',
};
const sourceNames: Record<string, string> = {
  conversation: '当前会话',
  account: '账号默认',
  direct: '私聊覆盖',
  group: '群组覆盖',
};

const newId = () => crypto.randomUUID();
function personaRefs(id: string) {
  return (
    Number(config.value?.defaults.personaId === id) +
    (config.value?.conversations.filter((x) => x.personaId === id).length ?? 0)
  );
}

function showError(reason: unknown) {
  if (!(reason instanceof HttpError)) return '请求失败，请确认后端服务可用。';
  if (reason.status === 401) return '管理员会话已失效，请重新登录。';
  if (reason.code === 'bot_model_unconfigured')
    return '请在服务端配置模型密钥后重试。';
  if (reason.code === 'bot_library_published')
    return '请先撤回库中的资料，再修改知识库范围。';
  if (reason.status === 409) return '配置版本有变化，请重新加载后操作。';
  if (reason.status === 400)
    return '配置不合法：请检查重复 ID 或触发词、必填字段，以及是否引用了已停用的人设或不存在的库。';
  if (reason.status === 503) return '模型或微信服务暂不可用，未完成本次操作。';
  return '请求未完成，请重试。';
}

async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  success.value = '';
  try {
    await action();
  } catch (reason) {
    if (!controller.signal.aborted) error.value = showError(reason);
  } finally {
    busy.value = false;
  }
}

async function reload(preserveDraft = false) {
  const result = await readBot(account.value.id, controller.signal);
  snapshot.value = result;
  if (!preserveDraft) {
    config.value = result.config;
    initial.value = JSON.stringify(result.config);
  }
}

async function loadProviders() {
  providers.value = await readProviders(controller.signal);
}
function selectedProvider(scene: ReplyScene) {
  return config.value?.replyProviders?.[scene]?.provider ?? 'openai';
}
function selectProvider(scene: ReplyScene, provider: ReplyProvider) {
  if (!config.value || provider === selectedProvider(scene)) return;
  config.value.replyProviders = {
    ...config.value.replyProviders,
    [scene]: { provider },
  };
}
function setSceneModel(scene: ReplyScene, model: string) {
  if (!config.value) return;
  config.value.replyProviders = {
    ...config.value.replyProviders,
    [scene]: { provider: selectedProvider(scene), model },
  };
}
function defaultSceneModel(scene: ReplyScene) {
  const provider = selectedProvider(scene);
  if (provider === 'openai' && config.value?.chatModel)
    return config.value.chatModel;
  return (
    providers.value.find((item) => item.id === provider)?.defaultModel ??
    (provider === 'openai' ? snapshot.value?.model.chatModel : 'deepseek-flash')
  );
}
function save() {
  void run(async () => {
    if (!snapshot.value || !config.value) return;
    await saveBot(
      account.value.id,
      snapshot.value.revision,
      config.value,
      controller.signal,
    );
    await reload();
    success.value = '配置已保存。';
  });
}
function publish() {
  void run(async () => {
    const { id, title, libraryId, text } = doc.value;
    if (id)
      await rebuildBotDocument(account.value.id, id, controller.signal, {
        title,
        text,
      });
    else
      await publishBotDocument(
        account.value.id,
        { title, libraryId, text },
        controller.signal,
      );
    doc.value = { id: '', title: '', libraryId, text: '' };
    await reload();
    success.value = '向量化完成，资料已发布。';
  });
}
async function chooseFile(event: Event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.files?.length) return;
  const file = input.files[0];
  try {
    if (!/\.(txt|md|markdown)$/i.test(file.name) || file.size > 120_000) {
      error.value = '仅支持 120 KB 以内的 TXT 或 Markdown 文件。';
      return;
    }
    const contents = await file.text();
    if (contents.length > 30_000) {
      error.value = '文档正文不得超过 30000 个字符。';
      return;
    }
    doc.value.text = contents;
    if (!doc.value.title)
      doc.value.title = file.name.replace(/\.[^.]+$/, '').slice(0, 120);
  } catch {
    error.value = '未能读取选中的文件。';
  } finally {
    input.value = '';
  }
}
function switchEmbedding() {
  void run(async () => {
    const { rebuilt } = await switchBotEmbedding(
      account.value.id,
      targetEmbedding.value.trim(),
      controller.signal,
    );
    targetEmbedding.value = '';
    await reload();
    success.value = `嵌入模型已切换，已重建 ${rebuilt} 份资料。`;
  });
}
function editPublication(id: string, action: 'rebuild' | 'withdraw') {
  void run(async () => {
    if (action === 'rebuild')
      await rebuildBotDocument(account.value.id, id, controller.signal);
    else await withdrawBotDocument(account.value.id, id, controller.signal);
    await reload();
    success.value =
      action === 'rebuild'
        ? '资料已重新索引并发布。'
        : '资料已撤回，不再参与检索。';
  });
}
async function readLogs() {
  logs.value = (await botLogs(account.value.id, controller.signal)).items;
}
function checkReceipt(key: string) {
  void run(async () => {
    await reconcileBotSend(account.value.id, key, controller.signal);
    await readLogs();
  });
}
function simulate(generate: boolean) {
  void run(async () => {
    outcome.value = await previewBot(
      account.value.id,
      preview.value,
      generate,
      controller.signal,
    );
  });
}
watch(
  () => props.section,
  (section) => {
    if (section === 'logs') void run(readLogs);
    if (section === 'models') void run(loadProviders);
  },
);
onMounted(
  () =>
    void run(async () => {
      await reload();
      if (props.section === 'logs') await readLogs();
      if (props.section === 'models') await loadProviders();
    }),
);
onUnmounted(() => controller.abort());
</script>

<template>
  <section class="bot-console" aria-label="智能回复配置">
    <nav
      v-if="section !== 'personas' && section !== 'knowledge'"
      class="bot-nav"
      aria-label="回复设置页面"
    >
      <RouterLink
        v-for="[id, label] in sections"
        :key="id"
        :aria-current="section === id ? 'page' : undefined"
        :to="{
          name: 'account-bot',
          params: { accountId: account.id, section: id },
        }"
        >{{ label }}</RouterLink
      >
    </nav>
    <ElAlert
      v-if="error"
      type="warning"
      :title="error"
      :closable="false"
      show-icon
    />
    <ElAlert
      v-if="success"
      type="success"
      :title="success"
      :closable="false"
      show-icon
    />
    <div class="bot-actions">
      <ElButton
        :disabled="busy || dirty"
        @click="
          run(async () => {
            await reload();
            if (section === 'models') await loadProviders();
          })
        "
        >刷新配置</ElButton
      >
      <ElButton v-if="dirty" :disabled="busy" @click="run(() => reload())"
        >放弃未保存的修改</ElButton
      >
      <ElButton
        v-if="dirty"
        class="wx-primary"
        type="primary"
        :loading="busy"
        @click="save"
        >保存账号配置</ElButton
      >
    </div>
    <ElCard v-if="!config" shadow="never">{{
      busy ? '正在加载账号机器人配置…' : '机器人配置尚未加载。'
    }}</ElCard>

    <template v-else-if="section === 'personas'">
      <ElCard shadow="never">
        <header class="bot-panel-title">
          <h2>人设列表</h2>
          <ElButton
            @click="
              config.personas.push({
                id: newId(),
                name: '',
                prompt: '',
                enabled: true,
              })
            "
            >新增人设</ElButton
          >
        </header>
        <p v-if="!config.personas.length">
          还没有人设，可先添加客服助手、售后助手等可复用角色。
        </p>
        <article
          v-for="(person, i) in config.personas"
          :key="person.id"
          class="bot-entry"
        >
          <div class="bot-fields">
            <ElInput
              v-model="person.name"
              maxlength="100"
              aria-label="人设名称"
              placeholder="人设名称"
            /><ElSwitch v-model="person.enabled" active-text="启用" /><ElTag
              >{{ personaRefs(person.id) }} 处引用</ElTag
            >
          </div>
          <ElInput
            v-model="person.prompt"
            type="textarea"
            aria-label="角色指令"
            placeholder="角色、语气、工作范围及不可做事项"
            maxlength="6000"
            :rows="3"
          />
          <div class="bot-actions">
            <ElButton
              @click="
                config.personas.push({
                  ...person,
                  id: newId(),
                  name: person.name + '（副本）',
                })
              "
              >复制</ElButton
            >
            <ElButton
              type="danger"
              plain
              :disabled="personaRefs(person.id) > 0"
              @click="config.personas.splice(i, 1)"
              >删除</ElButton
            >
          </div>
        </article>
      </ElCard>
    </template>

    <template v-else-if="section === 'rules'">
      <ElCard shadow="never">
        <header class="bot-panel-title"><h2>账号默认规则</h2></header>
        <div class="bot-fields">
          <ElSelect
            :teleported="false"
            v-model="config.defaults.personaId"
            placeholder="默认人设"
            aria-label="默认人设"
            clearable
            :value-on-clear="''"
          >
            <ElOption
              v-for="person in config.personas.filter((p) => p.enabled)"
              :key="person.id"
              :label="person.name"
              :value="person.id"
            />
          </ElSelect>
          <ElSelect
            :teleported="false"
            v-model="config.defaults.mode"
            aria-label="默认回复类型"
            ><ElOption label="按人设对话" value="chat" /><ElOption
              label="知识问答"
              value="rag"
          /></ElSelect>
          <ElSelect
            :teleported="false"
            v-model="config.defaults.respond"
            aria-label="账号响应方式"
            ><ElOption
              label="私聊响应 / 群仅命令或 @"
              value="default" /><ElOption
              label="也响应群普通消息"
              value="always" /><ElOption label="默认静默" value="off"
          /></ElSelect>
        </div>
        <ElSelect
          :teleported="false"
          :model-value="config.defaults.libraries ?? []"
          multiple
          placeholder="账号公开知识库"
          aria-label="账号公开知识库"
          @update:model-value="config.defaults.libraries = $event"
        >
          <ElOption
            v-for="lib in config.libraries.filter((l) => l.kind === 'account')"
            :key="lib.id"
            :label="lib.name"
            :value="lib.id"
          />
        </ElSelect>
        <ElInput
          v-model="config.defaults.supplement"
          type="textarea"
          maxlength="4000"
          aria-label="账号默认补充"
          placeholder="默认补充说明"
        />
      </ElCard>
    </template>

    <template v-else-if="section === 'commands'">
      <ElCard shadow="never">
        <header class="bot-panel-title">
          <h2>触发命令</h2>
          <ElButton
            @click="
              config.commands.push({
                token: '/',
                kind: 'account',
                target: '',
                enabled: true,
                action: 'fixed',
                template: '',
                libraries: null,
              })
            "
            >新增命令</ElButton
          >
        </header>
        <p>
          这些命令适用于当前账号。要为某个联系人或群组覆盖或禁用命令，请在对应列表展开会话配置。
        </p>
        <article
          v-for="{ command, i } in accountCommands"
          :key="i"
          class="bot-entry"
        >
          <div class="bot-fields">
            <ElInput
              v-model="command.token"
              aria-label="命令触发词"
              placeholder="/帮助"
              maxlength="40"
            />
            <ElSwitch v-model="command.enabled" active-text="启用" />
          </div>
          <div class="bot-fields">
            <ElSelect
              :teleported="false"
              v-model="command.action"
              aria-label="命令动作"
              ><ElOption label="固定回复" value="fixed" /><ElOption
                label="人设任务"
                value="chat" /><ElOption label="知识问答" value="rag"
            /></ElSelect>
            <ElCheckbox
              v-if="command.action === 'rag'"
              :model-value="command.libraries === null"
              @change="command.libraries = $event ? null : []"
              >继承会话范围</ElCheckbox
            >
            <ElSelect
              :teleported="false"
              v-if="command.action === 'rag' && command.libraries !== null"
              v-model="command.libraries"
              multiple
              placeholder="额外限制知识库"
              aria-label="命令知识库"
              ><ElOption
                v-for="lib in config.libraries.filter(
                  (item) => item.kind === 'account',
                )"
                :key="lib.id"
                :value="lib.id"
                :label="lib.name"
            /></ElSelect>
          </div>
          <ElInput
            v-model="command.template"
            type="textarea"
            maxlength="4000"
            aria-label="命令正文或任务"
            placeholder="固定回复正文或交给模型的任务说明"
          />
          <div class="bot-actions">
            <ElButton
              @click="
                config.commands.push({
                  ...command,
                  token: command.token + '-copy',
                })
              "
              >复制</ElButton
            ><ElButton type="danger" plain @click="config.commands.splice(i, 1)"
              >删除</ElButton
            >
          </div>
        </article>
      </ElCard>
    </template>

    <template v-else-if="section === 'knowledge'">
      <ElCard shadow="never">
        <header class="bot-panel-title">
          <h2>知识库范围</h2>
          <ElButton
            @click="
              config.libraries.push({
                id: newId(),
                name: '',
                kind: 'account',
                target: '',
              })
            "
            >新建知识库</ElButton
          >
        </header>
        <p>
          私聊资料仅对该私聊可见，群共享资料仅对该群可见。还需在会话规则中绑定知识库。
        </p>
        <article
          v-for="(lib, i) in config.libraries"
          :key="lib.id"
          class="bot-fields bot-entry"
        >
          <ElInput
            v-model="lib.name"
            aria-label="知识库名称"
            placeholder="知识库名称"
          />
          <ElSelect
            :teleported="false"
            v-model="lib.kind"
            aria-label="知识库范围"
            ><ElOption
              v-for="[id, label] in scopeOptions"
              :key="id"
              :value="id"
              :label="label"
          /></ElSelect>
          <ElInput
            v-if="lib.kind !== 'account'"
            v-model="lib.target"
            aria-label="知识库绑定目标"
            placeholder="联系人或群组 ID"
          />
          <ElButton type="danger" plain @click="config.libraries.splice(i, 1)"
            >删除库</ElButton
          >
        </article>
      </ElCard>
      <ElCard shadow="never">
        <header class="bot-panel-title">
          <h2>{{ doc.id ? '发布新版本' : '导入并发布资料' }}</h2>
          <ElButton
            v-if="doc.id"
            @click="doc = { id: '', title: '', libraryId: '', text: '' }"
            >改为新建资料</ElButton
          >
        </header>
        <p>
          支持导入 TXT、Markdown，或粘贴文本、Markdown
          或问答。发布前请确认资料可发送给配置的嵌入模型。
        </p>
        <label
          >选取文档
          <input type="file" accept=".txt,.md,.markdown" @change="chooseFile"
        /></label>
        <ElForm label-position="top" @submit.prevent="publish">
          <ElFormItem label="标题"
            ><ElInput v-model="doc.title" maxlength="120"
          /></ElFormItem>
          <ElFormItem label="已保存的知识库"
            ><ElSelect
              :teleported="false"
              v-model="doc.libraryId"
              :disabled="!!doc.id"
              ><ElOption
                v-for="lib in config.libraries"
                :key="lib.id"
                :value="lib.id"
                :label="lib.name" /></ElSelect
          ></ElFormItem>
          <ElFormItem label="文档正文"
            ><ElInput
              v-model="doc.text"
              type="textarea"
              maxlength="30000"
              :rows="4"
              show-word-limit
          /></ElFormItem>
          <ElButton
            type="primary"
            native-type="submit"
            :loading="busy"
            :disabled="
              dirty || !doc.title.trim() || !doc.libraryId || !doc.text.trim()
            "
            >向量化并发布</ElButton
          >
        </ElForm>
        <ElTable :data="snapshot?.documents ?? []" empty-text="暂无资料">
          <ElTableColumn prop="title" label="资料" min-width="120" />
          <ElTableColumn prop="version" label="版本" width="70" />
          <ElTableColumn label="状态" min-width="90"
            ><template #default="{ row }">{{
              row.published
                ? row.model === snapshot?.model.modelKey
                  ? '已发布'
                  : '待重建'
                : '已撤回'
            }}</template></ElTableColumn
          >
          <ElTableColumn label="操作" min-width="220"
            ><template #default="{ row }"
              ><ElButton
                text
                :disabled="busy || dirty"
                @click="
                  doc = {
                    id: row.id,
                    title: row.title,
                    libraryId: row.kb,
                    text: '',
                  }
                "
                >发布新版本</ElButton
              ><ElButton
                text
                :disabled="busy || dirty"
                @click="editPublication(row.id, 'rebuild')"
                >重建</ElButton
              ><ElButton
                text
                type="danger"
                :disabled="busy || dirty || !row.published"
                @click="editPublication(row.id, 'withdraw')"
                >撤回</ElButton
              ></template
            ></ElTableColumn
          >
        </ElTable>
      </ElCard>
    </template>

    <template v-else-if="section === 'models'">
      <ElCard shadow="never">
        <header class="bot-panel-title">
          <h2>场景提供商</h2>
          <RouterLink
            :to="{
              name: 'account-providers',
              params: { accountId: account.id },
            }"
            >管理提供商密钥</RouterLink
          >
        </header>
        <p>
          按实际回复动作选择模型。固定回复不调用提供商，失败时不会换用另一个提供商。
        </p>
        <ElForm label-position="top">
          <div
            v-for="[scene, label] in sceneRows"
            :key="scene"
            class="bot-entry"
          >
            <strong>{{ label }}</strong>
            <div class="bot-fields">
              <ElSelect
                :model-value="selectedProvider(scene)"
                :aria-label="`${label}提供商`"
                :teleported="false"
                @change="selectProvider(scene, $event)"
              >
                <ElOption
                  v-for="(name, id) in providerLabel"
                  :key="id"
                  :value="id"
                  :label="`${name}${providers.find((item) => item.id === id)?.configured === false ? '（未配置可用密钥）' : ''}`"
                />
              </ElSelect>
              <ElInput
                :model-value="config.replyProviders?.[scene]?.model ?? ''"
                maxlength="120"
                :aria-label="`${label}的模型 ID`"
                :placeholder="`默认：${defaultSceneModel(scene)}`"
                clearable
                @update:model-value="setSceneModel(scene, $event)"
              />
            </div>
          </div>
        </ElForm>
      </ElCard>
      <ElCard shadow="never">
        <header class="bot-panel-title"><h2>知识库向量化与发送开关</h2></header>
        <p>
          向量化使用 OpenAI /
          {{ snapshot?.model.embedModel }}；服务端微信自动回发{{
            snapshot?.model.live ? '已开放' : '已关闭'
          }}。
        </p>
        <ElAlert
          v-if="snapshot && !snapshot.model.live"
          title="当前只支持预览，不会回复微信。请在 apps/api/.env 设置 BOT_LIVE=1，重启 API 后再刷新页面。"
          type="warning"
          :closable="false"
          show-icon
        />
        <p>
          回复场景选择不影响知识库索引。更换嵌入模型时，重建失败不会切换旧索引。
        </p>
        <div class="bot-fields">
          <ElInput
            v-model="targetEmbedding"
            maxlength="120"
            aria-label="新嵌入模型"
            placeholder="新的嵌入模型 ID"
          />
          <ElButton
            :loading="busy"
            :disabled="
              dirty || !targetEmbedding.trim() || !snapshot?.model.configured
            "
            @click="switchEmbedding"
            >重建并切换嵌入模型</ElButton
          >
        </div>
        <div class="bot-fields">
          <ElSwitch v-model="config.enabled" active-text="启用此账号自动回复" />
          <ElInputNumber
            v-model="config.distance"
            :min="0"
            :max="1"
            :step="0.05"
            :precision="2"
            aria-label="余弦距离阈值"
          />
          <span>余弦距离上限（越小越严格）</span>
        </div>
        <p>
          启用后，满足规则的消息可能发往配置的模型。普通会话最多暂存 25
          轮对话；启用 RAG 记忆的会话会另取最新最多 50
          条微信消息作为近期上下文，并按正文长度截断。
        </p>
      </ElCard>
    </template>

    <template v-else-if="section === 'preview'">
      <ElCard shadow="never">
        <header class="bot-panel-title"><h2>模拟回复，不发送微信</h2></header>
        <p>
          以最近保存的配置为准；仅规则预览不调用模型，生成预览会使用已配置的模型。
        </p>
        <div class="bot-fields">
          <ElSelect
            :teleported="false"
            v-model="preview.kind"
            aria-label="模拟会话类型"
            ><ElOption label="私聊" value="direct" /><ElOption
              label="群聊"
              value="group"
          /></ElSelect>
          <ElInput
            v-model="preview.conversationId"
            aria-label="模拟会话 ID"
            placeholder="会话 ID"
          />
          <ElInput
            v-model="preview.senderId"
            aria-label="模拟发言人 ID"
            placeholder="发言人 ID"
          />
          <ElCheckbox
            v-if="preview.kind === 'group'"
            v-model="preview.mentioned"
            >真实 @机器人</ElCheckbox
          >
        </div>
        <ElInput
          v-model="preview.text"
          type="textarea"
          :rows="3"
          maxlength="6000"
          aria-label="模拟微信消息"
          placeholder="例如 /查 如何归还试用机？"
        />
        <div class="bot-actions">
          <ElButton
            :loading="busy"
            :disabled="
              !preview.conversationId || !preview.senderId || !preview.text
            "
            @click="simulate(false)"
            >仅预览规则</ElButton
          >
          <ElButton
            type="primary"
            :loading="busy"
            :disabled="
              !preview.conversationId || !preview.senderId || !preview.text
            "
            @click="simulate(true)"
            >生成预览</ElButton
          >
        </div>
        <article v-if="outcome" class="bot-entry">
          <strong>{{ display[outcome.state] || outcome.state }}</strong>
          <p v-if="outcome.provider">
            场景提供商：{{ providerLabel[outcome.provider] }} /
            {{ outcome.model }}
          </p>
          <p>
            人设：{{ outcome.persona || '未指定' }}
            {{ sourceNames[outcome.personaSource] || '' }} · 群成员补充：{{
              outcome.memberApplied ? '已生效' : '无'
            }}
          </p>
          <p>
            命令：{{ outcome.command || '普通消息' }}
            {{ sourceNames[outcome.commandSource] || '' }} · 知识库：{{
              outcome.libraries
                .map(
                  (id) =>
                    config?.libraries.find((k) => k.id === id)?.name ?? id,
                )
                .join('、') || '无'
            }}
          </p>
          <p>
            检索 {{ outcome.retrievalMs }} ms · 生成 {{ outcome.modelMs }} ms
          </p>
          <p
            v-if="
              outcome.tokenUsage?.webDecision || outcome.tokenUsage?.generation
            "
          >
            Token（输入 / 缓存命中） · 联网判断
            {{ tokenCounts(outcome.tokenUsage.webDecision) }} · 正文生成
            {{ tokenCounts(outcome.tokenUsage.generation) }}
          </p>
          <details v-if="outcome.effectivePersona || outcome.instruction">
            <summary>查看本轮生效指令</summary>
            <p class="bot-answer">
              {{
                [outcome.effectivePersona, outcome.instruction]
                  .filter(Boolean)
                  .join('\n')
              }}
            </p>
          </details>
          <p v-if="outcome.answer" class="bot-answer">{{ outcome.answer }}</p>
          <ElCard v-for="item in outcome.evidence" :key="item.id" shadow="never"
            ><strong
              >{{ item.title }} v{{ item.version }} · 距离
              {{ item.distance.toFixed(3) }}</strong
            >
            <p>{{ item.body }}</p></ElCard
          >
        </article>
      </ElCard>
    </template>

    <ElCard v-else shadow="never">
      <header class="bot-panel-title">
        <h2>执行记录</h2>
        <ElButton :loading="busy" @click="run(readLogs)">刷新日志</ElButton>
      </header>
      <p>
        Token 按阶段显示总输入 / 缓存命中。—
        表示未调用或未返回用量。执行记录不保存聊天正文或搜索词。
      </p>
      <ElTable :data="logs" empty-text="暂无自动回复记录">
        <ElTableColumn label="时间" min-width="150"
          ><template #default="{ row }">{{
            new Date(row.at).toLocaleString()
          }}</template></ElTableColumn
        >
        <ElTableColumn label="命令 / 人设" min-width="130"
          ><template #default="{ row }"
            >{{ row.detail.command || '—' }} /
            {{ row.detail.persona || '—' }}</template
          ></ElTableColumn
        >
        <ElTableColumn label="结果" min-width="110"
          ><template #default="{ row }"
            >{{ display[row.state] || row.state
            }}<small
              v-if="row.detail.outcome && row.detail.outcome !== row.state"
            >
              · {{ display[row.detail.outcome] || row.detail.outcome }}</small
            ></template
          ></ElTableColumn
        >
        <ElTableColumn label="提供商 / 模型" min-width="150">
          <template #default="{ row }">
            {{
              row.detail.provider
                ? `${providerLabel[row.detail.provider as ReplyProvider]} / ${row.detail.model}`
                : '—'
            }}
          </template>
        </ElTableColumn>
        <ElTableColumn label="检索 / 生成" min-width="110"
          ><template #default="{ row }"
            >{{ row.detail.retrievalMs ?? '—' }} /
            {{ row.detail.modelMs ?? '—' }} ms</template
          ></ElTableColumn
        >
        <ElTableColumn label="Token（输入 / 命中）" min-width="190">
          <template #default="{ row }">
            <div>
              联网判断 {{ tokenCounts(row.detail.tokenUsage?.webDecision) }}
            </div>
            <div>
              正文生成 {{ tokenCounts(row.detail.tokenUsage?.generation) }}
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="发送回执" min-width="110"
          ><template #default="{ row }"
            ><ElButton
              v-if="
                ['submit_started', 'submitted', 'send_unknown'].includes(
                  row.state,
                )
              "
              text
              :disabled="busy"
              @click="checkReceipt(row.key)"
              >查询回执</ElButton
            ></template
          ></ElTableColumn
        >
      </ElTable>
    </ElCard>
  </section>
</template>

<style scoped>
.bot-console {
  display: grid;
  gap: 14px;
}
.bot-nav,
.bot-actions,
.bot-panel-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.bot-panel-title {
  justify-content: space-between;
}
.bot-nav a {
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 7px 12px;
  background: var(--surface);
  color: var(--text);
  text-decoration: none;
}
.bot-nav a[aria-current='page'] {
  color: var(--accent);
  background: var(--soft);
  border-color: var(--accent);
}
.bot-entry {
  display: grid;
  gap: 10px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}
.bot-fields {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-block: 8px;
}
.bot-fields :is(.el-input, .el-select) {
  width: min(100%, 245px);
}
.bot-answer {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  padding: 12px;
  background: var(--soft);
  border-radius: 6px;
}
.bot-console :deep(.el-alert) {
  width: auto;
}
.bot-console :deep(.el-button + .el-button) {
  margin-left: 0;
}
.bot-console :deep(.el-card__body) > * + * {
  margin-top: 10px;
}
</style>
