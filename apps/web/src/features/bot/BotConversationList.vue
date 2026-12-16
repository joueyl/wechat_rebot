<script setup lang="ts">
import {
  ElAlert,
  ElButton,
  ElCard,
  ElCheckbox,
  ElEmpty,
  ElForm,
  ElFormItem,
  ElInput,
  ElMessageBox,
  ElOption,
  ElSelect,
  ElSwitch,
  ElTag,
} from 'element-plus';
import 'element-plus/es/components/checkbox/style/css';
import 'element-plus/es/components/message-box/style/css';
import 'element-plus/es/components/select/style/css';
import 'element-plus/es/components/switch/style/css';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { onBeforeRouteLeave, RouterLink } from 'vue-router';
import {
  botCatalog,
  clearLearnedProfile,
  updateLearnedProfile,
  type LearnedProfile,
  readBot,
  saveBot,
  setBotConversationEnabled,
  type BotConfig,
  type BotSnapshot,
  type ChatKind,
  type ConversationBinding,
} from '../../api/admin/bot';
import { HttpError } from '../../api/request';
import LoginIcon from '../admin-login/LoginIcon.vue';
import MemberProfileFields from './MemberProfileFields.vue';
import { useWorkspace } from '../wx-accounts/workspace-context';

type Entry = { id: string; name: string };
type Command = BotConfig['commands'][number];
type Member = BotConfig['members'][number];
type Draft = {
  rule: ConversationBinding;
  commands: Command[];
  members: Member[];
};

const props = defineProps<{ kind: ChatKind }>();
const { account } = useWorkspace();
const noun = computed(() => (props.kind === 'direct' ? '联系人' : '群组'));
const pending = new AbortController();
const snapshot = ref<BotSnapshot>();
const listed = ref<Entry[]>([]);
const cursor = ref<string | null>(null);
const keyword = ref('');
const submitted = ref('');
const catalogLoading = ref(false);
const catalogError = ref(false);
const loadingConfig = ref(false);
const writing = ref(false);
const toggling = ref('');
const error = ref('');
const feedback = ref('');
const draft = ref<Draft>();
const baseline = ref('');
const memberOptions = ref<Entry[]>([]);
const memberId = ref('');
const memberLoading = ref(false);
const memberError = ref(false);
let memberRequest: AbortController | undefined;

const replyBlocker = computed(() => {
  const state = snapshot.value;
  if (!state) return '';
  if (!state.model.live)
    return '服务端自动回发未开启。请在 apps/api/.env 设置 BOT_LIVE=1，重启 API 后刷新配置；当前只保存规则，不会回复微信。';
  if (!state.config.enabled)
    return '账号自动回复未开启。请在「回复设置」启用此账号自动回复并保存；会话开关不能替代账号开关。';
  return '';
});

const dirty = computed(
  () => !!draft.value && signature(draft.value) !== baseline.value,
);
const rows = computed(() => {
  const config = snapshot.value?.config;
  const known = new Map(listed.value.map((item) => [item.id, item]));
  if (config) {
    const targets = [
      ...config.conversations
        .filter((x) => x.kind === props.kind)
        .map((x) => x.target),
      ...config.commands
        .filter((x) => x.kind === props.kind)
        .map((x) => x.target),
      ...(props.kind === 'group' ? config.members.map((x) => x.groupId) : []),
    ];
    for (const id of targets) {
      if (
        !known.has(id) &&
        id.toLowerCase().includes(submitted.value.toLowerCase())
      )
        known.set(id, { id, name: '' });
    }
  }
  return [...known.values()];
});
const libraries = computed(
  () =>
    snapshot.value?.config.libraries.filter(
      (item) =>
        item.kind === 'account' ||
        (item.kind === props.kind && item.target === draft.value?.rule.target),
    ) ?? [],
);
const inheritedCommands = computed(
  () =>
    snapshot.value?.config.commands.filter(
      (item) =>
        item.kind === 'account' &&
        !draft.value?.commands.some((x) => x.token.trim() === item.token),
    ) ?? [],
);

