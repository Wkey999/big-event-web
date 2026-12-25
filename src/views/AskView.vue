<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useVoice } from '@/composables/useVoice'
import { askStream } from '@/api/askStream'
import { formatTime } from '@/utils/format'
import AppIcon from '@/components/AppIcon.vue'
import AnswerText from '@/components/AnswerText.vue'
import AiSettingsDialog from '@/components/AiSettingsDialog.vue'
import { useAiSettingsStore } from '@/stores/aiSettings'
import { useUserStore } from '@/stores/user'
import {
  clearAskSession,
  loadAskSession,
  resolveAskScope,
  saveAskSession,
} from '@/utils/askSession'

const route = useRoute()
const ai = useAiSettingsStore()
const userStore = useUserStore()
const sessionScope = computed(() => resolveAskScope(userStore.userInfo, userStore.token))
const providerName = computed(
  () =>
    ai.providers.find((p) => p.id === ai.configuration?.provider)?.name ||
    ai.configuration?.provider,
)
const question = ref('')
const submittedQuestion = ref('')
const context = ref(null)
const timings = ref({})
let sentAt = null
function markSpeech() {
  if (sentAt !== null && timings.value.speech == null) {
    timings.value.speech = Math.round(performance.now() - sentAt)
  }
}
const { phase, seconds, message, speaking, autoplay, speech, cancel, finish, record, replay, asrMs } =
  useVoice(question, submittedQuestion, markSpeech)
function manualReplay() {
  sentAt = null
  replay(answer.value + spokenTitles.value)
}
function readCommand(text) {
  submitQuestion(text, true, true)
}
const voiceBusy = computed(() => phase.value !== 'idle')
const answer = ref('')
const lastLocal = ref(false)
const references = ref([])
const turns = ref([])
const contextExpiredNotice = ref(false)
const activeMode = ref('local')
const spokenTitles = computed(() => lastLocal.value && !references.value.some(r => answer.value.includes('《' + r.title + '》'))
  ? references.value.slice(0, 3).map((item, index) => '第' + (index + 1) + '篇，' + item.title + '。').join('')
  : '')
const loading = ref(false)
const errorMessage = ref('')
const notice = ref('')
const status = ref('')
let current

const hasConversation = computed(() => turns.value.length > 0 || Boolean(submittedQuestion.value))

function modeBadgeText(mode, degraded) {
  if (mode === 'local') return '仅本地检索'
  if (degraded) return '已降级本地检索'
  if (mode === 'custom') return '自定义 API'
  return '平台 AI'
}

function formatTurnTime(ts) {
  if (!ts) return ''
  try {
    const d = new Date(ts)
    if (Number.isNaN(d.getTime())) return ''
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  } catch {
    return ''
  }
}

function restorePersistedSession(scope) {
  const { session, contextExpired } = loadAskSession(window.localStorage, scope)
  contextExpiredNotice.value = contextExpired
  if (!session || !session.turns.length) {
    turns.value = []
    context.value = null
    return
  }
  turns.value = session.turns
  context.value = session.context || null
  const last = session.turns.at(-1)
  if (last) {
    answer.value = last.answer || ''
    references.value = Array.isArray(last.references) ? last.references : []
    lastLocal.value = last.mode === 'local'
    timings.value = last.timings || {}
  }
}

function persistCurrentSession() {
  saveAskSession(window.localStorage, sessionScope.value, {
    updatedAt: Date.now(),
    context: context.value,
    turns: turns.value,
  })
}

watch(
  sessionScope,
  (nextScope) => {
    if (loading.value) return
    submittedQuestion.value = ''
    errorMessage.value = ''
    notice.value = ''
    restorePersistedSession(nextScope)
  },
  { immediate: true },
)
function accountChanged(event) {
  if (event.key !== 'token' && event.key !== null) return
  stop()
  current = null
  loading.value = false
  submittedQuestion.value = ''
  errorMessage.value = ''
  notice.value = ''
  restorePersistedSession(resolveAskScope(userStore.userInfo, localStorage.getItem('token') || ''))
}
onBeforeUnmount(() => {
  current?.abort()
  window.removeEventListener('storage', accountChanged)
})
function stop() {
  speech.stop()
  current?.abort()
}
function beginRecording() {
  stop()
  record()
}
watch(autoplay, enabled => { if (!enabled) speech.stop() })
const suggestions = [
  '有哪些频道？',
  '根据我的兴趣推荐几篇文章',
  '找几篇关于 AI Agent 的开发实践',
  '最近一周有哪些科技相关的文章？',
  '推荐几篇适合入门 Spring Boot 的内容',
]
const ready = computed(() => question.value.trim().length > 0 && !loading.value && !voiceBusy.value)

