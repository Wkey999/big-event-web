<script setup>
import { useRoute } from 'vue-router'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  askPartnerStream,
  changePreference,
  preferencePath,
  scoped,
} from '@/api/partner'
import { useVoice } from '@/composables/useVoice'
import { useAiSettingsStore } from '@/stores/aiSettings'

const props = defineProps({ article: Object, token: String, uid: Number })
const emit = defineEmits(['locate', 'disable'])
const ai = useAiSettingsStore()
const dialog = ref(), field = ref(), trigger = ref(), bodyRef = ref()
const question = ref(''), asked = ref(''), answer = ref(''), excerpt = ref('')
const busy = ref(false), problem = ref(''), started = ref(false)
const reviewing = ref(false)
const proposal = ref(null), saved = ref(null)
const activeMode = ref('')
const fallbackReason = ref('')
const activeModel = ref('')
const turns = ref([])
let turnSeq = 0

const { phase, message, speaking, speech, cancel, finish, record, replay } =
  useVoice(question, asked, () => { started.value = true })
watch(speaking, active => { if (!active) started.value = false }, { flush: 'sync' })

const articleId = props.article.id
const storageKey = 'boom:undo:' + props.uid + ':' + articleId
let current, timer, changing = false

const modeBadgeText = computed(() => {
  if (activeMode.value === 'llm') return 'AI 深度共读'
  if (activeMode.value === 'local_fallback') return '本地证据摘录（降级）'
  if (ai.configured || ai.trialReady) return 'AI 深度共读'
  return '本地证据摘录（降级）'
})

const modeIsLlm = computed(() => {
  if (activeMode.value) return activeMode.value === 'llm'
  return Boolean(ai.configured || ai.trialReady)
})

