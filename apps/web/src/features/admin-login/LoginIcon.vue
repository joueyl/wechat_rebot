<script setup lang="ts">
const paths = {
  brand:
    'M11 16a7 7 0 1 0-6.3-4L3 16l4.2-1.4A7 7 0 0 0 11 16Zm6-8a7 7 0 0 1 3.4 10L22 22l-4.2-1.4a7 7 0 0 1-8.7-2.8',
  accounts:
    'M15 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4m-6-7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-4a4 4 0 0 1 0 8',
  contact:
    'M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  persona:
    'M12 2l2.7 6.3 6.8.6-5.1 4.5 1.5 6.6-5.9-3.5L6.1 20l1.5-6.6-5.1-4.5 6.8-.6L12 2Z',
  book: 'M4 19V5a2 2 0 0 1 2-2h14v18H6a2 2 0 0 1 0-4h14M8 7h8m-8 4h6',
  link: 'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19m0-14-1.4 1.4M6.4 17.6 5 19m11-7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  moon: 'M20 15a8 8 0 0 1-11-11 8.5 8.5 0 1 0 11 11Z',
  monitor: 'M3 4h18v13H3zM8 21h8m-4-4v4',
  close: 'm6 6 12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  check: 'm5 12 4 4L19 6',
  back: 'm14 6-6 6 6 6',
  chart: 'M3 20h18M5 17v-5h3v5m3 0V8h3v9m3 0V4h3v13',
  settings:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM10 2h4l.7 3 2 .8 2.6-1.5 2 3.5-2.2 2.2v2l2.2 2.2-2 3.5-2.6-1.5-2 .8-.7 3h-4l-.7-3-2-.8-2.6 1.5-2-3.5L4.9 12v-2L2.7 7.8l2-3.5L7.3 5.8l2-.8.7-3Z',
  logout: 'M10 4H4v16h6m4-12 4 4-4 4m-5-4h11',
  lock: 'M4 10h16v12H4zM8 10V6a4 4 0 0 1 8 0v4',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  eyeOff:
    'm3 3 18 18M10.6 6.1 12 6c6 0 10 6 10 6a19 19 0 0 1-3 3.3M6.5 7.8A19 19 0 0 0 2 12s4 6 10 6a10 10 0 0 0 4.2-.9M10 10a2.8 2.8 0 0 0 4 4',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-4h.01m0 4v4',
};

withDefaults(defineProps<{ name: keyof typeof paths; size?: number }>(), {
  size: 16,
});
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="paths[name]" />
  </svg>
</template>
