<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { getSystemHealth } from '../../api/system/health';

const status = ref<'checking' | 'online' | 'offline'>('checking');
const labels = {
  checking: '正在检查连接…',
  online: '后端连接正常',
  offline: '无法连接后端，请确认 Nest 服务已启动。',
};

async function checkHealth() {
  status.value = 'checking';

  try {
    const health = await getSystemHealth();
    status.value = health.status === 'ok' ? 'online' : 'offline';
  } catch {
    status.value = 'offline';
  }
}

onMounted(checkHealth);
</script>

<template>
  <main>
    <h1>微信机器人</h1>
    <p>Vue 3 前端 · NestJS 后端</p>
    <p role="status">{{ labels[status] }}</p>
    <button
      type="button"
      :disabled="status === 'checking'"
      @click="checkHealth"
    >
      重新检查
    </button>
  </main>
</template>

<style>
body {
  margin: 0;
  background: #f4f7f5;
  color: #183329;
  font:
    1rem/1.6 system-ui,
    sans-serif;
}

main {
  box-sizing: border-box;
  width: min(100% - 2rem, 32rem);
  margin: 12vh auto;
  padding: 2rem;
  border: 1px solid #d8e5dd;
  border-radius: 1rem;
  background: #fff;
}

h1 {
  margin: 0;
}

button {
  padding: 0.4rem 0.75rem;
  font: inherit;
}
</style>