function scrollToBottom() {
  nextTick(() => {
    const el = bodyRef.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

function stop() {
  clearTimeout(timer)
  if (current && changing) {
    answer.value = ''
    problem.value = '操作已中断，请到首页核对。'
  }
  const activeTurn = turns.value.at(-1)
  if (activeTurn?.streaming) {
    activeTurn.streaming = false
    if (!activeTurn.answer) activeTurn.answer = '已停止生成。'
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
  trigger.value.focus({ preventScroll: true })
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

function resetTimeout(c, ms) {
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (!live(c)) return
    stop()
    problem.value = '请求超时，请重试。'
  }, ms)
}

async function run(task, writing = false, timeoutMs = 35000) {
  if (busy.value) return
  stop()
  problem.value = ''
  changing = writing
  busy.value = true
  const c = current = new AbortController()
  if (!writing) resetTimeout(c, timeoutMs)
  try {
    await task(c)
  } catch (err) {
    if (live(c) && writing) answer.value = ''
    if (live(c)) {
      const activeTurn = turns.value.at(-1)
      if (activeTurn?.streaming) activeTurn.streaming = false
      problem.value = writing
        ? '未能确认更改，请到首页核对。'
        : (err?.message && !err.message.includes('Failed to fetch') ? err.message : '无法读取当前文章或偏好，请刷新重试。')
    }
  } finally {
    if (current === c) {
      clearTimeout(timer)
      current = null
      busy.value = false
    }
  }
}

const read = c => scoped(props.token, preferencePath, 'GET', c.signal)
const route = useRoute()
onMounted(() => {
  ai.loadStatus().catch(() => {})
  if (route.query.partner === '1') open()
})

async function open() {
  reviewing.value = false
  if (!dialog.value.open) dialog.value.show()
  field.value.focus()
  let old
  try { old = JSON.parse(sessionStorage.getItem(storageKey)) } catch { return }
  saved.value = null
  if (old) await run(async c => {
    const { data } = await read(c)
    if (!live(c)) return
    if (data.includes(old.id)) saved.value = old
    else sessionStorage.removeItem(storageKey)
  }, false, 10000)
}

function recentHistory() {
  const list = []
  for (const t of turns.value.slice(-3)) {
    if (!t.question || !t.answer || t.streaming) continue
    list.push({ role: 'user', content: t.question.slice(0, 200) })
    list.push({ role: 'assistant', content: t.answer.slice(0, 480) })
  }
  return list
}

function clearHistory() {
  if (busy.value) stop()
  turns.value = []
  asked.value = ''
  answer.value = ''
  excerpt.value = ''
  proposal.value = null
  problem.value = ''
  activeMode.value = ''
  fallbackReason.value = ''
  activeModel.value = ''
}

function askQuick(promptText) {
  if (busy.value || phase.value !== 'idle') return
  question.value = promptText
  ask()
}

function ask() {
  const q = question.value.trim()
  if (!q || busy.value || phase.value !== 'idle') return
  const history = recentHistory()
  asked.value = q
  question.value = ''
  answer.value = ''
  excerpt.value = ''
  proposal.value = null

  const turn = ref({
    id: ++turnSeq,
    question: q,
    answer: '',
    references: [],
    mode: '',
    fallbackReason: '',
    notice: '',
    streaming: true,
  })
  turns.value.push(turn.value)
  scrollToBottom()

  const payload = {
    question: q,
    history,
    mode: ai.configured ? 'custom' : 'auto',
    ...(ai.configured ? { aiConfig: ai.snapshot() } : {}),
  }

  run(async c => {
    const state = await askPartnerStream(articleId, payload, props.token, c.signal, {
      onMeta: meta => {
        if (!live(c)) return
        if (meta.mode && meta.mode !== 'proposal') {
          activeMode.value = meta.mode
          fallbackReason.value = meta.fallbackReason || ''
          activeModel.value = meta.model || ''
          turn.value.mode = meta.mode
          turn.value.fallbackReason = meta.fallbackReason || ''
        }
      },
      onDelta: (_chunk, fullText) => {
        if (!live(c)) return
        resetTimeout(c, 25000)
        turn.value.answer = fullText
        answer.value = fullText
        scrollToBottom()
      },
      onReferences: (refs, firstExcerpt) => {
        if (!live(c)) return
        turn.value.references = refs
        excerpt.value = firstExcerpt
        scrollToBottom()
      },
      onNotice: note => {
        if (!live(c)) return
        turn.value.notice = note
      },
    })
    if (!live(c)) return
    turn.value.streaming = false
    if (state.proposal && !question.value.trim()) {
      const channel = state.proposal
      const { data } = await read(c)
      if (!live(c)) return
      if (!channel.name?.trim()) {
        turn.value.answer = answer.value = '频道名称不可用，未更改偏好。'
      } else if (data.includes(channel.id)) {
        turn.value.answer = answer.value = '「' + channel.name + '」已降低推荐，本次没有更改。'
      } else if (!question.value.trim()) {
        turns.value = turns.value.filter(t => t.id !== turn.value.id)
        proposal.value = channel
        saved.value = null
      }
    }
    scrollToBottom()
  }, false, 35000)
}

function locateQuote(text) {
  if (!text) return
  reviewing.value = true
  close()
  emit('locate', text)
}

function update(undo) {
  const channel = undo ? saved.value : proposal.value
  if (!channel || busy.value) return
  proposal.value = null
  saved.value = null
  answer.value = excerpt.value = ''
  run(async c => {
    answer.value = undo ? '正在撤销…' : '正在调整推荐…'
    const params = new URLSearchParams({ articleId, channelName: channel.name })
    if (undo) params.set('receipt', channel.receipt)
    const { result, data } = await changePreference(
      props.token,
      preferencePath + '/' + channel.id + '?' + params,
      undo,
      c.signal,
      () => { if (live(c)) answer.value = '正在核对最新偏好…' },
    )
    if (!live(c)) return
    answer.value = ''
    if (!data.includes(channel.id)) sessionStorage.removeItem(storageKey)
    if (!result || data.includes(channel.id) === undo || result.data.includes(channel.id) === undo) {
      problem.value = '操作未确认，当前' + (data.includes(channel.id) ? '已减少' : '未减少') + ' · ' + channel.name + '。请到首页核对。'
      return
    }
    if (undo) {
      sessionStorage.removeItem(storageKey)
      answer.value = '已撤销 · ' + channel.name
    } else if (result.receipt) {
      saved.value = { ...channel, receipt: result.receipt }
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

    <dialog class="reading-partner" ref="dialog" aria-label="站内伙伴" @cancel.prevent="close" @keydown.esc.prevent="close">
      <header class="partner-head">
        <div class="partner-title">
          <span class="fab-emblem small" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
            </svg>
          </span>
          <strong>站内伙伴</strong>
          <small class="state-chip" :class="{ active: started || busy }" role="status">
            {{ started ? '朗读中' : busy ? '生成中' : '待机' }}
          </small>
        </div>
        <div class="head-right">
          <button v-if="turns.length" type="button" class="close-btn" @click="clearHistory">清空</button>
          <button type="button" class="close-btn" @click="close">收起</button>
        </div>
      </header>

      <div class="mode-strip" :class="{ llm: modeIsLlm, fallback: !modeIsLlm }">
        <span class="mode-badge" :title="activeModel || modeBadgeText">
          <i class="mode-dot" aria-hidden="true"></i>
          {{ modeBadgeText }}
        </span>
        <button
          v-if="!modeIsLlm"
          type="button"
          class="mode-config-btn"
          @click="close(); ai.openSettings()"
        >
          配置 AI Key
        </button>
      </div>

      <section ref="bodyRef" class="partner-body">
        <RouterLink v-if="problem.includes('首页')" to="/" class="partner-link">核对首页推荐偏好 →</RouterLink>
        <div class="article-scope">
          <small>当前文章共读 · 仅依据本篇原文证据</small>
          <h3>{{ article.title }}</h3>
        </div>

        <p v-if="fallbackReason && activeMode === 'local_fallback'" class="fallback-banner">
          {{ fallbackReason }}
        </p>

        <div v-if="!turns.length && !proposal && !answer" class="welcome-box">
          <p>支持针对当前文章进行要点总结、观点对比与细节追问，所有回答均附带可定位原文摘录；也可说“这类少推荐”调整频道偏好。跨文章搜索请使用「全站 AI 检索」。</p>
          <div class="quick-prompts">
            <button type="button" @click="askQuick('总结核心要点')">总结核心要点</button>
            <button type="button" @click="askQuick('对比文中观点')">对比文中观点</button>
            <button type="button" @click="askQuick('这类少推荐')">这类少推荐</button>
          </div>
        </div>

        <div v-for="t in turns" :key="t.id" class="turn-block">
          <p class="mine">{{ t.question }}</p>

          <div v-if="t.answer || t.streaming" class="reply-box" aria-live="polite">
            <p class="reply-text">
              {{ t.answer }}<span v-if="t.streaming" class="stream-cursor" aria-hidden="true"></span>
            </p>
            <p v-if="t.notice" class="turn-notice">{{ t.notice }}</p>
          </div>

          <div v-if="t.references.length" class="ref-list" aria-label="原文引用摘录">
            <blockquote v-for="(refItem, idx) in t.references" :key="idx" class="quote-box">
              <div class="quote-head">
                <small>原文引用 {{ idx + 1 }} · 点击高亮正文</small>
                <button type="button" class="locate-btn" @click="locateQuote(refItem.excerpt)">
                  定位原文 ↗
                </button>
              </div>
              <p>{{ refItem.excerpt }}</p>
            </blockquote>
          </div>

          <div v-if="t.answer && !t.streaming && !busy && !speaking && phase === 'idle'" class="reply-actions">
            <button type="button" @click="replay(t.answer)">
              朗读回答
            </button>
          </div>
        </div>

        <p v-if="!turns.length && answer" aria-live="polite" class="reply-box">{{ answer }}</p>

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
        <div v-if="turns.length" class="inline-quick">
          <button type="button" :disabled="busy" @click="askQuick('总结核心要点')">总结核心要点</button>
          <button type="button" :disabled="busy" @click="askQuick('对比文中观点')">对比文中观点</button>
          <button type="button" :disabled="busy" @click="askQuick('这类少推荐')">这类少推荐</button>
        </div>
        <textarea
          ref="field"
          v-model="question"
          rows="2"
          maxlength="200"
          aria-label="问当前文章"
          placeholder="追问当前文章细节，或说“这类少推荐”"
          @keydown.enter.exact.prevent="!$event.isComposing && ask()"
        ></textarea>
        <footer class="form-actions">
          <button type="button" class="ghost-btn" @click="stop(); emit('disable')">关闭插件</button>
          <div class="form-right">
            <button v-if="phase === 'idle' && !busy && !speaking" type="button" @click="record">语音输入</button>
            <button v-if="phase === 'recording'" type="button" @click="finish">结束录音</button>
            <button v-if="busy" type="button" class="stop-gen-btn" @click="stop">停止生成</button>
            <button v-else-if="speaking || phase !== 'idle'" type="button" @click="stop">停止</button>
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
  --p-accent-hover: var(--accent-hover, #1d4ed8);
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
  background: var(--p-accent);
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
  z-index: 60;
  margin: 0;
  width: min(408px, 34vw);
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
  gap: 8px;
  padding: 13px 16px 11px;
  border-bottom: 1px solid var(--p-border);
}

.partner-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.partner-title strong {
  font-size: 15px;
  font-weight: 700;
}

.head-right {
  display: flex;
  align-items: center;
  gap: 6px;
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

.mode-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 16px;
  background: var(--p-subtle);
  border-bottom: 1px solid var(--p-border);
  font-size: 12px;
}

.mode-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 650;
  color: var(--p-sub);
}

.mode-strip.llm .mode-badge {
  color: var(--p-accent);
}

.mode-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #f59e0b;
}

.mode-strip.llm .mode-dot {
  background: var(--success, #10b981);
}

.mode-config-btn {
  height: 24px !important;
  padding: 0 9px !important;
  font-size: 11.5px !important;
  border-radius: 999px !important;
}

.close-btn {
  height: 28px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--p-border);
  background: transparent;
  color: var(--p-sub);
  font-size: 12px;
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
  padding: 15px 16px;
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
  margin: 4px 0 0;
  font-size: 15.5px;
  font-weight: 700;
  line-height: 1.45;
  color: var(--p-fg);
}

.fallback-banner {
  margin: 0;
  padding: 8px 11px;
  border-radius: 10px;
  background: rgba(245, 158, 11, 0.12);
  border: 1px solid rgba(245, 158, 11, 0.28);
  color: var(--p-sub);
  font-size: 12px;
  line-height: 1.5;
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

.inline-quick {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.inline-quick button {
  height: 26px !important;
  padding: 0 9px !important;
  font-size: 12px !important;
  border-radius: 999px !important;
}

.turn-block {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.mine {
  align-self: flex-end;
  max-width: 86%;
  margin: 0;
  padding: 8px 13px;
  border-radius: 14px 14px 4px 14px;
  background: var(--p-accent);
  color: #ffffff;
  font-size: 13.5px;
  line-height: 1.55;
}

.reply-box {
  margin: 0;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--p-subtle);
  font-size: 13.8px;
  line-height: 1.72;
  color: var(--p-fg);
}

.reply-text {
  margin: 0;
  white-space: pre-wrap;
}

.stream-cursor {
  display: inline-block;
  width: 7px;
  height: 14px;
  margin-left: 3px;
  vertical-align: -2px;
  border-radius: 2px;
  background: var(--p-accent);
  animation: blink-cursor 0.9s steps(2, start) infinite;
}

@keyframes blink-cursor {
  to { opacity: 0; }
}

.turn-notice {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--p-muted);
}

.ref-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.quote-box {
  margin: 0;
  padding: 10px 12px;
  border-left: 3px solid var(--p-accent);
  border-radius: 0 11px 11px 0;
  background: var(--p-subtle);
}

.quote-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 5px;
}

.quote-box small {
  font-size: 11.5px;
  font-weight: 650;
  color: var(--p-accent);
}

.locate-btn {
  height: 25px !important;
  padding: 0 9px !important;
  font-size: 11.5px !important;
  border-radius: 7px !important;
  background: var(--p-accent-soft) !important;
  border-color: transparent !important;
  color: var(--p-accent) !important;
}

.locate-btn:hover {
  background: var(--p-accent) !important;
  color: #ffffff !important;
}

.quote-box p {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  white-space: pre-wrap;
  color: var(--p-sub);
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
  background: var(--p-accent);
  border-color: var(--p-accent);
  color: #ffffff;
}

dialog.reading-partner button.primary:hover:not(:disabled) {
  background: var(--p-accent-hover);
  border-color: var(--p-accent-hover);
  color: #ffffff;
}

dialog.reading-partner button.stop-gen-btn {
  border-color: rgba(225, 29, 72, 0.35);
  color: var(--danger, #e11d48);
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
  padding: 11px 16px 13px;
  border-top: 1px solid var(--p-border);
  background: var(--p-bg);
}

.partner-form textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 9px 12px;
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
  margin-top: 8px;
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
