<script setup lang="ts">
import {
  ElAlert,
  ElButton,
  ElCard,
  ElEmpty,
  ElPagination,
  ElSkeleton,
  ElTag,
} from 'element-plus';
import 'element-plus/es/components/avatar/style/css';
import 'element-plus/es/components/card/style/css';
import 'element-plus/es/components/empty/style/css';
import 'element-plus/es/components/pagination/style/css';
import 'element-plus/es/components/skeleton/style/css';
import { RouterLink } from 'vue-router';
import LoginIcon from '../admin-login/LoginIcon.vue';
import {
  wxAccountName as accountName,
  wxAccountStatus as status,
} from './account-status';
import { useAccounts } from './accounts-context';
import WxAccountAvatar from './WxAccountAvatar.vue';

const {
  accounts,
  loading,
  errorMessage,
  page,
  pageSize,
  pageCount,
  visibleAccounts,
  highlighted,
  colorFor,
  refresh,
  openScan,
} = useAccounts();
</script>

<template>
  <main class="wx-account-list" aria-labelledby="wx-accounts-title">
    <p class="wx-account-breadcrumb">工作台 / 微信账号</p>
    <div class="wx-account-heading">
      <div>
        <h1 id="wx-accounts-title">微信账号</h1>
        <p>选择一个账号，进入对应的账号工作台。</p>
      </div>
      <ElButton
        class="wx-primary add-account"
        type="primary"
        @click="openScan()"
      >
        <LoginIcon name="plus" :size="20" />添加账号
      </ElButton>
    </div>

    <section
      class="wx-account-results"
      aria-labelledby="wx-account-list-heading"
      :aria-busy="loading"
    >
      <div class="wx-account-toolbar">
        <h2 id="wx-account-list-heading">
          账号列表<span v-if="!loading || accounts.length">
            · 共 {{ accounts.length }} 个账号</span
          >
        </h2>
        <ElButton :loading="loading" @click="refresh()">刷新列表</ElButton>
      </div>
      <ElSkeleton
        v-if="loading && !accounts.length"
        animated
        :rows="4"
        class="wx-empty-accounts"
      />
      <ElEmpty
        v-else-if="!accounts.length"
        class="wx-empty-accounts"
        :description="errorMessage ? '账号列表加载失败' : '还没有微信账号'"
      >
        <p>
          {{ errorMessage || '添加第一个微信账号后，即可在这里选择并管理。' }}
        </p>
        <ElButton
          v-if="errorMessage"
          class="wx-primary"
          type="primary"
          @click="refresh()"
          >重试</ElButton
        >
        <ElButton v-else class="wx-primary" type="primary" @click="openScan()"
          >添加账号</ElButton
        >
      </ElEmpty>
      <template v-else>
        <ElAlert
          v-if="errorMessage"
          class="wx-list-alert"
          :title="errorMessage"
          type="warning"
          :closable="false"
          show-icon
        />
        <div class="wx-account-grid">
          <ElCard
            v-for="account in visibleAccounts"
            :key="account.id"
            shadow="never"
            class="wx-account-card"
            :class="{ 'is-highlighted': highlighted === account.id }"
          >
            <RouterLink
              class="wx-account-target"
              :aria-label="`管理微信账号 ${accountName(account)}，${status(account).text}`"
              :to="{
                name: 'account-overview',
                params: { accountId: account.id },
              }"
            >
              <WxAccountAvatar
                :account-id="account.id"
                :name="accountName(account)"
                :enabled="account.authenticated && !!account.wechatId"
                :data-tone="colorFor(account.id)"
              />
              <strong>{{ accountName(account) }}</strong>
              <span
                class="wx-card-account-id"
                :title="account.wechatId ?? undefined"
                >{{
                  account.wechatId ||
                  (account.authenticated
                    ? '微信号暂不可用'
                    : '扫码后显示微信号')
                }}</span
              >
              <ElTag :type="status(account).type" size="small">{{
                status(account).text
              }}</ElTag>
              <span class="wx-account-action"
                >管理此账号 <span aria-hidden="true">›</span></span
              >
            </RouterLink>
          </ElCard>
        </div>
        <div class="wx-pagination">
          <p>第 {{ page }} / {{ pageCount }} 页 · 每页 {{ pageSize }} 个账号</p>
          <ElPagination
            v-model:current-page="page"
            :page-size="pageSize"
            :total="accounts.length"
            layout="prev, pager, next"
            :pager-count="5"
            background
          />
        </div>
      </template>
    </section>
  </main>
</template>
