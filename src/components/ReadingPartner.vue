<script setup>
import { useRoute } from 'vue-router'
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { streamArticle } from '@/api/askStream'
import { preferencePath, pluginPath, scoped, changePreference } from '@/api/partner'
import { useVoice } from '@/composables/useVoice'

const props = defineProps({article:Object, token:String, uid:Number})
const emit = defineEmits(['locate','disable'])
const dialog = ref(), field = ref(), trigger = ref()
const question = ref(''), asked = ref(''), answer = ref(''), excerpt = ref('')
const busy = ref(false), problem = ref(''), started = ref(false)
const reviewing = ref(false)
const proposal = ref(null), saved = ref(null)
const {phase, message, speaking, speech, cancel, finish, record, replay} =
  useVoice(question, asked, () => {started.value = true})
watch(speaking, active => { if (!active) started.value = false }, {flush:'sync'})
const articleId = props.article.id
const storageKey = 'boom:undo:' + props.uid + ':' + articleId
let current, timer, changing = false
function stop() {
  clearTimeout(timer)
  if (current && changing) {
    answer.value = ''
    problem.value = '操作已中断，请到首页核对。'
  }
  current?.abort()
  current = null
  busy.value = false
  speech.stop()
  cancel()
}
function close() {
  stop()
  proposal.value = null
  dialog.value.close()
  trigger.value.focus({preventScroll:true})
}
window.addEventListener('pagehide', stop)
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', stop)
  stop()
})
watch(question, value => {
  if (value.trim()) proposal.value = null
})
function live(c) {
  return current === c && !c.signal.aborted && props.token === localStorage.getItem('token')
}
async function run(task, writing = false) {
  if (busy.value) return
  stop()
  problem.value = ''
  changing = writing
  busy.value = true
  const c = current = new AbortController()
  if (!writing) timer = setTimeout(() => {
    if (!live(c)) return
    stop()
    problem.value = '请求超时，请重试。'
  }, 10000)
  try {
    await task(c)
  } catch {
    if (live(c) && writing) answer.value = ''
    if (live(c)) problem.value = writing ? '未能确认更改，请到首页核对。' : '无法读取当前文章或偏好，请刷新重试。'
  } finally {
    if (current === c) { clearTimeout(timer); current = null; busy.value = false }
  }
}
const read = c => scoped(props.token, preferencePath, 'GET', c.signal)
const route = useRoute()
onMounted(() => {
  if (route.query.partner === '1') open()
})
async function open() {
  reviewing.value = false
  dialog.value.showModal()
  field.value.focus()
  let old
  try { old = JSON.parse(sessionStorage.getItem(storageKey)) } catch { return }
  saved.value = null
  if (old) await run(async c => {
    const {data} = await read(c)
    if (!live(c)) return
    if (data.includes(old.id)) saved.value = old
    else sessionStorage.removeItem(storageKey)
  })
}
function ask() {
  const q = question.value.trim()
  if (!q || busy.value || phase.value !== 'idle') return
  asked.value = q
  question.value = answer.value = excerpt.value = ''
  proposal.value = null
  run(async c => {
    let text = '', quote = '', channel
    await streamArticle('/api'+pluginPath+'/'+articleId+'/ask', {question:q}, props.token, c.signal, event => {
      if (!live(c)) return
      if (event.type === 'delta') text += event.value
      if (event.type === 'references') quote = event.value.find(x=>x.id === articleId)?.excerpt || ''
      if (event.type === 'proposal') channel = event.value
    })
    if (!live(c)) return
    if (channel && !question.value.trim()) {
      const {data} = await read(c)
      if (!live(c)) return
      if (!channel.name?.trim()) text = '频道名称不可用，未更改偏好。'
      else if (data.includes(channel.id)) text = '「'+channel.name+'」已降低推荐，本次没有更改。'
      else if (!question.value.trim()) { proposal.value = channel; saved.value = null }
    }
    answer.value = text
    excerpt.value = quote
  })
}
function update(undo) {
  const channel = undo ? saved.value : proposal.value
  if (!channel || busy.value) return
  proposal.value = null
  saved.value = null
  answer.value = excerpt.value = ''
  run(async c => {
    answer.value = undo ? '正在撤销…' : '正在调整推荐…'
    const params = new URLSearchParams({articleId,channelName:channel.name})
    if (undo) params.set('receipt',channel.receipt)
    const {result, data} = await changePreference(props.token, preferencePath+'/'+channel.id+'?'+params,
      undo, c.signal, () => { if (live(c)) answer.value = '正在核对最新偏好…' })
    if (!live(c)) return
    answer.value = ''
    if (!data.includes(channel.id)) sessionStorage.removeItem(storageKey)
    if (!result || data.includes(channel.id) === undo || result.data.includes(channel.id) === undo) {
      problem.value = '操作未确认，当前'+(data.includes(channel.id)?'已减少':'未减少')+' · '+channel.name+'。请到首页核对。'
      return
    }
    if (undo) {
      sessionStorage.removeItem(storageKey)
      answer.value = '已撤销 · '+channel.name
    } else if (result.receipt) {
      saved.value = {...channel, receipt:result.receipt}
      sessionStorage.setItem(storageKey, JSON.stringify(saved.value))
    } else answer.value = '已有相同偏好，本次没有更改。'
  }, true)
}
</script>