function fresh(target: string): ConversationBinding {
  return {
    kind: props.kind,
    target,
    enabled: true,
    personaId: '',
    supplement: '',
    libraries: null,
    mode: 'inherit',
    respond: 'default',
  };
}
function ruleFor(target: string) {
  return snapshot.value?.config.conversations.find(
    (x) => x.kind === props.kind && x.target === target,
  );
}
function makeDraft(target: string): Draft {
  const config = snapshot.value!.config;
  return {
    rule: ruleFor(target) ?? fresh(target),
    commands: config.commands.filter(
      (x) => x.kind === props.kind && x.target === target,
    ),
    members:
      props.kind === 'group'
        ? config.members.filter((x) => x.groupId === target)
        : [],
  };
}
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
function signature(value: Draft) {
  return JSON.stringify({ ...value, rule: { ...value.rule, enabled: true } });
}
function describe(reason: unknown) {
  if (reason instanceof HttpError) {
    if (reason.status === 409)
      return '配置已在别处更新。请复制尚未保存的内容，再重新加载配置。';
    if (reason.status === 401) return '管理员会话已失效，请重新登录。';
    if (reason.status === 400)
      return '配置未通过校验，请检查命令格式、重复条目、必填字段和配置数量。';
  }
  return '请求未完成，请稍后重试。';
}
async function allowDiscard() {
  if (writing.value || toggling.value) return false;
  if (!dirty.value) return true;
  try {
    await ElMessageBox.confirm(
      '当前会话有未保存的修改，确定放弃吗？',
      '未保存的配置',
      {
        confirmButtonText: '放弃修改',
        cancelButtonText: '继续编辑',
        type: 'warning',
      },
    );
    return true;
  } catch {
    return false;
  }
}
async function loadConfig() {
  if (loadingConfig.value || !(await allowDiscard())) return;
  loadingConfig.value = true;
  error.value = '';
  feedback.value = '';
  try {
    snapshot.value = await readBot(account.value.id, pending.signal);
    if (draft.value) resetDraft(draft.value.rule.target);
  } catch (reason) {
    if (!pending.signal.aborted) error.value = describe(reason);
  } finally {
    loadingConfig.value = false;
  }
}
async function loadCatalog(next = false) {
  if (catalogLoading.value) return;
  if (!next && !(await allowDiscard())) return;
  if (!next && dirty.value) resetDraft();
  catalogLoading.value = true;
  catalogError.value = false;
  if (!next) {
    submitted.value = keyword.value.trim();
    listed.value = [];
    cursor.value = null;
  }
  try {
    const page = await botCatalog(
      account.value.id,
      props.kind,
      '',
      submitted.value,
      next ? (cursor.value ?? undefined) : undefined,
      pending.signal,
    );
    listed.value = next ? [...listed.value, ...page.items] : page.items;
    cursor.value = page.nextCursor;
  } catch {
    if (!pending.signal.aborted) catalogError.value = true;
  } finally {
    catalogLoading.value = false;
  }
}
function resetDraft(target?: string) {
  memberRequest?.abort();
  memberId.value = '';
  memberOptions.value = [];
  memberError.value = false;
  memberLoading.value = false;
  draft.value = target ? copy(makeDraft(target)) : undefined;
  baseline.value = draft.value ? signature(draft.value) : '';
}
async function open(target: string) {
  if (!snapshot.value || loadingConfig.value || !(await allowDiscard())) return;
  resetDraft(draft.value?.rule.target === target ? undefined : target);
  feedback.value = '';
}
async function toggle(target: string, enabled: boolean) {
  const state = snapshot.value;
  if (!state || toggling.value || writing.value || loadingConfig.value) return;
  toggling.value = target;
  error.value = '';
  feedback.value = '';
  try {
    const { revision } = await setBotConversationEnabled(
      account.value.id,
      state.revision,
      props.kind,
      target,
      enabled,
      pending.signal,
    );
    const rule = ruleFor(target);
    if (rule) rule.enabled = enabled;
    else state.config.conversations.push({ ...fresh(target), enabled });
    state.revision = revision;
    if (draft.value?.rule.target === target) draft.value.rule.enabled = enabled;
    feedback.value = enabled
      ? replyBlocker.value
        ? '已保存此会话的开关配置，自动回复尚未生效。'
        : '已开启此会话的自动回复。'
      : '已关闭此会话的自动回复，包括触发命令。';
  } catch (reason) {
    if (!pending.signal.aborted) error.value = describe(reason);
  } finally {
    toggling.value = '';
  }
}
async function save() {
  const state = snapshot.value;
  if (!state || !draft.value || !dirty.value || writing.value || toggling.value)
    return;
  const { rule, commands, members } = copy(draft.value);
  const config = copy(state.config);
  const matches = (row: { kind: string; target: string }) =>
    row.kind === rule.kind && row.target === rule.target;
  config.conversations = [
    ...config.conversations.filter((x) => !matches(x)),
    rule,
  ];
  config.commands = [
    ...config.commands.filter((x) => !matches(x)),
    ...commands,
  ];
  if (rule.kind === 'group')
    config.members = [
      ...config.members.filter((x) => x.groupId !== rule.target),
      ...members.filter(
        (member) =>
          member.learnProfile ||
          member.supplement.trim() ||
          Object.values(member.profile ?? {}).some((value) => value.trim()),
      ),
    ];
  writing.value = true;
  error.value = '';
  feedback.value = '';
  try {
    const { revision } = await saveBot(
      account.value.id,
      state.revision,
      config,
      pending.signal,
    );
    state.revision = revision;
    state.config = config;
    state.learnedProfiles = state.learnedProfiles?.filter((item) => {
      const rule = config.conversations.find(
        (itemRule) => itemRule.target === item.groupId,
      );
      return (
        rule?.learnProfile ??
        config.members.some(
          (member) =>
            member.groupId === item.groupId &&
            member.senderId === item.senderId &&
            member.learnProfile,
        )
      );
    });
    resetDraft(rule.target);
    feedback.value = '当前会话配置已保存。';
  } catch (reason) {
    if (!pending.signal.aborted) error.value = describe(reason);
  } finally {
    writing.value = false;
  }
}
function addCommand(source?: Command) {
  if (!draft.value) return;
  draft.value.commands.push({
    token: '/',
    enabled: true,
    action: 'fixed',
    template: '',
    libraries: null,
    ...(source ? { ...copy(source), enabled: false } : {}),
    kind: props.kind,
    target: draft.value.rule.target,
  });
}
async function searchMembers(search: string) {
  if (!draft.value || props.kind !== 'group') return;
  memberRequest?.abort();
  const request = new AbortController();
  memberRequest = request;
  memberLoading.value = true;
  memberError.value = false;
  try {
    const page = await botCatalog(
      account.value.id,
      'member',
      draft.value.rule.target,
      search.trim(),
      undefined,
      request.signal,
    );
    if (!request.signal.aborted) memberOptions.value = page.items;
  } catch {
    if (!request.signal.aborted) memberError.value = true;
  } finally {
    if (!request.signal.aborted) memberLoading.value = false;
  }
}
const learnedForConversation = computed(
  () =>
    snapshot.value?.learnedProfiles?.filter(
      (item) => item.groupId === draft.value?.rule.target,
    ) ?? [],
);
const refreshingLearnedProfiles = ref(false);
async function refreshLearnedProfiles() {
  const state = snapshot.value;
  if (!state || refreshingLearnedProfiles.value || writing.value) return;
  refreshingLearnedProfiles.value = true;
  error.value = '';
  try {
    const latest = await readBot(account.value.id, pending.signal);
    // Do not reload the configuration or discard an unsaved conversation draft.
    if (snapshot.value === state) {
      state.learnedProfiles = latest.learnedProfiles;
      state.learnedTraitOptions = latest.learnedTraitOptions;
    }
  } catch (reason) {
    if (!pending.signal.aborted) error.value = describe(reason);
  } finally {
    refreshingLearnedProfiles.value = false;
  }
}
const learningEnabled = computed(
  () =>
    draft.value?.rule.learnProfile ??
    draft.value?.members.some((member) => member.learnProfile) ??
    false,
);
const learningEdit = ref<{ item: LearnedProfile; traits: string[] }>();
function editInference(item: LearnedProfile) {
  learningEdit.value = { item, traits: [...item.traitIds] };
}
async function saveInference(
  item: LearnedProfile,
  traits: string[] | 'resume',
) {
  const state = snapshot.value;
  if (!state || writing.value) return;
  writing.value = true;
  error.value = '';
  feedback.value = '';
  try {
    const updated = await updateLearnedProfile(
      account.value.id,
      item,
      traits,
      pending.signal,
    );
    state.learnedProfiles = state.learnedProfiles?.map((row) =>
      row.groupId === updated.groupId && row.senderId === updated.senderId
        ? updated
        : row,
    );
    learningEdit.value = undefined;
    feedback.value =
      traits === 'resume'
        ? '已恢复自动更新。'
        : '已保存修正，自动学习不会覆盖这些标签。';
  } catch (reason) {
    if (!pending.signal.aborted)
      error.value =
        reason instanceof HttpError && reason.code === 'learned_profile_changed'
          ? '档案已变化，请刷新后重新打开。'
          : describe(reason);
  } finally {
    writing.value = false;
  }
}
async function clearInference(sender: string) {
  const state = snapshot.value;
  const thread = draft.value?.rule.target;
  if (!state || !thread || writing.value) return;
  writing.value = true;
  error.value = '';
  try {
    await clearLearnedProfile(account.value.id, thread, sender, pending.signal);
    state.learnedProfiles = state.learnedProfiles?.filter(
      (item) => item.groupId !== thread || item.senderId !== sender,
    );
    if (
      learningEdit.value?.item.groupId === thread &&
      learningEdit.value.item.senderId === sender
    )
      learningEdit.value = undefined;
    feedback.value = '已删除学习结果；开启学习后，后续符合条件时仍可重新学习。';
  } catch (reason) {
    if (!pending.signal.aborted) error.value = describe(reason);
  } finally {
    writing.value = false;
  }
}
function addMember() {
  const id = memberId.value.trim();
  if (!draft.value || !id || draft.value.members.some((x) => x.senderId === id))
    return;
  draft.value.members.push({
    groupId: draft.value.rule.target,
    senderId: id,
    supplement: '',
  });
  memberId.value = '';
}

