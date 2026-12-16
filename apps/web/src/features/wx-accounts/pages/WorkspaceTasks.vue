<script setup lang="ts">
import {
  ElButton,
  ElCard,
  ElCheckbox,
  ElEmpty,
  ElInput,
  ElPagination,
  ElTag,
} from 'element-plus';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import TaskRecipient from './TaskRecipient.vue';
import { useWorkspace } from '../workspace-context';
import 'element-plus/es/components/checkbox/style/css';
import 'element-plus/es/components/pagination/style/css';
const {
  filter,
  changeFilter,
  createTask,
  refreshTasks,
  taskTitle,
  loaded,
  writing,
  visibleTasks,
  toggleTask,
  deleteTask,
  fetching,
  filteredTasks,
  taskPageSize,
  taskPage,
} = useWorkspace();
const mode = ref<'local' | 'group' | 'direct'>('local');
const target = ref('');
const member = ref('');
const trigger = ref('');
const relative = ref(true);
const minutes = ref(10);
const time = ref('');
const feedback = ref('');
const scheduled = computed(() => mode.value !== 'local');
const valid = computed(
  () =>
    !!taskTitle.value.trim() &&
    (!scheduled.value ||
      (!!target.value &&
        (relative.value
          ? Number.isInteger(minutes.value) &&
            minutes.value > 0 &&
            minutes.value <= 525600
          : !!time.value))),
);
watch(mode, () => {
  target.value = '';
});
watch(target, () => {
  member.value = '';
});

const states: Record<string, string> = {
  pending: '等待发送',
  submitted: '已提交',
  sent: '已发送',
  send_failed: '发送失败',
  send_unknown: '回执未知',
  cancelled: '已取消',
  blocked: '目标或权限不可用',
  expired: '已过期',
};
const formatTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});
async function submit() {
  if (!valid.value) return;
  feedback.value = '';
  const ok = await createTask(
    mode.value === 'local'
      ? undefined
      : {
          kind: mode.value,
          thread: target.value,
          member:
            mode.value === 'group' && member.value ? member.value : undefined,
          trigger: trigger.value.trim() || undefined,
          ...(relative.value
            ? { minutes: minutes.value }
            : { time: time.value }),
        },
  );
  if (ok) {
    feedback.value = scheduled.value
      ? '已保存，请在下方查看通知状态。'
      : '已添加待办。';
    trigger.value = '';
    time.value = '';
    mode.value = 'local';
  }
}