<template>
  <Teleport to="body">
    <button type="button" class="partner-fab" ref="trigger" aria-haspopup="dialog" @click="open">
      <span class="fab-emblem" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
        </svg>
      </span>
      <span class="fab-label">{{ reviewing ? '返回伙伴摘录' : '站内伙伴' }}</span>
    </button>

    <dialog class="reading-partner" ref="dialog" aria-label="站内伙伴" @cancel.prevent="close">
      <header class="partner-head">
        <div class="partner-title">
          <span class="fab-emblem small" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
            </svg>
          </span>
          <strong>站内伙伴</strong>
          <small class="state-chip" :class="{ active: started || busy }" role="status">
            {{ started ? '朗读中' : busy ? '思考中' : '待机' }}
          </small>
        </div>
        <button type="button" class="close-btn" @click="close">收起</button>
      </header>

      <section class="partner-body">
        <RouterLink v-if="problem.includes('首页')" to="/" class="partner-link">核对首页推荐偏好 →</RouterLink>
        <div class="article-scope">
          <small>当前文章共读 · 仅匹配本篇正文</small>
          <h3>{{ article.title }}</h3>
        </div>

        <div v-if="!asked" class="welcome-box">
          <p>输入原文中的词语可快速定位摘录，或直接说“这类文章少放点”调整推荐偏好。跨文章搜索请使用左侧「全站 AI 检索」。</p>
          <div class="quick-prompts">
            <button type="button" @click="question = '这篇讲了什么'; ask()">读一读开头</button>
            <button type="button" @click="question = '这类少一点'; ask()">这类少一点</button>
          </div>
        </div>

        <p v-if="asked" class="mine">{{ asked }}</p>

        <blockquote v-if="excerpt" aria-live="polite" class="quote-box">
          <small>本篇原文片段 · 非全文摘要</small>
          <p>{{ excerpt }}</p>
        </blockquote>
        <p v-else-if="answer" aria-live="polite" class="reply-box">{{ answer }}</p>

        <div v-if="excerpt || (answer && !busy && !speaking && phase === 'idle')" class="reply-actions">
          <button v-if="excerpt" type="button" class="primary" @click="reviewing = true; close(); emit('locate', excerpt)">
            定位原文 ↗
          </button>
          <button v-if="answer && !busy && !speaking && phase === 'idle'" type="button" @click="replay(answer)">
            朗读回答
          </button>
        </div>

        <div v-if="proposal" class="confirm">
          <p class="confirm-text">降低「{{ proposal.name }}」整个频道在综合推荐和简报中的顺序？仍可能出现，不影响最新分享。</p>
          <footer class="confirm-actions">
            <button type="button" class="primary" @click="update(false)">确认少推荐</button>
            <button type="button" @click="proposal = null; answer = '已取消，未更改偏好。'">不用了</button>
          </footer>
        </div>

        <div v-if="saved" class="saved-bar">
          <span>已减少 · {{ saved.name }}</span>
          <button type="button" :disabled="busy" @click="update(true)">撤销</button>
        </div>

        <p v-if="problem || message" class="alert-box" role="alert">{{ problem || message }}</p>
      </section>

      <form class="partner-form" @submit.prevent="ask">
        <textarea
          ref="field"
          v-model="question"
          rows="2"
          maxlength="200"
          aria-label="问当前文章"
          placeholder="输入正文关键词，或说“这类文章以后少放点”"
          @keydown.enter.exact.prevent="!$event.isComposing && ask()"
        ></textarea>
        <footer class="form-actions">
          <button type="button" class="ghost-btn" @click="stop(); emit('disable')">关闭插件</button>
          <div class="form-right">
            <button v-if="phase === 'idle' && !busy && !speaking" type="button" @click="record">语音输入</button>
            <button v-if="phase === 'recording'" type="button" @click="finish">结束录音</button>
            <button v-if="busy || speaking || phase !== 'idle'" type="button" @click="stop">停止</button>
            <button v-if="phase === 'idle' && !busy" class="primary" :disabled="!question.trim()">发送</button>
          </div>
        </footer>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.partner-fab,