watch(
  () => route.query.q,
  (q) => {
    if (!loading.value) question.value = String(q || '').slice(0, 200)
  },
  { immediate: true },
)

onMounted(() => {
  window.addEventListener('storage', accountChanged)
  if (route.query.brief === 'personal') submitQuestion('生成推荐简报', true)
  ai.loadStatus()
  ai.loadProviders().catch(() => {})
})

function clearApi() {
  ai.clear()
  ai.loadStatus()
}

async function submitQuestion(text = question.value, local = false, forceAudio = false) {
  const value = String(text).trim()
  if (!value || loading.value || voiceBusy.value) return
  lastLocal.value = local
  const mode = local ? 'local' : ai.mode
  activeMode.value = mode
  const config = mode === 'custom' ? ai.snapshot() : null
  if ((mode === 'custom' && !config) || (mode === 'platform' && !ai.trialReady)) {
    ai.openSettings()
    return
  }
  contextExpiredNotice.value = false
  message.value = ''
  speech.stop()
  const readAloud = forceAudio || autoplay.value
  timings.value = { asr: asrMs.value }
  asrMs.value = null
  sentAt = null
  if (readAloud) speech.begin()
  question.value = value
  submittedQuestion.value = value
  loading.value = true
  answer.value = ''
  status.value = '正在连接…'
  notice.value = ''
  references.value = []
  errorMessage.value = ''
  const controller = new AbortController()
  current = controller
  const timeout = setTimeout(() => controller.abort('timeout'), 125000)
  try {
    const start = performance.now()
    if (readAloud) sentAt = start
    const bookmark = await askStream(value, mode, config, controller.signal, ({ type, value: data }) => {
      if (controller.signal.aborted) return
      if (type === 'status') status.value = data
      if (type === 'notice') notice.value = data
      if (type === 'delta') {
        if (timings.value.first == null && data.trim()) timings.value.first = Math.round(performance.now() - start)
        answer.value += data
        if (readAloud) speech.push(data)
      }
      if (type === 'references') references.value = data
    }, context.value?.id)
    if (controller.signal.aborted) return
    timings.value.done = Math.round(performance.now() - start)
    context.value = bookmark?.id ? bookmark : null
    turns.value = [
      ...turns.value,
      {
        id: `${Date.now()}-${turns.value.length + 1}`,
        question: value,
        answer: answer.value,
        references: references.value,
        mode,
        degraded: Boolean(notice.value),
        notice: notice.value,
        timings: { ...timings.value },
        createdAt: Date.now(),
      },
    ]
    submittedQuestion.value = ''
    persistCurrentSession()
    if (readAloud) speech.push(spokenTitles.value, true)
  } catch (error) {
    if (current !== controller) return
    speech.stop()
    const message = controller.signal.aborted
      ? controller.signal.reason === 'timeout' ? '搜索超时，请重试。' : '已停止生成。'
      : error.message || '连接中断，请稍后重试。'
    if (answer.value) {
      notice.value = message + ' 以下为部分回答。'
      turns.value = [
        ...turns.value,
        {
          id: `${Date.now()}-${turns.value.length + 1}`,
          question: value,
          answer: answer.value,
          references: references.value,
          mode,
          degraded: true,
          notice: notice.value,
          timings: { ...timings.value },
          createdAt: Date.now(),
        },
      ]
      submittedQuestion.value = ''
      persistCurrentSession()
    } else {
      errorMessage.value = message
    }
  } finally {
    clearTimeout(timeout)
    if (current === controller) {
      current = null
      loading.value = false
      if (mode === 'platform') ai.loadStatus()
    }
  }
}

function reset() {
  if (loading.value) return
  speech.stop()
  cancel()
  context.value = null
  contextExpiredNotice.value = false
  turns.value = []
  clearAskSession(window.localStorage, sessionScope.value)
  sentAt = null
  asrMs.value = null
  timings.value = {}
  answer.value = ''
  submittedQuestion.value = ''
  question.value = ''
  references.value = []
  notice.value = ''
  errorMessage.value = ''
}
</script>

