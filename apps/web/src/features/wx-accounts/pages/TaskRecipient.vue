<script setup lang="ts">
import { ElButton, ElOption, ElSelect } from 'element-plus';
import 'element-plus/es/components/select/style/css';
import { onUnmounted, ref, watch } from 'vue';
import { botCatalog } from '../../../api/admin/bot';
import { useWorkspace } from '../workspace-context';

const props = defineProps<{
  kind: 'direct' | 'group' | 'member';
  group?: string;
  placeholder: string;
  disabled: boolean;
}>();
const selected = defineModel<string>({ required: true });
const { account } = useWorkspace();
const entries = ref<{ id: string; name: string }[]>([]);
const next = ref<string | null>(null);
const loading = ref(false);
const error = ref(false);
let search = '';
let request: AbortController | undefined;

async function load(query: string, cursor?: string) {
  request?.abort();
  const current = new AbortController();
  request = current;
  search = query;
  if (!cursor) next.value = null;
  error.value = false;
  loading.value = true;
  try {
    const page = await botCatalog(
      account.value.id,
      props.kind,
      props.group ?? '',
      query,
      cursor,
      current.signal,
    );
    if (current.signal.aborted) return;
    const retained = entries.value.filter(
      (item) => cursor || item.id === selected.value,
    );
    entries.value = [
      ...retained,
      ...page.items.filter(
        (item) => !retained.some((kept) => kept.id === item.id),
      ),
    ];
    next.value = page.nextCursor;
  } catch {
    if (!current.signal.aborted) error.value = true;
  } finally {
    if (!current.signal.aborted) loading.value = false;
  }
}
watch(
  () => [props.kind, props.group, account.value.id],
  () => {
    entries.value = [];
    next.value = null;
    void load('');
  },
  { immediate: true },
);
onUnmounted(() => request?.abort());
</script>

<template>
  <ElSelect
    v-model="selected"
    filterable
    clearable
    value-on-clear=""
    remote
    :remote-method="load"
    :placeholder="placeholder"
    :aria-label="placeholder"
    :loading="loading"
    :disabled="disabled"
    :no-data-text="error ? '读取失败，请重试' : '没有匹配结果'"
  >
    <ElOption
      v-for="entry in entries"
      :key="entry.id"
      :label="entry.name"
      :value="entry.id"
    >
      {{ entry.name }}
      <small v-if="entry.name !== entry.id"> · {{ entry.id }}</small>
    </ElOption>
    <template v-if="next || error" #footer>
      <ElButton
        text
        :disabled="loading"
        @click="load(search, next || undefined)"
        >{{ error ? '重新加载' : '加载更多' }}</ElButton
      >
    </template>
  </ElSelect>
</template>