onMounted(() => {
  void loadConfig();
  void loadCatalog();
});
onBeforeRouteLeave(allowDiscard);
onUnmounted(() => {
  pending.abort();
  memberRequest?.abort();
});
</script>

<template>
  <section class="conversation-page" :aria-label="`${noun}自动回复管理`">
    <ElAlert
      v-if="error"
      :title="error"
      type="error"
      :closable="false"
      show-icon
    />
    <ElAlert
      v-if="feedback"
      :title="feedback"
      type="success"
      :closable="false"
      show-icon
    />
    <ElAlert
      v-if="replyBlocker"
      :title="replyBlocker"
      type="info"
      :closable="false"
      show-icon
    />
    <ElCard shadow="never">
      <div class="conversation-toolbar">
        <form class="conversation-search" @submit.prevent="loadCatalog()">
          <ElInput
            v-model="keyword"
            :aria-label="`搜索${noun}`"
            placeholder="搜索名称或微信 ID"
            clearable
            maxlength="256"
          />
          <ElButton native-type="submit" :loading="catalogLoading"
            >搜索</ElButton
          >
        </form>
        <ElButton
          :loading="loadingConfig"
          :disabled="writing || !!toggling"
          @click="loadConfig"
          >刷新配置</ElButton
        >
      </div>
      <p class="conversation-help">
        点击列表项展开专属配置。右侧总开关即时保存；关闭时不响应普通消息及命令，不会删除已设规则。
      </p>
      <ElAlert
        v-if="catalogError"
        title="未能读取微信列表，可重试搜索。当前已保存的会话仍可配置。"
        type="warning"
        show-icon
        :closable="false"
      />
      <ElEmpty
        v-if="!rows.length"
        :description="
          catalogLoading
            ? '正在读取…'
            : catalogError
              ? '微信列表暂不可用'
              : `没有匹配的${noun}`
        "
        :image-size="72"
      />
      <ul v-else class="conversation-list" :aria-busy="catalogLoading">
        <li v-for="item in rows" :key="item.id" class="conversation-item">
          <div class="conversation-row">
            <button
              type="button"
              class="conversation-trigger"
              :aria-expanded="draft?.rule.target === item.id"
              :aria-controls="
                draft?.rule.target === item.id
                  ? 'conversation-config'
                  : undefined
              "
              :disabled="!snapshot || loadingConfig || writing || !!toggling"
              @click="open(item.id)"
            >
              <LoginIcon name="back" class="conversation-chevron" />
              <span class="conversation-name">
                <strong>{{ item.name || item.id }}</strong>
                <small>{{
                  item.name ? item.id : '已保存配置 · 未在当前微信列表中'
                }}</small>
              </span>
            </button>
            <div class="conversation-switch">
              <small>{{
                !snapshot
                  ? '配置未加载'
                  : ruleFor(item.id)?.enabled === false
                    ? '已关闭'
                    : '已开启'
              }}</small>
              <ElSwitch
                :model-value="ruleFor(item.id)?.enabled !== false"
                :aria-label="`${item.name || item.id}自动回复总开关`"
                :loading="toggling === item.id"
                :disabled="!snapshot || loadingConfig || writing || !!toggling"
                @change="toggle(item.id, $event === true)"
              />
            </div>
          </div>

          <div
            v-if="draft?.rule.target === item.id"
            id="conversation-config"
            class="conversation-editor"
          >
            <div class="conversation-toolbar">
              <h2>专属配置</h2>
              <RouterLink
                :to="{
                  name: 'account-rag',
                  params: { accountId: account.id },
                  query: { thread: item.id },
                }"
                >管理此会话的 RAG 记忆</RouterLink
              >
              <ElTag v-if="dirty" type="warning" effect="plain"
                >有未保存的修改</ElTag
              >
            </div>
            <ElForm label-position="top" :disabled="writing || loadingConfig">
              <div class="conversation-fields">
                <ElFormItem label="使用人设">
                  <ElSelect v-model="draft.rule.personaId" :teleported="false">
                    <ElOption value="" label="继承账号默认人设" />
                    <ElOption
                      v-for="persona in snapshot?.config.personas.filter(
                        (x) => x.enabled,
                      )"
                      :key="persona.id"
                      :value="persona.id"
                      :label="persona.name"
                    />
                  </ElSelect>
                </ElFormItem>
                <ElFormItem label="非命令消息的回复方式">
                  <ElSelect v-model="draft.rule.mode" :teleported="false">
                    <ElOption value="inherit" label="继承账号默认方式" />
                    <ElOption value="chat" label="普通对话" />
                    <ElOption value="rag" label="知识问答" />
                  </ElSelect>
                </ElFormItem>
                <ElFormItem label="消息触发">
                  <ElSelect v-model="draft.rule.respond" :teleported="false">
                    <ElOption value="default" label="继承账号默认触发" />
                    <ElOption value="always" label="允许普通消息触发" />
                  </ElSelect>
                </ElFormItem>
              </div>
              <ElFormItem v-if="props.kind === 'group'" label="模型 @ 群成员">
                <ElSwitch
                  :model-value="draft.rule.modelMentions === true"
                  active-text="由模型决定 @ 谁"
                  @change="draft.rule.modelMentions = $event === true"
                />
                <small
                  >会把当前群的候选成员昵称交给回复模型；仅支持单独 @
                  本群成员，最多 3 人。</small
                >
              </ElFormItem>
              <ElFormItem label="图片理解">
                <ElSwitch
                  :model-value="draft.rule.imageReplies === true"
                  active-text="允许发送图片给回复模型"
                  @change="draft.rule.imageReplies = $event === true"
                />
                <small
                  >默认关闭。开启后，触发回复的图片会提交给所选模型，不写入
                  RAG；群聊仍遵循原有触发规则。</small
                >
              </ElFormItem>
              <ElFormItem
                :label="
                  props.kind === 'group' ? '群组偏好补充' : '联系人偏好补充'
                "
              >
                <ElInput
                  v-model="draft.rule.supplement"
                  type="textarea"
                  :rows="3"
                  maxlength="4000"
                  :placeholder="
                    props.kind === 'group'
                      ? '例如：这个群回复先给结论，再给步骤'
                      : '例如：这位联系人喜欢简短说明，避免术语'
                  "
                />
              </ElFormItem>
              <ElFormItem label="按需读取档案">
                <ElSwitch
                  v-model="draft.rule.profileTool"
                  active-text="允许 Pi Agent 按需读取"
                />
                <small
                  >默认关闭。关闭时不提供档案读取工具，不影响手动补充或保存档案。</small
                >
              </ElFormItem>
              <ElFormItem
                v-if="props.kind === 'group'"
                label="允许查看其他成员"
              >
                <ElSwitch
                  v-model="draft.rule.peerProfileTool"
                  :disabled="!draft.rule.profileTool"
                  active-text="允许查询本群成员档案"
                />
                <small
                  >必须先开启档案读取。请先确认群成员同意。仅在本群共享允许的档案字段，不共享管理员备注、提醒偏好。</small
                >
              </ElFormItem>
              <ElFormItem label="从聊天学习成员档案">
                <ElSwitch
                  :model-value="learningEnabled"
                  :active-text="
                    props.kind === 'group'
                      ? '从本群聊天学习档案'
                      : '从私聊学习联系人档案'
                  "
                  @change="draft.rule.learnProfile = $event === true"
                />
                <small
                  >需开启此会话的
                  RAG。按发言人分别学习本人自述的兴趣及沟通风格，不覆盖手动档案。关闭并保存会清除该会话的学习结果。</small
                >
              </ElFormItem>
              <section
                class="conversation-subsection"
                aria-label="学习到的档案"
              >
                <div class="conversation-toolbar">
                  <h3>学习到的档案</h3>
                  <ElButton
                    size="small"
                    :loading="refreshingLearnedProfiles"
                    :disabled="writing || !!learningEdit"
                    @click="refreshLearnedProfiles"
                    >刷新结果</ElButton
                  >
                </div>
                <p
                  v-if="!learnedForConversation.length"
                  class="conversation-help"
                >
                  {{
                    learningEnabled
                      ? '暂无学习结果。保存学习设置并开启该会话的 RAG 后，符合条件的发言才会生成档案。'
                      : '暂无学习结果。可在上方开启「从聊天学习成员档案」并保存。'
                  }}
                </p>
                <div
                  v-for="item in learnedForConversation"
                  :key="item.senderId"
                  class="conversation-inline"
                >
                  <span v-if="props.kind === 'group'"
                    >{{ item.senderId }}：</span
                  >
                  <span>{{ item.traits.join('、') }}</span>
                  <ElTag v-if="item.pinned" size="small">手动修正</ElTag>
                  <ElButton
                    text
                    :disabled="writing"
                    @click="editInference(item)"
                    >编辑标签</ElButton
                  >
                  <ElButton
                    v-if="item.pinned"
                    text
                    :disabled="writing"
                    @click="saveInference(item, 'resume')"
                  >
                    恢复自动更新
                  </ElButton>
                  <ElButton
                    v-if="
                      props.kind === 'group' &&
                      !draft.members.some(
                        (member) => member.senderId === item.senderId,
                      )
                    "
                    text
                    @click="
                      memberId = item.senderId;
                      addMember();
                    "
                    >补充手动档案</ElButton
                  >
                  <ElButton
                    text
                    type="danger"
                    :disabled="writing"
                    @click="clearInference(item.senderId)"
                    >删除学习结果</ElButton
                  >
                </div>
                <div
                  v-if="
                    learningEdit &&
                    learningEdit.item.groupId === draft.rule.target &&
                    learnedForConversation.some(
                      (item) => item.senderId === learningEdit?.item.senderId,
                    )
                  "
                  class="conversation-detail"
                >
                  <p>
                    编辑 {{ learningEdit.item.senderId }} 的学习标签（最多 3
                    项）
                  </p>
                  <ElSelect
                    v-model="learningEdit.traits"
                    multiple
                    :multiple-limit="3"
                    :teleported="false"
                    aria-label="学习标签"
                  >
                    <ElOption
                      v-for="option in snapshot?.learnedTraitOptions"
                      :key="option.id"
                      :label="option.label"
                      :value="option.id"
                    />
                  </ElSelect>
                  <div class="conversation-inline">
                    <ElButton
                      :disabled="writing"
                      @click="learningEdit = undefined"
                      >取消</ElButton
                    >
                    <ElButton
                      type="primary"
                      :disabled="writing || !learningEdit.traits.length"
                      @click="
                        saveInference(learningEdit.item, learningEdit.traits)
                      "
                      >保存标签</ElButton
                    >
                  </div>
                </div>
              </section>
              <MemberProfileFields
                v-if="props.kind === 'direct'"
                v-model="draft.rule.profile"
              />
              <ElButton
                v-if="props.kind === 'direct' && draft.rule.profile"
                text
                type="danger"
                @click="draft.rule.profile = undefined"
              >
                删除联系人档案
              </ElButton>
              <ElFormItem label="知识库调用">
                <ElSelect
                  :model-value="
                    draft.rule.knowledgeTool === undefined
                      ? 'legacy'
                      : draft.rule.knowledgeTool
                        ? 'agent'
                        : 'off'
                  "
                  :teleported="false"
                  @change="
                    draft.rule.knowledgeTool =
                      $event === 'legacy' ? undefined : $event === 'agent'
                  "
                >
                  <ElOption value="agent" label="开启 · 由 Pi Agent 按需查询" />
                  <ElOption value="off" label="关闭 · 不查知识库" />
                  <ElOption value="legacy" label="沿用原回复方式" />
                </ElSelect>
                <small
                  >只查下方授权的已发布资料。关闭不影响独立的群聊 RAG
                  记忆。</small
                >
              </ElFormItem>
              <ElFormItem label="可用知识库">
                <ElCheckbox
                  :model-value="draft.rule.libraries === null"
                  @change="draft.rule.libraries = $event ? null : []"
                >
                  继承账号默认公开库
                </ElCheckbox>
                <ElSelect
                  v-if="draft.rule.libraries !== null"
                  v-model="draft.rule.libraries"
                  multiple
                  :teleported="false"
                  aria-label="当前会话可用知识库"
                  placeholder="请选择；留空表示不使用知识库"
                >
                  <ElOption
                    v-for="lib in libraries"
                    :key="lib.id"
                    :value="lib.id"
                    :label="lib.name"
                  />
                </ElSelect>
              </ElFormItem>

              <section class="conversation-subsection" aria-label="专属命令">
                <div class="conversation-toolbar">
                  <h3>专属命令</h3>
                  <ElButton size="small" @click="addCommand()"
                    >新增命令</ElButton
                  >
                </div>
                <p class="conversation-help">
                  同名命令覆盖账号默认；关闭同名命令可阻止继承。
                </p>
                <div
                  v-if="inheritedCommands.length"
                  class="conversation-inherited"
                >
                  <ElButton
                    v-for="command in inheritedCommands"
                    :key="command.token"
                    size="small"
                    @click="addCommand(command)"
                  >
                    覆盖 {{ command.token }}
                  </ElButton>
                </div>
                <div
                  v-for="(command, index) in draft.commands"
                  :key="index"
                  class="conversation-detail"
                >
                  <div class="conversation-fields">
                    <ElInput
                      v-model="command.token"
                      aria-label="命令触发词"
                      placeholder="/帮助"
                      maxlength="40"
                    />
                    <ElSelect
                      v-model="command.action"
                      aria-label="命令动作"
                      :teleported="false"
                    >
                      <ElOption value="fixed" label="固定回复" />
                      <ElOption value="chat" label="人设任务" />
                      <ElOption value="rag" label="知识问答" />
                    </ElSelect>
                    <div class="conversation-inline">
                      <ElSwitch
                        v-model="command.enabled"
                        aria-label="启用命令"
                        active-text="启用"
                      />
                      <ElButton
                        text
                        type="danger"
                        @click="draft.commands.splice(index, 1)"
                        >删除</ElButton
                      >
                    </div>
                  </div>
                  <ElInput
                    v-model="command.template"
                    type="textarea"
                    maxlength="4000"
                    aria-label="命令正文或任务"
                    placeholder="填写固定回复正文，或交给模型的任务说明"
                  />
                  <template v-if="command.action === 'rag'">
                    <ElCheckbox
                      :model-value="command.libraries === null"
                      @change="command.libraries = $event ? null : []"
                      >继承该会话可用知识库</ElCheckbox
                    >
                    <ElSelect
                      v-if="command.libraries !== null"
                      v-model="command.libraries"
                      multiple
                      :teleported="false"
                      aria-label="命令知识库"
                      placeholder="进一步限制此命令可使用的知识库"
                    >
                      <ElOption
                        v-for="lib in libraries"
                        :key="lib.id"
                        :value="lib.id"
                        :label="lib.name"
                      />
                    </ElSelect>
                  </template>
                </div>
              </section>

              <section
                v-if="kind === 'group'"
                class="conversation-subsection"
                aria-label="群成员档案"
              >
                <h3>群成员档案</h3>
                <p class="conversation-help">
                  只在该成员于本群发言时生效，不影响私聊或其他群。
                </p>
                <div class="conversation-inline">
                  <ElSelect
                    v-model="memberId"
                    filterable
                    remote
                    allow-create
                    default-first-option
                    :remote-method="searchMembers"
                    :loading="memberLoading"
                    :teleported="false"
                    aria-label="查找群成员"
                    placeholder="搜索群成员或输入成员微信 ID"
                    @visible-change="$event && searchMembers('')"
                  >
                    <ElOption
                      v-for="member in memberOptions"
                      :key="member.id"
                      :value="member.id"
                      :label="`${member.name} · ${member.id}`"
                    />
                  </ElSelect>
                  <ElButton
                    :disabled="
                      !memberId.trim() ||
                      draft.members.some((x) => x.senderId === memberId.trim())
                    "
                    @click="addMember"
                    >添加成员档案</ElButton
                  >
                </div>
                <p v-if="memberError" class="conversation-help">
                  无法查询群成员，仍可输入已知的成员微信 ID。
                </p>
                <div
                  v-for="(member, index) in draft.members"
                  :key="member.senderId"
                  class="conversation-detail"
                >
                  <div class="conversation-toolbar">
                    <strong>{{ member.senderId }}</strong>
                    <ElButton
                      text
                      type="danger"
                      @click="draft.members.splice(index, 1)"
                      >删除成员档案</ElButton
                    >
                  </div>
                  <ElInput
                    v-model="member.supplement"
                    type="textarea"
                    maxlength="4000"
                    placeholder="例如：这位成员喜欢简短回复。仅本人在本群发言时使用"
                    :aria-label="`${member.senderId}的人设补充`"
                  />
                  <MemberProfileFields v-model="member.profile" />
                </div>
              </section>
              <div class="conversation-footer">
                <ElButton
                  :disabled="writing || !!toggling"
                  @click="open(item.id)"
                  >收起</ElButton
                >
                <ElButton
                  class="wx-primary"
                  type="primary"
                  :disabled="!dirty || !!toggling"
                  :loading="writing"
                  @click="save"
                  >保存当前配置</ElButton
                >
              </div>
            </ElForm>
          </div>
        </li>
      </ul>
      <div v-if="cursor" class="conversation-footer">
        <ElButton :loading="catalogLoading" @click="loadCatalog(true)"
          >加载更多{{ noun }}</ElButton
        >
      </div>
    </ElCard>
  </section>