<template>
  <section class="ask-workspace surface">
    <aside class="ask-sidebar">
      <h2>提问工具</h2>

      <button type="button" class="button button-secondary" :disabled="loading" @click="reset">
        <AppIcon name="pen" :size="15" />
        开启新对话
      </button>
      <div class="search-boundary">
        <AppIcon name="shield" :size="18" />
        <span>仅检索已发布的文章<br />输入引用编号可继续追问</span>
      </div>
      <RouterLink class="text-action" to="/search">
        切换关键词搜索
        <AppIcon name="arrow" :size="15" />
      </RouterLink>
    </aside>

    <main class="ask-main">
      <header class="ask-heading">
        <div>
          <h1>你想了解什么？</h1>
          <p>回答附有文章出处，可点开核对；当前会话自动本地保存，刷新不丢失。</p>
        </div>
        <button
          v-if="hasConversation"
          type="button"
          class="button button-secondary new-chat-btn"
          :disabled="loading"
          @click="reset"
        >
          <AppIcon name="pen" :size="14" />
          开启新对话
        </button>
      </header>

      <div class="api-banner">
        <div>
          <strong>{{ ai.mode === 'platform' ? '平台免费体验' : '使用自己的 AI 服务' }}</strong>
          <p v-if="ai.mode === 'custom'">
            {{
              ai.configured
                ? `${providerName} · ${ai.configuration.model} · 使用你的 API 额度`
                : '请先填写自己的 API 配置。'
            }}
          </p>
          <p v-else>
            {{
              ai.statusError ||
              (ai.status?.enabled
                ? `今日剩余 ${ai.status.quota.remaining} / ${ai.status.quota.dailyLimit} 次 · 全站今日剩余 ${ai.status.quota.siteRemaining} 次`
                : '可直接使用本地检索，或配置自己的 API。')
            }}
          </p>
        </div>
        <button class="button button-secondary" :disabled="loading" @click="ai.openSettings()">
          搜索方式 / API 配置
        </button>
        <button v-if="ai.configured" class="text-action" :disabled="loading" @click="clearApi">
          清除密钥
        </button>
      </div>

      <div class="listen-bar">
        <div>
          <strong>我的推荐简报</strong>
          <small>从当前推荐选取最多三篇，附推荐理由。输入主题后可用「仅本地检索」查找相关原文。</small>
        </div>
        <button type="button" class="button button-secondary" :disabled="loading || voiceBusy"
          @click="submitQuestion('生成推荐简报', true)">生成简报</button>
        <button type="button" class="button button-secondary" :disabled="loading || voiceBusy"
          @click="readCommand('播放我的语音简报')">生成并朗读</button>
      </div>

      <div v-if="contextExpiredNotice" class="session-expired-banner" role="status">
        距上次追问已超过 15 分钟，引用上下文已自动过期；历史回答仍完整保留，后续提问将开启新语境。
      </div>

      <div v-if="!hasConversation" class="ask-intro">
        <span class="intro-spark">✦</span>
        <h2>试试这些问题</h2>
        <div class="question-suggestions">
          <button v-for="suggestion in suggestions" :key="suggestion" :disabled="voiceBusy" @click="question = suggestion">
            {{ suggestion }}
            <AppIcon name="external" :size="15" />
          </button>
        </div>
      </div>

      <div v-else class="answer-area" aria-live="polite">
        <div v-for="(turn, tIdx) in turns" :key="turn.id" class="turn-block">
          <div class="question-bubble">{{ turn.question }}</div>

          <p v-if="turn.notice" class="turn-notice" role="status">{{ turn.notice }}</p>

          <article class="answer-content">
            <div class="answer-label-row">
              <div class="answer-label">
                <AppIcon name="spark" :size="18" />
                BOOM AI
              </div>
              <div class="turn-meta">
                <span class="mode-pill" :class="{ degraded: turn.degraded }">
                  {{ modeBadgeText(turn.mode, turn.degraded) }}
                </span>
                <span v-if="turn.createdAt" class="turn-time">{{ formatTurnTime(turn.createdAt) }}</span>
              </div>
            </div>
            <AnswerText :text="turn.answer" />

            <section v-if="turn.references?.length" class="answer-references">
              <div class="references-heading">
                <h2>参考内容</h2>
                <span>{{ turn.references.length }} 篇真实社区文章</span>
              </div>
              <RouterLink
                v-for="(reference, index) in turn.references"
                :key="reference.id"
                class="reference-item"
                :to="{ name: 'read', params: { id: reference.id }, query: { mode: 'ask' },
                  state: { citation: reference.sourceUrl ? null : reference.excerpt || null, citedId: reference.id } }"
              >
                <span class="reference-number">
                  {{ tIdx === turns.length - 1 && !loading && context?.selected ? context.selected : index + 1 }}
                </span>
                <span class="reference-copy">
                  <strong>{{ reference.title }}</strong>
                  <small v-if="reference.recommendationReason">推荐理由 · {{ reference.recommendationReason }}</small>
                  <small v-if="!reference.sourceUrl">{{ reference.excerpt ? '打开并定位正文摘录' : '无精确摘录，打开文章浏览' }}</small>
                  <span>
                    {{
                      reference.sourceUrl
                        ? '站内仅保存来源信息，打开卡片前往原网站阅读。'
                        : reference.excerpt ? '正文摘录 · ' + reference.excerpt : reference.summary || '打开文章查看完整内容'
                    }}
                  </span>
                  <small>
                    {{ reference.sourceName || reference.authorNickname || '社区作者' }}
                    <span v-if="reference.categoryName"> · {{ reference.categoryName }}</span>
                    <span v-if="reference.publishedAt"> · {{ formatTime(reference.publishedAt) }}</span>
                  </small>
                </span>
                <AppIcon name="external" :size="17" />
              </RouterLink>
            </section>

            <p v-else-if="!turn.notice" class="no-references">
              本次没有检索到可引用的站内文章。可以换一个关键词或时间范围再试。
            </p>
            <p v-if="!turn.notice" class="answer-footnote">AI 回答可能存在偏差，重要信息请打开引用文章核对。</p>
          </article>
        </div>

        <template v-if="submittedQuestion">
          <div class="question-bubble">{{ submittedQuestion }}</div>

          <p v-if="notice" class="turn-notice" role="status">{{ notice }}</p>
          <div v-if="loading && !answer" class="answer-loading">
            <div class="answer-label">
              <AppIcon name="spark" :size="18" />
              BOOM AI
            </div>
            <p>{{ status }}</p>
            <el-skeleton :rows="3" animated />
            <span>工具检索和模型生成可能需要一些时间。</span>
          </div>

          <div v-else-if="errorMessage" class="ask-error" role="alert">
            <AppIcon name="refresh" :size="22" />
            <h3>这次没能完成搜索</h3>
            <p>{{ errorMessage }}</p>
            <button class="button button-secondary" @click="submitQuestion(submittedQuestion, lastLocal)">
              重试这次提问
            </button>
            <RouterLink to="/search" class="text-action">也可以使用关键词搜索</RouterLink>
          </div>

          <article v-else class="answer-content">
            <div class="answer-label-row">
              <div class="answer-label">
                <AppIcon name="spark" :size="18" />
                BOOM AI
              </div>
              <span class="mode-pill">{{ modeBadgeText(activeMode, Boolean(notice)) }}</span>
            </div>
            <AnswerText :text="answer" />

            <section v-if="references.length" class="answer-references">
              <div class="references-heading">
                <h2>参考内容</h2>
                <span>{{ references.length }} 篇真实社区文章</span>
              </div>
              <RouterLink
                v-for="(reference, index) in references"
                :key="reference.id"
                class="reference-item"
                :to="{ name: 'read', params: { id: reference.id }, query: { mode: 'ask' },
                  state: { citation: reference.sourceUrl ? null : reference.excerpt || null, citedId: reference.id } }"
              >
                <span class="reference-number">{{ index + 1 }}</span>
                <span class="reference-copy">
                  <strong>{{ reference.title }}</strong>
                  <small v-if="reference.recommendationReason">推荐理由 · {{ reference.recommendationReason }}</small>
                  <small v-if="!reference.sourceUrl">{{ reference.excerpt ? '打开并定位正文摘录' : '无精确摘录，打开文章浏览' }}</small>
                  <span>
                    {{
                      reference.sourceUrl
                        ? '站内仅保存来源信息，打开卡片前往原网站阅读。'
                        : reference.excerpt ? '正文摘录 · ' + reference.excerpt : reference.summary || '打开文章查看完整内容'
                    }}
                  </span>
                  <small>
                    {{ reference.sourceName || reference.authorNickname || '社区作者' }}
                    <span v-if="reference.categoryName"> · {{ reference.categoryName }}</span>
                    <span v-if="reference.publishedAt"> · {{ formatTime(reference.publishedAt) }}</span>
                  </small>
                </span>
                <AppIcon name="external" :size="17" />
              </RouterLink>
            </section>
          </article>
        </template>
      </div>

      <div v-if="context && !loading" class="follow-row">
        <span>上轮共 {{ context.count }} 篇{{ context.selected ? ' · 当前第 ' + context.selected + ' 篇' : '' }}</span>
        <button v-if="context.more" class="text-action" :disabled="voiceBusy"
          @click="readCommand('继续读下去')">继续读下去</button>
        <button v-if="context.selected && context.selected < context.count" class="text-action"
          :disabled="voiceBusy" @click="readCommand('下一篇')">读下一篇</button>
        <button v-for="n in Math.min(3, context.count)" :key="n" class="text-action"
          :disabled="voiceBusy" @click="readCommand('读第' + n + '篇')">读第 {{ n }} 篇</button>
        <small>可输入“第二篇讲了什么”，选择仅本地检索。引用保留 15 分钟。</small>
      </div>
      <details v-if="timings.first != null || timings.done != null" class="latencies">
        <summary>本轮耗时</summary>
        <span v-if="timings.asr != null">转写往返 {{ timings.asr }} ms</span>
        <span v-if="timings.first != null">首段文字 {{ timings.first }} ms</span>
        <span v-if="timings.done != null">回答完成 {{ timings.done }} ms</span>
        <span v-if="timings.speech != null">朗读开始 {{ timings.speech }} ms</span>
        <small>转写单独计时，其余从发送问题开始。朗读时间取浏览器开始事件，不代表实际出声。</small>
      </details>

      <form class="ask-composer" @submit.prevent="submitQuestion()">
        <label class="sr-only" for="ai-question">向 AI 提问</label>
        <textarea
          id="ai-question"
          v-model="question"
          :disabled="loading || voiceBusy"
          maxlength="200"
          rows="3"
          placeholder="例如：帮我找几篇关于 Spring Boot 的 Agent 开发实践"
          @keydown.ctrl.enter.prevent="submitQuestion()"
        ></textarea>
        <div class="voice-controls">
          <button v-if="phase === 'idle'" type="button" class="text-action" @click="beginRecording">
            {{ loading || speaking ? '打断并录音' : '语音输入' }}
          </button>
          <button v-if="phase === 'recording'" type="button" class="text-action recording" @click="finish">
            结束录音 · {{ seconds }}/20 秒
          </button>
          <span v-if="phase === 'permission'">等待麦克风授权…</span>
          <span v-if="phase === 'processing'">正在转写…</span>
          <button v-if="voiceBusy" type="button" class="text-action" @click="cancel">取消</button>
          <label><input v-model="autoplay" type="checkbox" :disabled="loading" /> 自动朗读回答</label>
          <button v-if="speaking" type="button" class="text-action" @click="speech.stop()">停止朗读</button>
          <button v-else-if="answer && !loading && !voiceBusy" type="button" class="text-action" @click="manualReplay">朗读回答</button>
        </div>
        <p class="voice-note" role="status">{{ message || '录音发往 BOOM 服务器离线转写，确认后才发送问题。' }}</p>
        <div class="composer-footer">
          <span>{{ question.length }}/200 · Ctrl + Enter 发送</span>
          <button v-if="loading" type="button" class="button button-secondary" @click="stop">停止生成</button>
          <button v-else type="button" class="text-action" :disabled="!ready" @click="submitQuestion(question, true)">仅本地检索</button>
          <button v-if="!loading" class="button button-primary" type="submit" :disabled="!ready">
            发送问题
            <AppIcon name="arrow" :size="17" />
          </button>
        </div>
      </form>
    </main>
  </section>
  <AiSettingsDialog :busy="loading" />
