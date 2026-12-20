<script setup>
import { defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import { pluginPath, scoped } from '@/api/partner'
import { useUserStore } from '@/stores/user'

defineProps({article:Object})
const emit = defineEmits(['locate','status'])
const Panel = defineAsyncComponent(() => import('./ReadingPartner.vue'))
const user = useUserStore()
const token = user.token
const enabled = ref(false), busy = ref(false), failed = ref(false), stale = ref(false)
const toggle = ref()
let controller
function invalidate() {
  stale.value = true
  enabled.value = false
  controller?.abort()
}
function changed(e) {
  if (!e.key || e.key === 'token') invalidate()
  else if (e.key === 'boom:partner-sync') {
    enabled.value = false
    load()
  }
}
window.addEventListener('storage', changed)
watch(() => user.token, invalidate, {flush:'sync'})
onBeforeUnmount(() => {
  window.removeEventListener('storage', changed)
  invalidate()
})
async function load(next) {
  controller?.abort()
  const c = controller = new AbortController()
  busy.value = true
  emit('status', false)
  failed.value = false
  if (next === false) enabled.value = false
  try {
    const write = typeof next === 'boolean'
    const result = await scoped(token, pluginPath + (write ? '?enabled='+next : ''), write?'PUT':'GET',
      AbortSignal.any([c.signal, AbortSignal.timeout(8000)]))
    if (c.signal.aborted || stale.value) return
    enabled.value = result.data === true
    emit('status', enabled.value)
    if (write) localStorage.setItem('boom:partner-sync', String(Date.now()))
  } catch {
    if (!c.signal.aborted) failed.value = true
  } finally {
    if (controller === c) busy.value = false
  }
}
async function enableForReading() {
  if (busy.value || stale.value || failed.value) return false
  await load(true)
  return enabled.value && !stale.value
}
defineExpose({enableForReading, busy, failed, stale})
load()
</script>
<template>
  <span v-if="stale" class="partner-stale">账号已切换，请刷新页面</span>
  <button
    ref="toggle"
    v-else
    type="button"
    class="text-action partner-switch"
    :class="{ enabled }"
    :disabled="busy"
    @click="load(failed ? undefined : !enabled)"
  >
    <span class="switch-dot" :class="{ on: enabled }" aria-hidden="true"></span>
    {{ failed ? '伙伴状态未确认 · 重试' : busy ? '读取中…' : enabled ? '关闭站内伙伴' : '开启站内伙伴' }}
  </button>
  <Panel
    v-if="article && enabled && user.userInfo"
    :article="article"
    :token="token"
    :uid="user.userInfo.id"
    @locate="$emit('locate', $event)"
    @disable="load(false).then(() => toggle?.focus())"
  />
</template>
<style scoped>
.partner-stale {
  font-size: 13px;
  color: var(--muted);
}

.partner-switch {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 13px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--sub);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.partner-switch:hover:not(:disabled) {
  background: var(--accent-soft);
  border-color: var(--accent-ring);
  color: var(--accent);
}

.partner-switch.enabled {
  background: var(--accent-soft);
  border-color: var(--accent-ring);
  color: var(--accent);
}

.switch-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--muted);
  opacity: 0.5;
}

.switch-dot.on {
  background: var(--success, #10b981);
  opacity: 1;
}
</style>