</template>

<style scoped>
.conversation-page,
.conversation-editor,
.conversation-detail {
  display: grid;
  gap: 12px;
}
.conversation-toolbar,
.conversation-search,
.conversation-inline,
.conversation-row,
.conversation-switch,
.conversation-footer,
.conversation-inherited {
  display: flex;
  align-items: center;
  gap: 10px;
}
.conversation-toolbar,
.conversation-row {
  justify-content: space-between;
}
.conversation-toolbar,
.conversation-inherited {
  flex-wrap: wrap;
}
.conversation-search {
  flex: 1 1 250px;
  max-width: 420px;
}
.conversation-help,
.conversation-name small,
.conversation-switch small {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.conversation-help {
  margin-block: 10px;
}
.conversation-list {
  list-style: none;
  padding: 0;
  margin: 12px 0 0;
}
.conversation-item {
  border-top: 1px solid var(--line);
}
.conversation-row {
  padding-inline-end: 8px;
}
.conversation-trigger {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 8px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: start;
  cursor: pointer;
}
.conversation-trigger:hover:not(:disabled),
.conversation-trigger[aria-expanded='true'] {
  background: var(--soft);
}
.conversation-trigger:focus-visible {
  outline: 2px solid var(--el-color-primary);
}
.conversation-trigger:disabled {
  cursor: default;
}
.conversation-chevron {
  flex: none;
  transform: rotate(180deg);
}
[aria-expanded='true'] .conversation-chevron {
  transform: rotate(-90deg);
}
.conversation-name {
  min-width: 0;
  display: grid;
  gap: 3px;
}
.conversation-name > * {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.conversation-switch {
  flex-shrink: 0;
}
.conversation-editor {
  padding: 16px;
  margin: 4px 0 12px;
  background: var(--soft);
  border-radius: 8px;
  min-width: 0;
}
.conversation-editor :is(h2, h3) {
  margin: 0;
  font-size: 15px;
}
.conversation-fields {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 185px), 1fr));
}
.conversation-editor :deep(.el-select) {
  width: 100%;
}
.conversation-subsection {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}
.conversation-detail {
  padding: 12px;
  margin-top: 8px;
  border: 1px solid var(--line);
  background: var(--surface);
  border-radius: 6px;
}
.conversation-footer {
  justify-content: flex-end;
  margin-top: 14px;
}
.conversation-page :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