</template>

<style scoped>
.api-banner {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 15px 18px;
  margin-top: 22px;
  background: var(--soft);
  border: 1px solid rgba(0, 102, 255, 0.14);
  border-radius: 14px;
}

.api-banner > div {
  flex: 1;
  min-width: 180px;
}

.api-banner strong {
  font-size: 13px;
  font-weight: 700;
  color: var(--brand);
}

.api-banner p {
  font-size: 11.5px;
  line-height: 1.75;
  color: var(--muted);
  margin: 4px 0 0;
  overflow-wrap: anywhere;
}

.api-banner .button {
  font-size: 12px;
  white-space: nowrap;
}

.api-banner > .text-action {
  font-size: 11.5px;
}

.ask-workspace {
  display: grid;
  grid-template-columns: 248px minmax(0, 1fr);
  max-width: 1210px;
  margin: 0 auto;
  min-height: 720px;
  overflow: hidden;
  border-radius: 20px;
}

.ask-sidebar {
  padding: 34px 26px;
  background: rgba(15, 23, 42, 0.03);
  border-right: 1px solid var(--line);
}

.ask-sidebar h2 {
  font-size: 28px;
  line-height: 1.38;
  font-weight: 800;
  letter-spacing: -0.8px;
  margin: 12px 0;
  color: var(--ink);
}