dialog.reading-partner {
  --p-bg: var(--surface, #ffffff);
  --p-subtle: var(--surface-subtle, #f1f5f9);
  --p-fg: var(--ink, #0f172a);
  --p-sub: var(--sub, #475569);
  --p-muted: var(--muted, #64748b);
  --p-border: var(--line-strong, rgba(15, 23, 42, 0.14));
  --p-accent: var(--accent, #2563eb);
  --p-accent-soft: var(--accent-soft, rgba(37, 99, 235, 0.1));
  color: var(--p-fg);
  background: var(--p-bg);
  font-family: var(--font-sans, system-ui, sans-serif);
}

.partner-fab {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 55;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0 18px 0 12px;
  border-radius: 999px;
  border: 1px solid var(--p-border);
  box-shadow: 0 8px 28px -6px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.08);
  font-size: 14px;
  font-weight: 650;
  cursor: pointer;
  transition: transform 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}

.partner-fab:hover {
  transform: translateY(-2px);
  border-color: var(--p-accent);
  box-shadow: 0 12px 32px -8px rgba(37, 99, 235, 0.28);
}

.fab-emblem {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #2563eb;
  color: #ffffff;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.fab-emblem.small {
  width: 24px;
  height: 24px;
}

.fab-label {
  white-space: nowrap;
}

dialog.reading-partner {
  position: fixed;
  inset: 78px 18px 18px auto;
  margin: 0;
  width: min(392px, 34vw);
  height: calc(100dvh - 96px);
  max-height: none;
  max-width: none;
  box-sizing: border-box;
  border-radius: 18px;
  border: 1px solid var(--p-border);
  box-shadow: 0 20px 50px -12px rgba(15, 23, 42, 0.24);
  padding: 0;
  overflow: hidden;
}

dialog.reading-partner[open] {
  display: flex;
  flex-direction: column;
}

dialog.reading-partner::backdrop {
  background: transparent;
}

.partner-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--p-border);
}

.partner-title {
  display: flex;
  align-items: center;
  gap: 9px;
}

.partner-title strong {
  font-size: 15px;
  font-weight: 700;
}

.state-chip {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--p-subtle);
  color: var(--p-muted);
  font-size: 11.5px;
  font-weight: 600;
}

.state-chip.active {
  background: var(--p-accent-soft);
  color: var(--p-accent);
}

.close-btn {
  height: 30px;
  padding: 0 11px;
  border-radius: 8px;
  border: 1px solid var(--p-border);
  background: transparent;
  color: var(--p-sub);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.close-btn:hover {
  background: var(--p-subtle);
  color: var(--p-fg);
}

.partner-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-wrap: anywhere;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.article-scope small {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--p-accent);
}

.article-scope h3 {
  margin: 5px 0 0;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.45;
  color: var(--p-fg);
}

.welcome-box {
  padding: 14px;
  border-radius: 12px;
  background: var(--p-subtle);
}

.welcome-box p {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.65;
  color: var(--p-sub);
}

.quick-prompts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.mine {
  align-self: flex-end;
  max-width: 86%;
  margin: 0;
  padding: 9px 13px;
  border-radius: 14px 14px 4px 14px;
  background: #2563eb;
  color: #ffffff;
  font-size: 13.5px;
  line-height: 1.55;
}

.quote-box {
  margin: 0;
  padding: 13px 14px;
  border-left: 3px solid var(--p-accent);
  border-radius: 0 12px 12px 0;
  background: var(--p-subtle);
}

.quote-box small {
  display: block;
  font-size: 11.5px;
  font-weight: 650;
  color: var(--p-accent);
  margin-bottom: 6px;
}

.quote-box p,
.reply-box {
  margin: 0;
  font-size: 14px;
  line-height: 1.75;
  white-space: pre-wrap;
  color: var(--p-fg);
}

.reply-box {
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--p-subtle);
}

.reply-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.confirm {
  padding: 13px 14px;
  border-radius: 12px;
  background: var(--p-accent-soft);
  border: 1px solid var(--p-accent);
}

.confirm-text {
  margin: 0 0 10px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--p-fg);
}

