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
import { useWorkspace } from '../workspace-context';
import 'element-plus/es/components/checkbox/style/css';
import 'element-plus/es/components/pagination/style/css';
const {
  filter,
  changeFilter,
  createTask,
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
    <form class="wx-workspace-create" @submit.prevent="createTask">
      <ElInput
        v-model="taskTitle"
        maxlength="120"
        placeholder="输入待办事项"
        aria-label="待办事项标题"
        :disabled="!loaded || writing"
      />
      <ElButton
        native-type="submit"
        class="wx-primary"
        type="primary"
        :disabled="!loaded || !taskTitle.trim()"
        :loading="writing"
        >添加待办</ElButton
      >
    </form>
    <ul v-if="visibleTasks.length" class="wx-workspace-task-list">
      <li v-for="task in visibleTasks" :key="task.id">
        <ElCheckbox
          :model-value="task.completed"
          :disabled="writing"
          @change="toggleTask(task)"
          >{{ task.title }}</ElCheckbox
        >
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