.ask-sidebar > p {
  font-size: 12.5px;
  color: var(--muted);
  line-height: 1.85;
}

.ask-sidebar > .button {
  width: 100%;
  margin-top: 18px;
}

.search-boundary {
  display: flex;
  gap: 9px;
  font-size: 11.5px;
  line-height: 1.85;
  color: var(--muted);
  margin: 56px 0 28px;
  align-items: flex-start;
}

.search-boundary > svg {
  margin-top: 3px;
  color: var(--brand);
}

.ask-sidebar > .text-action {
  font-size: 12px;
}

.ask-main {
  width: 100%;
  max-width: 850px;
  min-width: 0;
  margin: auto;
  padding: 36px 45px;
}

.ask-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.ask-heading h1 {
  font-size: 30px;
  letter-spacing: -0.9px;
  font-weight: 800;
  margin: 7px 0 8px;
  color: var(--ink);
}

.ask-heading p {
  font-size: 13px;
  color: var(--muted);
  margin: 0;
}

.new-chat-btn {
  margin-top: 8px;
  font-size: 12.5px;
  white-space: nowrap;
}

.session-expired-banner {
  margin: 14px 0 4px;
  padding: 10px 14px;
  border-radius: 12px;
  background: rgba(217, 119, 6, 0.1);
  border: 1px solid rgba(217, 119, 6, 0.24);
  color: #b45309;
  font-size: 12.5px;
  line-height: 1.6;
}

