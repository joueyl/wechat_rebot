<script setup lang="ts">
import {
  ElButton,
  ElForm,
  ElFormItem,
  ElInput,
  type InputInstance,
} from 'element-plus';
import 'element-plus/es/components/button/style/css';
import 'element-plus/es/components/form/style/css';
import 'element-plus/es/components/form-item/style/css';
import 'element-plus/es/components/input/style/css';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { loginAdmin } from '../../api/admin/auth';
import { HttpError } from '../../api/request';
import { adminDestination } from '../../router';
import { setAdminUsername } from '../../router/admin-session';
import LoginIcon from './LoginIcon.vue';

const router = useRouter();
const route = useRoute();
const accounts = [
  { name: '客服账号', online: true },
  { name: '运营账号', online: true },
  { name: '通知账号', online: false },
];
const username = ref('');
const password = ref('');
const showPassword = ref(false);
const usernameInput = ref<InputInstance>();
const passwordInput = ref<InputInstance>();
const missingField = ref<'username' | 'password'>();
const message = ref('');
const pending = ref(false);
const loginErrors: Record<number, string> = {
  400: '账号或密码格式不正确。',
  401: '账号或密码错误。',
  403: '请通过本机管理台地址登录。',
  429: '尝试次数过多，请稍后再试。',
  503: '管理员登录暂不可用，请检查服务端配置。',
};

function resetMessage() {
  missingField.value = undefined;
  message.value = '';
}

async function submit() {
  if (pending.value) return;
  resetMessage();
  if (!username.value.trim()) {
    missingField.value = 'username';
    message.value = '请输入管理员账号。';
    usernameInput.value?.focus();
  } else if (!password.value) {
    missingField.value = 'password';
    message.value = '请输入密码。';
    passwordInput.value?.focus();
  } else {
    pending.value = true;
    showPassword.value = false;
    try {
      const session = await loginAdmin({
        username: username.value.trim(),
        password: password.value,
      });
      setAdminUsername(session.username);
      await router.replace(adminDestination(route.query.redirect));
    } catch (error) {
      message.value =
        error instanceof HttpError
          ? (loginErrors[error.status] ?? '登录失败，请稍后再试。')
          : '无法完成登录，请检查后端服务是否已启动。';
    } finally {
      password.value = '';
      pending.value = false;
    }
  }
}
</script>

<template>
  <main class="login-layout">
    <section class="login-card" aria-labelledby="login-title">
      <span class="login-mark"><LoginIcon name="lock" :size="22" /></span>
      <h1 id="login-title">管理员登录</h1>
      <p class="login-intro">使用后台管理员账号登录管理台</p>

      <ElForm label-position="top" novalidate @submit.prevent="submit">
        <ElFormItem
          class="login-field"
          label="管理员账号"
          for="admin-username"
          :validate-status="missingField === 'username' ? 'error' : ''"
        >
          <ElInput
            id="admin-username"
            ref="usernameInput"
            v-model="username"
            type="text"
            name="username"
            autocomplete="username"
            placeholder="请输入管理员账号"
            maxlength="128"
            :readonly="pending"
            :aria-invalid="missingField === 'username'"
            :aria-describedby="
              missingField === 'username' ? 'login-feedback' : undefined
            "
            required
            @input="resetMessage"
          />
        </ElFormItem>
        <ElFormItem
          class="login-field"
          label="密码"
          for="admin-password"
          :validate-status="missingField === 'password' ? 'error' : ''"
        >
          <ElInput
            id="admin-password"
            ref="passwordInput"
            v-model="password"
            :type="showPassword ? 'text' : 'password'"
            name="password"
            autocomplete="current-password"
            placeholder="请输入密码"
            maxlength="1024"
            :readonly="pending"
            :aria-invalid="missingField === 'password'"
            :aria-describedby="
              missingField === 'password' ? 'login-feedback' : undefined
            "
            required
            @input="resetMessage"
          >
            <template #suffix>
              <ElButton
                class="icon-button password-toggle"
                :aria-label="showPassword ? '隐藏密码' : '显示密码'"
                aria-controls="admin-password"
                @click="showPassword = !showPassword"
              >
                <LoginIcon :name="showPassword ? 'eyeOff' : 'eye'" />
              </ElButton>
            </template>
          </ElInput>
        </ElFormItem>
        <p
          id="login-feedback"
          class="login-feedback"
          :class="{ 'is-error': missingField }"
          role="status"
        >
          {{ message }}
        </p>
        <ElButton
          class="login-submit"
          type="primary"
          native-type="submit"
          :disabled="pending"
        >
          {{ pending ? '请稍候…' : '登录管理台' }}
        </ElButton>
      </ElForm>
      <p class="login-note">
        <LoginIcon name="info" :size="15" />后台登录与微信扫码登录分开进行
      </p>
    </section>

    <section class="login-hero" aria-labelledby="workbench-title">
      <div class="hero-grid" aria-hidden="true"></div>
      <div class="hero-copy">
        <p class="hero-tag">账号工作台</p>
        <h2 id="workbench-title">集中管理微信账号</h2>
        <p class="hero-intro">
          在同一个工作台添加账号、查看连接状态，<br />
          并为离线或登录过期的账号恢复登录。
        </p>
      </div>
      <div class="hero-diagram" aria-hidden="true">
        <div class="diagram-origin">
          <span class="diagram-mark"
            ><LoginIcon name="brand" :size="24"
          /></span>
          <span
            ><strong>微信机器人管理台</strong><small>多账号工作台</small></span
          >
        </div>
        <div class="diagram-branches"></div>
        <div class="diagram-accounts">
          <div
            v-for="account in accounts"
            :key="account.name"
            class="diagram-account"
          >
            <span class="account-mark"><LoginIcon name="accounts" /></span>
            <strong>{{ account.name }}</strong>
            <span
              class="account-state"
              :class="{ 'is-online': account.online }"
              >{{ account.online ? '在线' : '离线' }}</span
            >
          </div>
        </div>
      </div>
      <p class="hero-note">后台登录与微信扫码登录分开进行</p>
    </section>
  </main>
</template>
