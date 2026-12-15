<script setup lang="ts">
import { ElButton, ElCard, ElEmpty, ElTag } from 'element-plus';
import { useWorkspace } from '../workspace-context';
import WorkspaceInbox from './WorkspaceInbox.vue';

const {
  account,
  note,
  pending,
  status,
  showTasks,
  fetching,
  loaded,
  showDetails,
  selectTab,
} = useWorkspace();
</script>

<template>
  <div class="wx-workspace-split">
    <WorkspaceInbox />
    <div class="overview-side">
      <ElCard shadow="never">
        <header class="wx-workspace-card-head">
          <h2>待办事项</h2>
          <ElButton @click="showTasks">查看全部</ElButton>
        </header>
        <ul v-if="pending.length" class="wx-workspace-task-list">
          <li v-for="task in pending.slice(0, 4)" :key="task.id">
            <span>{{ task.title }}</span><ElTag size="small" type="warning"
              >待处理</ElTag
            >
          </li>
        </ul>
        <ElEmpty
          v-else
          :image-size="58"
          :description="
            fetching ? '正在加载' : loaded ? '暂无待处理事项' : '待办尚未加载'
          "
        />
      </ElCard>
      <ElCard shadow="never">
        <header class="wx-workspace-card-head"><h2>账号信息</h2></header>
        <dl class="wx-workspace-info">
          <dt>连接状态</dt>
          <dd>
            <ElTag :type="status.type" size="small">{{ status.text }}</ElTag>
          </dd>
          <dt>微信号</dt>
          <dd>{{ account.wechatId || '暂不可用' }}</dd>
          <dt>备注</dt>
          <dd>{{ note || (loaded ? '暂无备注' : '—') }}</dd>
        </dl>
        <div class="wx-workspace-actions">
          <ElButton @click="showDetails()">查看详情</ElButton
          ><ElButton @click="selectTab('settings')">账号设置</ElButton>
        </div>
      </ElCard>
    </div>
  </div>
</template>

<style scoped>
.overview-side {
  display: grid;
  gap: clamp(12px, 1.1vw, 20px);
  min-width: 0;
  align-content: start;
}
</style>
