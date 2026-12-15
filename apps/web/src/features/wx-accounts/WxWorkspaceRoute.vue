<script setup lang="ts">
import { ElAlert, ElButton, ElEmpty } from 'element-plus';
import 'element-plus/es/components/empty/style/css';
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useAccounts } from './accounts-context';
import WxAccountWorkspace from './WxAccountWorkspace.vue';

const route = useRoute();
const {
  accounts,
  loading,
  errorMessage,
  refresh,
  openDetails,
  openScan,
  workspaceRemoved,
} = useAccounts();
const account = computed(() =>
  accounts.value.find(({ id }) => id === route.params.accountId),
);
</script>

<template>
  <WxAccountWorkspace
    v-if="account"
    :key="account.id"
    :account="account"
    @detail="openDetails(account)"
    @scan="openScan(account)"
    @removed="workspaceRemoved(account.id)"
  />
  <main v-else class="wx-account-list" :aria-busy="loading">
    <ElEmpty
      :description="
        loading
          ? '正在读取微信账号…'
          : errorMessage
            ? '无法加载账号'
            : '未找到该微信账号'
      "
    >
      <ElAlert
        v-if="errorMessage"
        :title="errorMessage"
        type="warning"
        :closable="false"
        show-icon
      />
      <ElButton v-if="errorMessage" @click="refresh()">重试</ElButton>
      <RouterLink :to="{ name: 'accounts' }">返回账号列表</RouterLink>
    </ElEmpty>
  </main>
</template>