:global(.boom-dark) .session-expired-banner {
  background: rgba(251, 191, 36, 0.12);
  border-color: rgba(251, 191, 36, 0.26);
  color: #fcd34d;
}

.turn-block + .turn-block {
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px solid var(--border);
}

.answer-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}

.turn-meta {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mode-pill {
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  border: 1px solid var(--accent-ring);
  font-size: 11px;
  font-weight: 650;
}

.mode-pill.degraded {
  background: rgba(217, 119, 6, 0.12);
  color: #b45309;
  border-color: rgba(217, 119, 6, 0.25);
}

:global(.boom-dark) .mode-pill.degraded {
  background: rgba(251, 191, 36, 0.14);
  color: #fcd34d;
  border-color: rgba(251, 191, 36, 0.28);
}

.turn-time {
  font-size: 11px;
  color: var(--muted);
}

.turn-notice {
  font-size: 12.5px;
  color: var(--sub);
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  padding: 8px 12px;
  border-radius: 10px;
  margin: 0 0 12px;
}

.ask-intro {
  padding: 34px 0 30px;
}

.intro-spark {
  font-size: 32px;
  color: var(--brand);
}

.ask-intro h2 {
  font-size: 19px;
  font-weight: 700;
  margin: 8px 0 18px;
  color: var(--ink);
}

.question-suggestions {
  display: grid;
  gap: 10px;
}

.question-suggestions button {
  border: 1px solid var(--border);
  background: var(--surface-subtle);
  border-radius: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  padding: 13px 16px;
  font-size: 13px;
  font-weight: 600;
  text-align: left;
  color: var(--ink);
  cursor: pointer;
  transition: all 0.18s ease;
}

.question-suggestions button:hover {
  background: var(--surface);
  border-color: var(--accent);
  color: var(--accent);
  transform: translateX(2px);
}

.answer-area {
  padding-top: 20px;
}

.question-bubble {
  max-width: 87%;
  width: fit-content;
  margin: 12px 0 20px auto;
  background: var(--accent);
  color: #ffffff;
  padding: 12px 18px;
  border-radius: 16px 16px 4px 16px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 13.5px;
  font-weight: 500;
}

.answer-label {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 12.5px;
  color: var(--brand);
  font-weight: 700;
}

.references-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.references-heading h2 {
  font-size: 13.5px;
  font-weight: 700;
  margin: 0;
  color: var(--ink);
}

.references-heading > span {
  font-size: 11px;
  color: var(--muted);
}

.reference-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 16px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  border-radius: 12px;
  text-decoration: none;
  margin-top: 9px;
  transition: all 0.18s ease;
}

