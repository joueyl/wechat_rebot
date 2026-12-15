<script setup lang="ts">
import {
  ElAlert,
  ElButton,
  ElCard,
  ElDialog,
  ElInput,
  ElTag,
} from 'element-plus';
import { useWorkspace } from '../workspace-context';
import WxAccountAvatar from '../WxAccountAvatar.vue';
const {
  account,
  name,
  status,
  showDetails,
  showScan,
  noteDraft,
  note,
  writing,
  loaded,
  saveNote,
  feedback,
  openRemove,
  removeOpen,
  removeInput,
  removeError,
  remove,
} = useWorkspace();
</script>

<template>
  <ElCard shadow="never" class="wx-workspace-settings">
    <WxAccountAvatar
      :account-id="account.id"
      :name="name"
      :enabled="account.authenticated && !!account.wechatId"
    />
    <div>
      <h2>{{ name }}</h2>
      <p>{{ account.wechatId || account.alias || account.id }}</p>
      <ElTag :type="status.type">{{ status.text }}</ElTag>
    </div>
    <div class="wx-workspace-actions">
      <ElButton @click="showDetails()">查看详情</ElButton>
      <ElButton class="wx-primary" type="primary" @click="showScan()"
        >重新扫码</ElButton
      >
    </div>
  </ElCard>
  <div class="wx-workspace-split">
    <ElCard shadow="never">
      <header class="wx-workspace-card-head"><h2>账号备注</h2></header>
      <ElInput
        v-model="noteDraft"
        type="textarea"
        :rows="3"
        maxlength="500"
        show-word-limit
        aria-label="账号备注"
        :disabled="writing || !loaded"
      />
      <div class="wx-workspace-actions">
        <ElButton
          class="wx-primary"
          type="primary"
          :disabled="!loaded || noteDraft.trim() === note"
          :loading="writing"
          @click="saveNote"
          >保存备注</ElButton
        ><span v-if="feedback" role="status">{{ feedback }}</span>
      </div>
    </ElCard>
    <ElCard shadow="never">
      <header class="wx-workspace-card-head"><h2>账号操作</h2></header>
      <p>
        {{
          account.authenticated
            ? '请先在账号详情中退出微信，再移除账号。'
            : '移除当前账号会清除它的工作台待办与备注，但保留微信本地文件。'
        }}
      </p>
      <div class="wx-workspace-actions">
        <ElButton
          type="danger"
          plain
          :disabled="account.authenticated || !loaded || writing"
          @click="openRemove"
          >移除账号</ElButton
        >
      </div>
    </ElCard>
  </div>
  <ElDialog
    v-model="removeOpen"
    title="移除微信账号"
    width="min(480px, calc(100vw - 32px))"
    align-center
    :show-close="!writing"
    :close-on-click-modal="false"
    :close-on-press-escape="!writing"
  >
    <p>
      将移除账号并清除其待办和备注。请输入账号 ID
      <strong>{{ account.id }}</strong> 确认。
    </p>
    <ElInput
      v-model="removeInput"
      aria-label="确认移除账号 ID"
      :disabled="writing"
    />
    <ElAlert
      v-if="removeError"
      :title="removeError"
      type="warning"
      :closable="false"
    />
    <template #footer
      ><ElButton :disabled="writing" @click="removeOpen = false">取消</ElButton
      ><ElButton
        type="danger"
        :loading="writing"
        :disabled="removeInput !== account.id"
        @click="remove"
        >确认移除</ElButton
      ></template
    >
  </ElDialog>
</template>
