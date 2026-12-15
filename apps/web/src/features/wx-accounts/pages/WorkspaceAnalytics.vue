<script setup lang="ts">
import { ElAlert, ElButton, ElCard, ElEmpty } from 'element-plus';
import { useWorkspace } from '../workspace-context';

const { statsError, analyzing, loadAnalytics, stats, chartMax, days } =
  useWorkspace();
</script>

<template>
  <ElAlert
    v-if="statsError"
    :title="statsError"
    type="warning"
    :closable="false"
    show-icon
  />
  <ElCard shadow="never">
    <header class="wx-workspace-card-head">
      <h2>消息趋势</h2>
      <ElButton :loading="analyzing" @click="loadAnalytics()"
        >刷新统计</ElButton
      >
    </header>
    <template v-if="stats">
      <p class="wx-workspace-chart-label">
        <span>● 接收</span> <span>● 发送</span> · 按北京时间统计
      </p>
      <div class="wx-workspace-chart-scroll">
        <div
          class="wx-workspace-chart"
          :style="{ minWidth: `${stats.series.length * 29}px` }"
        >
          <div
            v-for="(day, index) in stats.series"
            :key="day.date"
            class="wx-workspace-day"
            role="img"
            :aria-label="`${day.date}：收到 ${day.received} 条，发送 ${day.sent} 条`"
            :title="`${day.date}：收到 ${day.received} 条，发送 ${day.sent} 条`"
          >
            <div class="wx-workspace-bars">
              <span
                :style="{ height: `${(day.received / chartMax) * 100}%` }"
              ></span
              ><span
                :style="{ height: `${(day.sent / chartMax) * 100}%` }"
              ></span>
            </div>
            <small>{{
              days === 7 || index % 5 === 0 || index === stats.series.length - 1
                ? day.date.slice(5)
                : ' '
            }}</small>
          </div>
        </div>
      </div>
      <p class="wx-workspace-caption">
        {{
          stats.partial
            ? '仅显示已读取的数据：达到扫描上限或部分本地库不可用，统计不完整。'
            : '仅统计本地已保存的消息，不代表微信服务器的完整历史。'
        }}
      </p>
    </template>
    <ElEmpty
      v-else
      :image-size="68"
      :description="analyzing ? '正在读取本地消息' : '暂无可用统计'"
    />
  </ElCard>
</template>
