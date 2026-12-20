<script setup>
import { ref } from 'vue'
import request from '@/utils/request'

const emit = defineEmits(['refreshed'])
const busy = ref(false)
const loaded = ref(false)
const profile = ref(null)
const failure = ref(false)

async function load(refresh = false) {
  if (busy.value) return
  busy.value = true
  failure.value = false
  try {
    const result = refresh
      ? await request.post('/profile/refresh', {}, { silent: true })
      : await request.get('/profile/me', { silent: true })
    profile.value = result.data
    loaded.value = true
    if (refresh) emit('refreshed')
  } catch {
    failure.value = true
  } finally {
    busy.value = false
  }
}

function toggle(event) {
  if (event.target.open && !loaded.value) load()
}
</script>

<template>
  <details class="interest-panel surface" @toggle="toggle">
    <summary>我的兴趣画像 <small>近 7 天 · 查看推荐依据</small></summary>
    <div class="overview" aria-live="polite">
      <p v-if="busy">正在读取兴趣数据…</p>
      <p v-else-if="failure">暂时无法获取兴趣画像，请稍后重试。</p>
      <template v-else-if="loaded">
        <p v-if="!profile || profile.sampleSize < 3">
          有效行为不足 3 次，暂按最新发布展示。阅读至少 5 秒、点赞或收藏后，可重新计算。
        </p>
        <p v-else>已记录 {{ profile.sampleSize }} 次有效行为。频道权重由阅读次数、停留时长、点赞和收藏共同计算。</p>
        <div v-for="item in profile?.interests" :key="item.categoryId" class="interest-row">
          <strong>{{ item.categoryName || '未命名频道' }}</strong>
          <div class="track"><div :style="{ width: Math.min(100, item.weight * 100) + '%' }"></div></div>
          <b>{{ (item.weight * 100).toFixed(1) }}%</b>
          <small>阅读 {{ item.pv }} 次 · 互动 {{ item.actions }} 次</small>
        </div>
      </template>
      <button class="text-action" :disabled="busy" @click="load(true)">重新计算并刷新推荐</button>
    </div>
  </details>
</template>

<style scoped>
.interest-panel { padding: 13px 18px; margin-bottom: 16px; color: var(--ink); }
summary { cursor: pointer; font-weight: 650; font-size: 14px; }
small, .overview p { font-weight: 400; font-size: 13px; opacity: 0.78; }
summary small { margin-left: 10px; }
.overview { display: grid; gap: 14px; padding-top: 14px; }
.overview p { margin: 0; line-height: 1.7; }
.interest-row { display: grid; grid-template-columns: minmax(65px, 1fr) 3fr 56px 155px; align-items: center; gap: 14px; font-size: 13px; }
.interest-row strong { overflow-wrap: anywhere; }
.interest-row b { text-align: right; font-variant-numeric: tabular-nums; }
.track { height: 7px; background: color-mix(in srgb, var(--brand) 10%, transparent); border-radius: 4px; }
.track div { height: 100%; background: var(--brand); border-radius: inherit; }
button { justify-self: start; }
@media (max-width: 640px) {
  .interest-row { grid-template-columns: 1fr 2fr 52px; gap: 6px; }
  .interest-row small { grid-column: 1 / -1; }
}
</style>