let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  void refreshTasks();
  timer = setInterval(() => {
    if (!document.hidden) void refreshTasks();
  }, 5000);
});
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <ElCard shadow="never">
    <header class="wx-workspace-card-head">
      <h2>待办清单</h2>
      <div class="wx-workspace-actions" aria-label="待办筛选">
        <ElButton
          v-for="item in [
            ['all', '全部'],
            ['open', '待处理'],
            ['done', '已完成'],
          ] as const"
          :key="item[0]"
          :aria-pressed="filter === item[0]"
          :type="filter === item[0] ? 'primary' : 'default'"
          plain
          @click="changeFilter(item[0])"
          >{{ item[1] }}</ElButton
        >
      </div>
    </header>
    <form class="task-editor" @submit.prevent="submit">
      <div class="task-modes" aria-label="待办类型">
        <ElButton
          v-for="item in [
            ['local', '普通待办'],
            ['group', '群组提醒'],
            ['direct', '联系人提醒'],
          ] as const"
          :key="item[0]"
          :type="mode === item[0] ? 'primary' : 'default'"
          plain
          :aria-pressed="mode === item[0]"
          :disabled="writing"
          @click="mode = item[0]"
          >{{ item[1] }}</ElButton
        >
      </div>
      <ElInput
        v-model="taskTitle"
        maxlength="120"
        placeholder="待办名称，例如：喝水"
        aria-label="待办事项标题"
        :disabled="!loaded || writing"
      />
      <template v-if="mode !== 'local'">
        <div class="task-grid">
          <TaskRecipient
            v-model="target"
            :kind="mode"
            :placeholder="
              mode === 'group' ? '搜索并选择群组' : '搜索并选择联系人'
            "
            :disabled="writing"
          />
          <TaskRecipient
            v-if="mode === 'group' && target"
            v-model="member"
            kind="member"
            :group="target"
            placeholder="选择提醒人（可选，不选则只发群消息）"
            :disabled="writing"
          />
        </div>
        <div class="task-timing">
          <ElButton
            :disabled="writing"
            plain
            :type="relative ? 'primary' : 'default'"
            @click="relative = true"
            >倒计时</ElButton
          >
          <ElButton
            :disabled="writing"
            plain
            :type="!relative ? 'primary' : 'default'"
            @click="relative = false"
            >指定时间</ElButton
          >
          <label v-if="relative"
            ><input
              v-model.number="minutes"
              type="number"
              min="1"
              max="525600"
              step="1"
              required
              :disabled="writing"
              aria-label="多少分钟后"
            />
            分钟后</label
          >
          <label v-else
            ><input
              v-model="time"
              type="datetime-local"
              required
              :disabled="writing"
              aria-label="触发时间（北京时间）"
            />
            北京时间</label
          >
        </div>
        <ElInput
          v-model="trigger"
          :disabled="writing"
          maxlength="240"
          placeholder="触发项，例如：喝一杯温水（留空使用待办名称）"
          aria-label="触发项"
        />
        <p>
          创建后立即向所选会话发送确认，到点再提醒一次。完成或删除待办会取消未发送的提醒。
        </p>
      </template>
      <div class="task-footer">
        <span role="status">{{
          feedback || '群内示例：@机器人 10分钟后提醒我喝水'
        }}</span>
        <ElButton
          native-type="submit"
          class="wx-primary"
          type="primary"
          :disabled="!loaded || fetching || !valid"
          :loading="writing"
          >{{ scheduled ? '创建并通知' : '添加待办' }}</ElButton
        >
      </div>
    </form>
    <ul v-if="visibleTasks.length" class="wx-workspace-task-list">
      <li v-for="task in visibleTasks" :key="task.id">
        <div>
          <ElCheckbox
            :model-value="task.completed"
            :disabled="writing"
            @change="toggleTask(task)"
            >{{ task.title }}</ElCheckbox
          >
          <div v-if="task.reminder" class="task-meta">
            <div>
              {{ task.reminder.source === 'chat' ? '群内创建' : '后台创建' }} ·
              {{ task.reminder.name
              }}<template v-if="task.reminder.memberName">
                · {{ task.reminder.memberName }}</template
              >
            </div>
            <div>
              {{ formatTime.format(task.reminder.at) }} 北京时间 ·
              {{ task.reminder.trigger }}
            </div>
            <div>
              <template v-if="task.reminder.notice"
                >创建通知：{{ states[task.reminder.notice] }} · </template
              >到点提醒：{{ states[task.reminder.delivery] }}
            </div>
          </div>
        </div>
        <ElTag size="small" :type="task.completed ? 'success' : 'warning'">{{
          task.completed ? '已完成' : '待处理'
        }}</ElTag>
        <ElButton
          text
          type="danger"
          :disabled="writing"
          :aria-label="`删除待办：${task.title}`"
          @click="deleteTask(task)"
          >删除</ElButton
        >
      </li>
    </ul>
    <ElEmpty
      v-else
      :image-size="64"
      :description="
        fetching ? '正在加载' : loaded ? '当前分类没有待办' : '待办尚未加载'
      "
    />
    <ElPagination
      v-if="filteredTasks.length > taskPageSize"
      v-model:current-page="taskPage"
      :page-size="taskPageSize"
      :total="filteredTasks.length"
      layout="prev, pager, next"
      :pager-count="5"
    />
  </ElCard>
</template>

<style scoped>
.task-editor {
  display: grid;
  gap: 12px;
  margin-bottom: 14px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--divider);
}
.task-modes,
.task-footer,
.task-timing,
.task-timing label {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.task-modes .el-button,
.task-timing .el-button {
  margin: 0;
}
.task-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr));
  gap: 10px;
}
.task-timing input {
  min-width: 0;
  max-width: 100%;
  height: 32px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  padding: 0 8px;
  color: inherit;
  background: var(--el-fill-color-blank);
}
.task-timing input[type='number'] {
  width: 100px;
}
.task-footer {
  justify-content: space-between;
}
.task-meta,
.task-footer span,
.task-editor p,
.task-timing label {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.7;
  margin: 0;
}
.task-meta {
  padding-left: 22px;
}
</style>
