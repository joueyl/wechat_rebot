import {
  computed,
  inject,
  onMounted,
  onUnmounted,
  provide,
  ref,
  type InjectionKey,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  addWorkspaceTask,
  deleteWorkspaceTask,
  getWorkspace,
  getWorkspaceAnalytics,
  removeWorkspaceAccount,
  setWorkspaceNote,
  updateWorkspaceTask,
  type WorkspaceAnalytics,
  type WorkspaceTask,
  type TaskSchedule,
} from '../../api/admin/workspace';
import { HttpError } from '../../api/request';
import { type WxAccount, wxRequestMessage } from '../../api/wx/accounts';

import { wxAccountName, wxAccountStatus } from './account-status';

interface WorkspaceActions {
  detail: () => void;
  scan: () => void;
  removed: () => void;
}

function createWorkspaceState(
  props: Readonly<{ account: WxAccount }>,
  actions: WorkspaceActions,
) {
  const route = useRoute();
  const router = useRouter();
  const account = computed(() => props.account);
  const showDetails = actions.detail;
  const showScan = actions.scan;
  const tabs = [
    {
      id: 'overview',
      label: '工作台',
      icon: 'monitor',
      intro: '查看当前账号所有私聊和群聊的新消息、连接状态与待办。',
    },
    {
      id: 'tasks',
      label: '待办事项',
      icon: 'check',
      intro: '管理当前微信账号的待办，完成后也可撤销。',
    },
    {
      id: 'analytics',
      label: '数据分析',
      icon: 'chart',
      intro: '查看当前账号已保存的消息统计，不显示消息正文。',
    },
    {
      id: 'settings',
      label: '账号设置',
      icon: 'settings',
      intro: '管理当前账号的资料、备注及登录状态。',
    },
    {
      id: 'contacts',
      label: '联系人',
      icon: 'contact',
      intro: '查看私聊联系人，逐个控制自动回复并配置人设和命令。',
    },
    {
      id: 'groups',
      label: '群组',
      icon: 'accounts',
      intro: '查看微信会话群，管理群组规则和群内成员补充说明。',
    },
    {
      id: 'personas',
      label: '人设',
      icon: 'persona',
      intro: '管理可供账号、联系人和群组复用的人设。',
    },
    {
      id: 'knowledge',
      label: '知识库',
      icon: 'book',
      intro: '管理资料、检索范围和向量索引。',
    },
    {
      id: 'providers',
      label: '模型提供商',
      icon: 'link',
      intro:
        '配置所有微信账号共用的服务商密钥，再到回复设置选择各场景使用的提供商。',
    },
    {
      id: 'embeddings',
      label: '向量化提供商',
      icon: 'link',
      intro: '查看向量化模型及能力，使用固定样例检测远程接口。',
    },
    {
      id: 'rag',
      label: 'RAG 记忆管理',
      icon: 'book',
      intro: '按会话管理聊天历史索引，并测试回复前能检索到的消息。',
    },
    {
      id: 'bot',
      label: '回复设置',
      icon: 'brand',
      intro: '设置账号默认规则、命令与场景提供商，并查看调试结果和执行记录。',
    },
  ] as const;
  type Tab = (typeof tabs)[number]['id'];
  const tab = computed<Tab>(
    () =>
      tabs.find(({ id }) => route.name === `account-${id}`)?.id ?? 'overview',
  );
  const activeTab = computed(
    () => tabs.find(({ id }) => id === tab.value) ?? tabs[0],
  );
  const name = computed(() => wxAccountName(props.account));
  const status = computed(() => wxAccountStatus(props.account));
  const note = ref('');
  const noteDraft = ref('');
  const tasks = ref<WorkspaceTask[]>([]);
  const pending = computed(() => tasks.value.filter((task) => !task.completed));
  const filter = ref<'all' | 'open' | 'done'>('all');
  const taskTitle = ref('');
  const taskPage = ref(1);
  const taskPageSize = 8;
  const filteredTasks = computed(() =>
    tasks.value.filter(
      (task) =>
        filter.value === 'all' || task.completed === (filter.value === 'done'),
    ),
  );
  const visibleTasks = computed(() =>
    filteredTasks.value.slice(
      (taskPage.value - 1) * taskPageSize,
      taskPage.value * taskPageSize,
    ),
  );
  const fetching = ref(false);
  const loaded = ref(false);
  const writing = ref(false);
  let refreshing = false;
  let changes = 0;
  const error = ref('');
  const feedback = ref('');
  const removeOpen = ref(false);
  const removeInput = ref('');
  const removeError = ref('');
  const requests = new AbortController();

  const days = ref<7 | 30>(7);
  const stats = ref<WorkspaceAnalytics>();
  const summary = ref<WorkspaceAnalytics>();
  const statsError = ref('');
  const analyzing = ref(false);
  let analysisRequest: AbortController | undefined;
  const chartMax = computed(() =>
    Math.max(
      1,
      ...(stats.value?.series.map((day) => Math.max(day.received, day.sent)) ??
        []),
    ),
  );
  const metrics = computed(() => {
    if (tab.value === 'overview') {
      return [
        {
          label: '连接状态',
          value: status.value.text,
          caption: '当前微信账号',
          icon: 'accounts',
        },
        {
          label: '待处理事项',
          value: loaded.value ? pending.value.length : '—',
          caption: '仅统计当前账号',
          icon: 'check',
        },
        {
          label: '近 7 天收到的消息',
          value: summary.value
            ? `${summary.value.partial ? '≥ ' : ''}${summary.value.received}`
            : '—',
          caption: summary.value
            ? '已保存的本地消息'
            : analyzing.value
              ? '正在读取消息统计'
              : '当前无可用统计',
          icon: 'chart',
        },
      ] as const;
    }
    if (tab.value === 'tasks') {
      return [
        {
          label: '全部待办',
          value: loaded.value ? tasks.value.length : '—',
          caption: '当前账号的事项总数',
          icon: null,
        },
        {
          label: '待处理',
          value: loaded.value ? pending.value.length : '—',
          caption: '尚未完成的事项',
          icon: null,
        },
        {
          label: '已完成',
          value: loaded.value ? tasks.value.length - pending.value.length : '—',
          caption: '可重新标记为待处理',
          icon: null,
        },
      ] as const;
    }
    if (tab.value === 'analytics') {
      return [
        {
          label: '接收消息',
          value: stats.value?.received ?? '—',
          caption: `近 ${days.value} 天`,
          icon: null,
        },
        {
          label: '发送消息',
          value: stats.value?.sent ?? '—',
          caption: `近 ${days.value} 天`,
          icon: null,
        },
        {
          label: '活跃会话',
          value: stats.value?.activeChats ?? '—',
          caption: '按会话去重',
          icon: null,
        },
      ] as const;
    }
    return [];
  });

  function errorText(reason: unknown, fallback: string) {
    if (reason instanceof HttpError && reason.code) {
      const messages: Record<string, string> = {
        task_offline: '请先登录当前微信账号。',
        task_disabled: '请先开启服务端 BOT_LIVE、账号自动回复和目标会话回复。',
        task_target: '无法核实目标会话或群成员，请重新选择。',
        task_time: '请选择未来的北京时间，或填写 1 至 525600 的整数分钟。',
        task_invalid: '请检查待办名称和触发项，不能包含换行。',
      };
      if (messages[reason.code]) return messages[reason.code];
    }
    if (reason instanceof HttpError && reason.status === 401)
      return '管理员会话已失效，请重新登录后台。';
    if (
      reason instanceof HttpError &&
      reason.code === 'account_still_signed_in'
    )
      return '请先在账号详情中退出微信，再移除账号。';
    return wxRequestMessage(reason, fallback);
  }

  async function loadWorkspace() {
    if (fetching.value || writing.value) return;
    changes++;
    fetching.value = true;
    error.value = '';
    try {
      const data = await getWorkspace(props.account.id, requests.signal);
      tasks.value = data.tasks;
      note.value = noteDraft.value = data.note;
      loaded.value = true;
    } catch (reason) {
      if (!requests.signal.aborted)
        error.value = errorText(reason, '无法加载待办和备注，请重试。');
    } finally {
      fetching.value = false;
    }
  }

  async function loadAnalytics(period = days.value) {
    analysisRequest?.abort();
    const current = new AbortController();
    analysisRequest = current;
    analyzing.value = true;
    statsError.value = '';
    stats.value = undefined;
    try {
      const result = await getWorkspaceAnalytics(
        props.account.id,
        period,
        current.signal,
      );
      if (!current.signal.aborted) {
        stats.value = result;
        if (period === 7) summary.value = result;
      }
    } catch (reason) {
      if (!current.signal.aborted)
        statsError.value = errorText(reason, '无法读取本地消息统计，请重试。');
    } finally {
      if (!current.signal.aborted) analyzing.value = false;
    }
  }

  function selectTab(id: string) {
    const next = tabs.find((item) => item.id === id);
    if (next?.id === 'bot') {
      void router.push({
        name: 'account-bot',
        params: { accountId: props.account.id, section: 'rules' },
      });
    } else if (next)
      void router.push({
        name: `account-${next.id}`,
        params: { accountId: props.account.id },
      });
  }

  function changePeriod(period: 7 | 30) {
    if (period === days.value && (analyzing.value || stats.value)) return;
    days.value = period;
    void loadAnalytics(period);
  }

  function changeFilter(value: typeof filter.value) {
    filter.value = value;
    taskPage.value = 1;
  }

  function showTasks() {
    changeFilter('all');
    selectTab('tasks');
  }

  async function mutate(action: () => Promise<void>, failure: string) {
    if (writing.value || !loaded.value || fetching.value) return;
    changes++;
    writing.value = true;
    feedback.value = '';
    error.value = '';
    try {
      await action();
      taskPage.value = Math.min(
        taskPage.value,
        Math.max(1, Math.ceil(filteredTasks.value.length / taskPageSize)),
      );
    } catch (reason) {
      if (!requests.signal.aborted) {
        error.value = errorText(reason, failure);
      }
    } finally {
      writing.value = false;
    }
  }

  async function createTask(reminder?: TaskSchedule) {
    const title = taskTitle.value.trim();
    if (!title) return;
    let created = false;
    await mutate(
      async () => {
        const task = await addWorkspaceTask(
          props.account.id,
          title,
          requests.signal,
          reminder,
        );
        tasks.value = [task, ...tasks.value];
        taskTitle.value = '';
        created = true;
        changeFilter('open');
      },
      reminder
        ? '未确认创建结果，请先检查待办清单，避免重复通知。'
        : '无法添加待办。每个账号最多保存 200 条待办。',
    );
    return created;
  }

  async function refreshTasks() {
    if (refreshing || !loaded.value || fetching.value || writing.value) return;
    const version = changes;
    refreshing = true;
    try {
      const data = await getWorkspace(props.account.id, requests.signal);
      if (version === changes && !writing.value && !fetching.value) {
        tasks.value = data.tasks;
        taskPage.value = Math.min(
          taskPage.value,
          Math.max(1, Math.ceil(filteredTasks.value.length / taskPageSize)),
        );
      }
    } catch {
      // Keep the last successful list during a temporary disconnect.
    } finally {
      refreshing = false;
    }
  }

  function toggleTask(task: WorkspaceTask) {
    void mutate(async () => {
      const completed = !task.completed;
      await updateWorkspaceTask(
        props.account.id,
        task.id,
        completed,
        requests.signal,
      );
      tasks.value = tasks.value.map((item) =>
        item.id === task.id ? { ...item, completed } : item,
      );
      if (completed && task.reminder) {
        if (task.reminder.delivery === 'pending')
          task.reminder.delivery = 'cancelled';
        if (task.reminder.notice === 'pending')
          task.reminder.notice = 'cancelled';
      }
    }, '无法更新待办，请重试。');
  }

  function deleteTask(task: WorkspaceTask) {
    void mutate(async () => {
      await deleteWorkspaceTask(props.account.id, task.id, requests.signal);
      tasks.value = tasks.value.filter((item) => item.id !== task.id);
    }, '无法删除待办，请重试。');
  }

  function saveNote() {
    void mutate(async () => {
      note.value = await setWorkspaceNote(
        props.account.id,
        noteDraft.value,
        requests.signal,
      );
      noteDraft.value = note.value;
      feedback.value = '备注已保存。';
    }, '备注保存失败。');
  }

  function openRemove() {
    removeInput.value = '';
    removeError.value = '';
    removeOpen.value = true;
  }

  async function remove() {
    if (
      removeInput.value !== props.account.id ||
      writing.value ||
      !loaded.value
    )
      return;
    writing.value = true;
    removeError.value = '';
    try {
      await removeWorkspaceAccount(props.account.id, requests.signal);
      actions.removed();
    } catch (reason) {
      if (!requests.signal.aborted)
        removeError.value = errorText(
          reason,
          '无法移除账号，请刷新账号状态后重试。',
        );
    } finally {
      writing.value = false;
    }
  }

  onMounted(() => {
    void loadWorkspace();
    void loadAnalytics();
  });
  onUnmounted(() => {
    requests.abort();
    analysisRequest?.abort();
  });

  return {
    tabs,
    tab,
    activeTab,
    name,
    status,
    account,
    note,
    noteDraft,
    pending,
    filter,
    taskTitle,
    taskPage,
    taskPageSize,
    filteredTasks,
    visibleTasks,
    fetching,
    loaded,
    writing,
    error,
    feedback,
    removeOpen,
    removeInput,
    removeError,
    days,
    stats,
    statsError,
    analyzing,
    chartMax,
    metrics,
    loadWorkspace,
    loadAnalytics,
    selectTab,
    changePeriod,
    changeFilter,
    showTasks,
    createTask,
    refreshTasks,
    toggleTask,
    deleteTask,
    saveNote,
    openRemove,
    remove,
    showDetails,
    showScan,
  };
}

const workspaceKey: InjectionKey<ReturnType<typeof createWorkspaceState>> =
  Symbol('workspace');

export function provideWorkspace(
  props: Readonly<{ account: WxAccount }>,
  actions: WorkspaceActions,
) {
  const state = createWorkspaceState(props, actions);
  provide(workspaceKey, state);
  return state;
}

export function useWorkspace() {
  const state = inject(workspaceKey);
  if (!state) throw new Error('Missing workspace layout.');
  return state;
}
