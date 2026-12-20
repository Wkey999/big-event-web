<script setup>
import { onBeforeUnmount, ref } from 'vue'
import { scoped } from '@/api/partner'

const props = defineProps({ channels:Array, reduced:Array, token:String })
const emit = defineEmits(['saved'])
const path = '/article/preferred-categories'
const visible = ref(false)
const choices = ref([])
const busy = ref(false)
const ready = ref(false)
const error = ref('')
let request

async function sync(save) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const controller = request = new AbortController()
  try {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
    const {data} = await scoped(props.token, path, save ? 'PUT' : 'GET', signal,
      save ? choices.value : undefined)
    if (controller.signal.aborted || props.token !== localStorage.getItem('token')) return
    choices.value = data
    ready.value = true
    if (save) {
      visible.value = false
      localStorage.setItem('boom:pref-sync', String(Date.now()))
      emit('saved')
    }
  } catch {
    error.value = save ? '保存结果未确认，请重新读取。' : '未能读取兴趣，请重试。'
    ready.value = false
  } finally {
    busy.value = false
  }
}
function open() {
  if (busy.value) return
  visible.value = true
  ready.value = false
  sync(false)
}
function toggle(id) {
  if (choices.value.includes(id)) choices.value = choices.value.filter(i => i !== id)
  else if (choices.value.length < 5 && !props.reduced.includes(id)) choices.value.push(id)
}
onBeforeUnmount(() => request?.abort())
defineExpose({open})
</script>

<template>
  <el-dialog v-model="visible" title="我的兴趣" width="min(490px,92vw)" align-center append-to-body
    :close-on-click-modal="!busy" :close-on-press-escape="!busy" :show-close="!busy">
    <div v-if="error" role="alert">{{ error }} <el-button @click="sync(false)">重新读取</el-button></div>
    <div v-else-if="!ready">读取中…</div>
    <template v-else>
      <p class="hint">最多选 5 个，先选的频道优先。清空后按阅读和互动推荐。</p>
      <div class="interests">
        <button v-for="c in channels" :key="c.id" :aria-pressed="choices.includes(c.id)"
          :disabled="busy || (!choices.includes(c.id) && (choices.length >= 5 || reduced.includes(c.id)))"
          @click="toggle(c.id)">
          <span v-if="choices.includes(c.id)">{{ choices.indexOf(c.id)+1 }}</span>
          {{ c.categoryName }}<small v-if="reduced.includes(c.id)"> · 已减少</small>
        </button>
      </div>
      <p class="hint" v-if="reduced.length">已减少的频道会排在后面，可在首页撤销。</p>
    </template>
    <template #footer>
      <div class="bottom">
        <el-button text :disabled="busy || !ready" @click="choices=[]">清空</el-button>
        <el-button type="primary" class="apply-topics" :disabled="!ready" :loading="busy" @click="sync(true)">更新推荐</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.hint{margin:4px 0 14px;color:var(--el-text-color-regular);line-height:1.6}
.interests{display:flex;gap:9px;flex-wrap:wrap;max-height:49vh;overflow:auto;padding:3px 2px 12px}
.interests button{background:var(--el-fill-color-light);border:1px solid var(--el-border-color);border-radius:24px;padding:8px 14px;color:var(--el-text-color-primary);cursor:pointer;font:inherit}
.interests button:hover{border-color:var(--el-color-primary)}
.interests button[aria-pressed=true]{color:white;background:#276ade;border-color:#599cff}
.interests button:disabled{opacity:.46;cursor:default}
.interests span{font-size:11px;margin-right:3px}
.bottom{display:flex;justify-content:space-between}
</style>
