<script setup lang="ts">
import { ElAvatar } from 'element-plus';
import 'element-plus/es/components/avatar/style/css';
import { onUnmounted, ref, watch } from 'vue';
import { refreshWxAvatar, wxAvatarSrc } from '../../api/wx/accounts';

const props = defineProps<{
  accountId: string;
  enabled: boolean;
  name: string;
}>();
const src = ref<string>();
let retries = 0;
let timer: number | undefined;
let controller = new AbortController();

function reset() {
  controller.abort();
  window.clearTimeout(timer);
  controller = new AbortController();
  retries = 0;
  src.value = props.enabled ? wxAvatarSrc(props.accountId) : undefined;
}

async function retry() {
  const { signal } = controller;
  if (!props.enabled || retries >= 3) return;
  retries++;
  if (retries === 1) {
    try {
      await refreshWxAvatar(props.accountId, signal);
    } catch {
      return;
    }
  }
  if (signal.aborted) return;
  timer = window.setTimeout(() => {
    src.value = `${wxAvatarSrc(props.accountId)}?retry=${retries}`;
  }, 1500);
}

watch([() => props.accountId, () => props.enabled], reset, { immediate: true });
onUnmounted(() => {
  controller.abort();
  window.clearTimeout(timer);
});
</script>

<template>
  <ElAvatar :src="src" fit="cover" @error="retry">
    {{ Array.from(name)[0]?.toUpperCase() || '微' }}
  </ElAvatar>
</template>
