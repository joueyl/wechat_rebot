<script setup lang="ts">
import { ElInput } from 'element-plus';
import type { MemberProfile } from '../../api/admin/bot';

const profile = defineModel<MemberProfile>();
const fields = [
  ['preferredName', '常用称呼', 64, '例如：小明'],
  ['personality', '性格（本人自述）', 240, '例如：我比较慢热，喜欢直接沟通'],
  ['interests', '兴趣和喜好', 240, '例如：骑行、科幻小说'],
  ['replyStyle', '沟通与回复偏好', 240, '例如：先给结论，少用术语'],
  ['reminderPreferences', '提醒偏好', 240, '例如：晚上尽量不安排提醒'],
  ['notes', '其他本人提供的补充', 400, '只写当前会话有用的信息'],
] as const;

function update(key: keyof MemberProfile, text: string) {
  const next = { ...profile.value };
  if (text.trim()) next[key] = text;
  else delete next[key];
  profile.value = Object.keys(next).length ? next : undefined;
}
</script>

<template>
  <details class="member-profile">
    <summary>成员档案</summary>
    <p>
      来源：管理员录入。只填写本人提供或确认的信息；不要填密码、证件号等敏感资料。提醒偏好只用于回复参考，不会自动改动定时任务。
    </p>
    <div class="member-profile-fields">
      <label v-for="[key, label, limit, hint] in fields" :key="key">
        {{ label }}
        <ElInput
          :model-value="profile?.[key] ?? ''"
          :maxlength="limit"
          :placeholder="hint"
          :aria-label="label"
          @update:model-value="update(key, $event)"
        />
      </label>
    </div>
  </details>
</template>

<style scoped>
.member-profile {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 10px;
}
.member-profile summary {
  cursor: pointer;
  font-weight: 600;
}
.member-profile p {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.member-profile-fields {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fit, minmax(min(230px, 100%), 1fr));
}
.member-profile-fields label {
  display: grid;
  gap: 4px;
  font-size: 13px;
}
</style>