.confirm-actions {
  display: flex;
  gap: 8px;
}

.saved-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--p-subtle);
  font-size: 13px;
}

.alert-box {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(225, 29, 72, 0.1);
  color: var(--danger, #e11d48);
  font-size: 13px;
}

.partner-link {
  color: var(--p-accent);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
}

dialog.reading-partner button:not(.close-btn) {
  height: 32px;
  padding: 0 12px;
  border-radius: 9px;
  border: 1px solid var(--p-border);
  background: var(--p-bg);
  color: var(--p-fg);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease;
}

dialog.reading-partner button:not(.close-btn):hover:not(:disabled) {
  background: var(--p-subtle);
  border-color: var(--p-accent);
  color: var(--p-accent);
}

dialog.reading-partner button.primary {
  background: #2563eb;
  border-color: #2563eb;
  color: #ffffff;
}

dialog.reading-partner button.primary:hover:not(:disabled) {
  background: #1d4ed8;
  border-color: #1d4ed8;
  color: #ffffff;
}

dialog.reading-partner button.ghost-btn {
  border-color: transparent;
  background: transparent;
  color: var(--p-muted);
  padding-inline: 6px;
}

dialog.reading-partner button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.partner-form {
  padding: 12px 16px 14px;
  border-top: 1px solid var(--p-border);
  background: var(--p-bg);
}

.partner-form textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 10px 12px;
  border-radius: 11px;
  border: 1px solid var(--p-border);
  background: var(--p-subtle);
  color: var(--p-fg);
  font: inherit;
  font-size: 13.5px;
  line-height: 1.5;
  resize: none;
  outline: none;
}

.partner-form textarea:focus {
  border-color: var(--p-accent);
  background: var(--p-bg);
}

.form-actions {
  margin-top: 9px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.form-right {
  display: flex;
  align-items: center;
  gap: 6px;
}

@media (max-width: 780px) {
  dialog.reading-partner {
    inset: auto 0 0;
    width: 100%;
    height: 76dvh;
    border-radius: 20px 20px 0 0;
  }
  .partner-fab {
    bottom: 18px;
    right: 14px;
  }
}
</style>
