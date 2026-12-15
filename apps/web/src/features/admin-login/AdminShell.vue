<script setup lang="ts">
import { ElButton, ElPopover, ElRadioButton, ElRadioGroup } from 'element-plus';
import 'element-plus/es/components/button/style/css';
import 'element-plus/es/components/popover/style/css';
import 'element-plus/es/components/radio-button/style/css';
import 'element-plus/es/components/radio-group/style/css';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { RouterView, useRouter } from 'vue-router';
import { logoutAdmin } from '../../api/admin/auth';
import {
  adminUsername as admin,
  setAdminUsername,
} from '../../router/admin-session';
import LoginIcon from './LoginIcon.vue';

const modes = [
  { value: 'light', label: '浅色', icon: 'sun' },
  { value: 'dark', label: '黑暗', icon: 'moon' },
  { value: 'system', label: '跟随系统', icon: 'monitor' },
] as const;
const accents = [
  { value: 'blue', label: '默认蓝', color: '#409eff' },
  { value: 'teal', label: '青绿', color: '#159d86' },
  { value: 'purple', label: '靛紫', color: '#7765e5' },
] as const;
const appearanceKey = 'wechat-bot-admin-appearance';
const mode = ref<(typeof modes)[number]['value']>('light');
const accent = ref<(typeof accents)[number]['value']>('blue');
const appearance = ref<InstanceType<typeof ElPopover>>();
const media = window.matchMedia('(prefers-color-scheme: dark)');
const systemDark = ref(media.matches);
const dark = computed(
  () => mode.value === 'dark' || (mode.value === 'system' && systemDark.value),
);

function syncSystem(event: MediaQueryListEvent) {
  systemDark.value = event.matches;
}

try {
  const saved = JSON.parse(localStorage.getItem(appearanceKey) ?? 'null');
  mode.value =
    modes.find(({ value }) => value === saved?.mode)?.value ?? 'light';
  accent.value =
    accents.find(({ value }) => value === saved?.accent)?.value ?? 'blue';
} catch {
  // Private browsing or an invalid preference should not block the page.
}

onMounted(() => media.addEventListener('change', syncSystem));
onUnmounted(() => media.removeEventListener('change', syncSystem));
watch([mode, accent], () => {
  try {
    localStorage.setItem(
      appearanceKey,
      JSON.stringify({ mode: mode.value, accent: accent.value }),
    );
  } catch {
    // Preferences still apply for the current visit.
  }
});

const router = useRouter();
const pending = ref(false);
const message = ref('');
async function logout() {
  if (pending.value) return;
  pending.value = true;
  message.value = '';
  try {
    await logoutAdmin();
    setAdminUsername();
    await router.replace({ name: 'login' });
  } catch {
    message.value = '退出失败，请稍后重试。';
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <div
    class="admin-login"
    :class="{ 'has-admin-session': admin }"
    :data-mode="dark ? 'dark' : 'light'"
    :data-accent="accent"
  >
    <header class="login-header">
      <div class="login-brand">
        <span class="brand-icon"><LoginIcon name="brand" :size="22" /></span>
        <span><strong>微信机器人</strong><small>管理台</small></span>
      </div>
      <div class="login-header-actions">
        <ElPopover
          ref="appearance"
          trigger="click"
          placement="bottom-end"
          :offset="28"
          :teleported="false"
          :show-arrow="false"
          width="min(352px, calc(100vw - 40px))"
          popper-class="appearance-panel"
          @keydown.esc="appearance?.hide()"
        >
          <template #reference>
            <ElButton class="appearance-trigger">
              <LoginIcon :name="dark ? 'moon' : 'sun'" />外观设置
            </ElButton>
          </template>
          <section aria-labelledby="appearance-title">
            <div class="appearance-title">
              <h2 id="appearance-title">外观设置</h2>
              <ElButton
                class="icon-button"
                aria-label="关闭外观设置"
                @click="appearance?.hide()"
              >
                <LoginIcon name="close" />
              </ElButton>
            </div>
            <fieldset>
              <legend id="appearance-mode">显示模式</legend>
              <ElRadioGroup
                v-model="mode"
                class="appearance-options"
                aria-labelledby="appearance-mode"
              >
                <ElRadioButton
                  v-for="option in modes"
                  :key="option.value"
                  :value="option.value"
                  class="appearance-option mode-option"
                >
                  <LoginIcon :name="option.icon" :size="18" />
                  {{ option.label }}
                </ElRadioButton>
              </ElRadioGroup>
            </fieldset>
            <fieldset>
              <legend id="appearance-accent">主题色</legend>
              <ElRadioGroup
                v-model="accent"
                class="appearance-options"
                aria-labelledby="appearance-accent"
              >
                <ElRadioButton
                  v-for="option in accents"
                  :key="option.value"
                  :value="option.value"
                  class="appearance-option"
                >
                  <span
                    class="theme-swatch"
                    :style="{ background: option.color }"
                  ></span>
                  {{ option.label }}
                </ElRadioButton>
              </ElRadioGroup>
            </fieldset>
            <p class="appearance-note">偏好即时生效，并保留在当前浏览器。</p>
          </section>
        </ElPopover>
        <ElButton
          v-if="admin"
          class="wx-logout"
          text
          :disabled="pending"
          aria-label="退出管理员登录"
          @click="logout"
        >
          <span class="wx-admin-avatar" aria-hidden="true">管</span>
          <span class="wx-admin-label">管理员</span>
          <LoginIcon name="logout" />
          <span>退出</span>
        </ElButton>
      </div>
    </header>

    <p v-if="admin && message" class="wx-shell-message" role="alert">
      {{ message }}
    </p>
    <RouterView />
    <footer class="login-footer">微信机器人管理台</footer>
  </div>
</template>

<style src="./admin-login.css"></style>
