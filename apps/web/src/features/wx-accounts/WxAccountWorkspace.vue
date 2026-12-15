<script setup lang="ts">
import {
  ElAlert,
  ElButton,
  ElCard,
  ElMenu,
  ElMenuItem,
  ElTag,
} from 'element-plus';
import 'element-plus/es/components/card/style/css';
import 'element-plus/es/components/empty/style/css';
import 'element-plus/es/components/menu/style/css';
import 'element-plus/es/components/menu-item/style/css';
import { RouterView, useRouter } from 'vue-router';
import type { WxAccount } from '../../api/wx/accounts';
import LoginIcon from '../admin-login/LoginIcon.vue';
import WxAccountAvatar from './WxAccountAvatar.vue';
import { provideWorkspace } from './workspace-context';

const props = defineProps<{ account: WxAccount }>();
const emit = defineEmits<{ detail: []; scan: []; removed: [] }>();
const router = useRouter();
const {
  tabs,
  tab,
  activeTab,
  name,
  status,
  writing,
  pending,
  days,
  changePeriod,
  selectTab,
  error,
  loaded,
  fetching,
  loadWorkspace,
  metrics,
} = provideWorkspace(props, {
  detail: () => emit('detail'),
  scan: () => emit('scan'),
  removed: () => emit('removed'),
});
</script>

<template>
  <section class="wx-workspace">
    <aside class="wx-workspace-sidebar" aria-label="账号后台导航">
      <ElButton
        class="wx-workspace-back"
        :disabled="writing"
        @click="router.push({ name: 'accounts' })"
      >
        <LoginIcon name="back" />返回账号列表
      </ElButton>
      <p class="wx-workspace-caption">当前账号</p>
      <div class="wx-workspace-current">
        <WxAccountAvatar
          :account-id="account.id"
          :name="name"
          :enabled="account.authenticated && !!account.wechatId"
        />
        <div>
          <strong>{{ name }}</strong>
          <small>{{ account.wechatId || account.alias || account.id }}</small>
          <ElTag :type="status.type" size="small">{{ status.text }}</ElTag>
        </div>
      </div>
      <p class="wx-workspace-caption">账号后台</p>
      <ElMenu
        class="wx-workspace-menu"
        :default-active="tab"
        @select="selectTab"
      >
        <ElMenuItem
          v-for="item in tabs"
          :key="item.id"
          :index="item.id"
          :aria-current="tab === item.id ? 'page' : undefined"
        >
          <LoginIcon :name="item.icon" /><span>{{ item.label }}</span>
          <small v-if="item.id === 'tasks' && pending.length">{{
            pending.length
          }}</small>
        </ElMenuItem>
      </ElMenu>
      <p class="wx-workspace-sidebar-note">数据仅归属当前账号</p>
    </aside>

    <main class="wx-workspace-main" aria-labelledby="workspace-title">
      <p class="wx-workspace-path">
        微信账号 / {{ name }} / {{ activeTab.label }}
      </p>
      <header class="wx-workspace-heading">
        <div>
          <h1 id="workspace-title">{{ activeTab.label }}</h1>
          <p>{{ activeTab.intro }}</p>
        </div>
        <div v-if="tab === 'analytics'" class="wx-workspace-actions">
          <ElButton
            v-for="period in [7, 30] as const"
            :key="period"
            :type="days === period ? 'primary' : 'default'"
            plain
            :aria-pressed="days === period"
            @click="changePeriod(period)"
          >
            近 {{ period }} 天
          </ElButton>
        </div>
      </header>

      <ElAlert
        v-if="error"
        class="wx-workspace-alert"
        :title="error"
        type="warning"
        :closable="false"
        show-icon
      />
      <ElButton
        v-if="error && !loaded"
        class="wx-workspace-alert"
        :loading="fetching"
        @click="loadWorkspace"
        >重试加载</ElButton
      >

      <div v-if="metrics.length" class="wx-workspace-metrics">
        <ElCard v-for="metric in metrics" :key="metric.label" shadow="never">
          <p>{{ metric.label }}</p>
          <p class="wx-workspace-metric-value">{{ metric.value }}</p>
          <p class="wx-workspace-caption">{{ metric.caption }}</p>
          <LoginIcon v-if="metric.icon" :name="metric.icon" />
        </ElCard>
      </div>

      <RouterView v-slot="{ Component, route }">
        <component :is="Component" :key="String(route.name)" />
      </RouterView>
    </main>
  </section>
</template>

<style src="./wx-workspace.css"></style>