.reference-item:hover {
  border-color: var(--accent);
  background: var(--surface);
  transform: translateY(-1px);
}

.reference-number {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  background: var(--soft);
  color: var(--brand);
  border-radius: 8px;
  font-size: 11.5px;
  font-weight: 700;
  flex-shrink: 0;
}

.reference-copy {
  flex: 1;
  min-width: 0;
}

.reference-copy strong {
  display: block;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}

.reference-copy > span {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.75;
  margin: 5px 0;
}

.reference-copy small {
  font-size: 11px;
  color: var(--muted);
}

.reference-item > svg {
  color: var(--muted);
  margin-top: 4px;
}

.answer-footnote,
.no-references {
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.85;
  margin: 16px 0;
}

.answer-loading {
  padding: 8px 0 25px;
}

.answer-loading > p {
  color: var(--text);
  font-size: 13px;
  margin: 12px 0 20px;
}

.answer-loading > span {
  display: block;
  margin-top: 18px;
  color: var(--muted);
  font-size: 11.5px;
}

.ask-error {
  padding: 20px;
  border: 1px solid rgba(239, 68, 68, 0.2);
  border-radius: 14px;
  background: rgba(254, 242, 242, 0.8);
  margin-bottom: 24px;
}

.ask-error > svg {
  color: #ef4444;
}

.ask-error h3 {
  font-size: 16px;
  font-weight: 700;
  margin: 10px 0 5px;
}

.ask-error p {
  font-size: 13px;
  color: var(--muted);
}

.ask-error .text-action {
  font-size: 12px;
  margin-left: 16px;
}

.listen-bar, .follow-row {
  display: flex; align-items: center; gap: 8px 16px; flex-wrap: wrap;
  padding: 14px 16px; margin: 14px 0; background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 14px; font-size: 13px;
}
.listen-bar { justify-content: space-between; }
.listen-bar small, .follow-row small, .latencies small {
  display: block; color: var(--muted); margin-top: 4px; font-size: 12px; line-height: 1.6;
}
.follow-row small { width: 100%; }
.latencies { font-size: 12px; margin: 10px 0; color: var(--muted); }
.latencies summary { cursor: pointer; }
.latencies span { display: inline-block; margin: 6px 16px 0 0; font-variant-numeric: tabular-nums; }
.ask-composer {
  border: 1px solid var(--line-strong);
  border-radius: 16px;
  padding: 14px 16px;
  background: var(--surface);
  margin-top: 16px;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.ask-composer:focus-within {
  border-color: var(--brand);
  box-shadow: 0 0 0 3px rgba(0, 102, 255, 0.12);
}

.ask-composer textarea {
  resize: vertical;
  min-height: 75px;
  max-height: 250px;
  border: 0;
  background: none;
  padding: 3px;
  width: 100%;
  color: var(--ink);
  outline: none;
  font-size: 13.5px;
  line-height: 1.75;
}

.voice-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; font-size: 13px; }
.voice-controls label { display: flex; align-items: center; gap: 4px; cursor: pointer; }
.voice-controls input { accent-color: var(--brand); }
.voice-controls .recording { color: #ae312a; }
.voice-note { margin: 6px 0 0; font-size: 12px; color: var(--muted); }
.composer-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  margin-top: 8px;
}

.composer-footer > span {
  font-size: 11px;
  color: var(--muted);
}

.composer-footer .button {
  font-size: 12.5px;
  padding: 8px 16px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
