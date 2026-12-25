<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  Newspaper,
  Sparkles,
  Cpu,
  Calendar,
  Layers,
  BookOpen,
  ExternalLink,
  RefreshCw,
  Clock,
  FileText,
  Volume2,
  Square,
  Download,
} from '@lucide/vue'
import { listDigests, getDigestDetail, generateDigest } from '@/api/digest'
import { useUserStore } from '@/stores/user'
import { useAiSettingsStore } from '@/stores/aiSettings'
import { useVoice } from '@/composables/useVoice'
import {
  ALL_CHANNEL,
  buildDigestFilename,
  buildDigestMarkdown,
  buildDigestSpeechText,
  extractDigestChannels,
  filterDigestGroups,
  groupDigestItems,
} from '@/utils/digestTools'
import { formatTime } from '@/utils/format'

const router = useRouter()
const user = useUserStore()
const aiSettings = useAiSettingsStore()

const isAdmin = computed(() => user.userInfo?.role === 1)

const filterType = ref('all')
const digests = ref([])
const activeId = ref(null)
const activeDigest = ref(null)
const loadingList = ref(false)
const loadingDetail = ref(false)
const generatingType = ref('')
const loadError = ref('')
const selectedChannel = ref(ALL_CHANNEL)

const { replay, speaking, speech, message: voiceMessage } = useVoice(ref(''), ref(''), () => {})

const tabs = [
  { key: 'all', label: '全部期数' },
  { key: 'daily', label: '每日精选' },
  { key: 'weekly', label: '每周周报' },
]

function parseItems(digest) {
  if (!digest) return []
  if (Array.isArray(digest.items)) return digest.items
  if (!digest.itemsJson) return []
  try {
    const parsed = JSON.parse(digest.itemsJson)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

const activeItems = computed(() => parseItems(activeDigest.value))

const groupedItems = computed(() => groupDigestItems(activeItems.value))
const channelFilters = computed(() => extractDigestChannels(activeItems.value))
const filteredGroupedItems = computed(() =>
  filterDigestGroups(groupedItems.value, selectedChannel.value),
)
const visibleItemCount = computed(() =>
  filteredGroupedItems.value.reduce((sum, g) => sum + g.items.length, 0),
)
const speechText = computed(() => buildDigestSpeechText(activeDigest.value, activeItems.value))

function toggleDigestSpeech() {
  if (speaking.value) {
    speech.stop()
    return
  }
  if (!speechText.value) return
  replay(speechText.value)
}

function exportMarkdown() {
  if (!activeDigest.value) return
  const content = buildDigestMarkdown(activeDigest.value, activeItems.value, formatTime)
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = buildDigestFilename(activeDigest.value)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  ElMessage.success('已导出本期周报 Markdown')
}

const originalCount = computed(
  () => activeItems.value.filter((i) => i.articleType === 'original').length,
)
const linkCount = computed(() => activeItems.value.length - originalCount.value)

function periodLabel(type) {
  return type === 'weekly' ? '每周周报' : '每日精选'
}

function modeLabel(mode) {
  return mode === 'llm' ? 'AI 机器人汇总' : '本地抽取降级'
}

function fallbackReasonText(reason) {
  if (!reason) return ''
  if (reason === 'llm_unconfigured') return '当前未配置模型 API，已自动切换本地规则抽取'
  if (reason === 'llm_timeout') return '模型调用超时，已平滑降级为本地规则抽取'
  if (reason === 'llm_empty_response') return '模型返回内容为空，已平滑降级为本地规则抽取'
  if (reason === 'empty_corpus') return '当前窗口暂无已发布文章'
  return `降级原因：${reason}`
}

/**
 * Pure structured Markdown block parser (XSS-safe; renders via Vue template without v-html).
 */
function parseInlineSegments(text) {
  const segments = []
  const re = /\*\*(.+?)\*\*|`([^`]+)`/g
  let last = 0
  let match
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) {
      segments.push({ type: 'text', value: text.slice(last, match.index) })
    }
    if (match[1] !== undefined) {
      segments.push({ type: 'strong', value: match[1] })
    } else if (match[2] !== undefined) {
      segments.push({ type: 'code', value: match[2] })
    }
    last = re.lastIndex
  }
  if (last < text.length) {
    segments.push({ type: 'text', value: text.slice(last) })
  }
  return segments
}

const markdownBlocks = computed(() => {
  const raw = activeDigest.value?.summaryMd || ''
  if (!raw.trim()) return []
  const lines = raw.split(/\r?\n/)
  const blocks = []
  let listItems = []

  function flushList() {
    if (listItems.length) {
      blocks.push({ type: 'ul', items: listItems })
      listItems = []
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) {
      flushList()
      continue
    }
    if (line.startsWith('### ')) {
      flushList()
      blocks.push({ type: 'h3', text: line.slice(4).trim() })
    } else if (line.startsWith('## ')) {
      flushList()
      blocks.push({ type: 'h2', text: line.slice(3).trim() })
    } else if (line.startsWith('# ')) {
      flushList()
      blocks.push({ type: 'h2', text: line.slice(2).trim() })
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      listItems.push(parseInlineSegments(line.slice(2).trim()))
    } else {
      flushList()
      blocks.push({ type: 'p', segments: parseInlineSegments(line) })
    }
  }
  flushList()
  return blocks
})

async function fetchList(preferId = null) {
  loadingList.value = true
  loadError.value = ''
  try {
    const res = await listDigests({ periodType: filterType.value, limit: 30 })
    const rows = Array.isArray(res.data) ? res.data : []
    digests.value = rows
    if (!rows.length) {
      activeId.value = null
      activeDigest.value = null
      return
    }
    const target =
      (preferId && rows.find((d) => d.id === preferId)) ||
      (activeId.value && rows.find((d) => d.id === activeId.value)) ||
      rows[0]
    activeId.value = target.id
    activeDigest.value = target
  } catch {
    loadError.value = '加载社区周报列表失败，请稍后重试'
  } finally {
    loadingList.value = false
  }
}

async function selectDigest(item) {
  if (!item?.id) return
  activeId.value = item.id
  activeDigest.value = item
  loadingDetail.value = true
  try {
    const res = await getDigestDetail(item.id)
    if (res.data && activeId.value === item.id) {
      activeDigest.value = res.data
    }
  } catch {
    // Keep already-loaded summary from list payload.
  } finally {
    loadingDetail.value = false
  }
}

async function triggerGenerate(periodType) {
  if (generatingType.value) return
  generatingType.value = periodType
  try {
    const payload = { periodType, force: true }
    const customAi = aiSettings.snapshot()
    if (customAi) payload.aiConfig = customAi
    const res = await generateDigest(payload)
    const created = res.data
    ElMessage.success(
      `${periodType === 'weekly' ? '本周周报' : '今日日报'}已更新（${
        created?.mode === 'llm' ? 'AI 机器人汇总' : '本地抽取降级'
      }）`,
    )
    if (filterType.value !== 'all' && filterType.value !== periodType) {
      filterType.value = 'all'
    } else {
      await fetchList(created?.id || null)
    }
    if (created?.id) {
      activeId.value = created.id
      activeDigest.value = created
    }
  } catch {
    // Request interceptor handles message
  } finally {
    generatingType.value = ''
  }
}

function openArticle(item) {
  if (!item?.id) return
  router.push(`/read/${item.id}`)
}

watch(activeId, () => {
  selectedChannel.value = ALL_CHANNEL
  speech.stop()
  voiceMessage.value = ''
})
watch(filterType, () => {
  selectedChannel.value = ALL_CHANNEL
  speech.stop()
  voiceMessage.value = ''
  fetchList()
})
onMounted(() => fetchList())
</script>

<template>
  <section class="digest-page">
    <header class="digest-header surface">
      <div class="header-copy">
        <div class="header-title-row">
          <span class="header-icon"><Newspaper :size="20" /></span>
          <div>
            <h1>社区周报</h1>
            <p>每日定时自动收集全站跨频道原创长文与外部精选资讯，生成结构化导读与分频道速览。</p>
          </div>
        </div>
      </div>

      <div class="header-actions">
        <div class="filter-pills" role="tablist" aria-label="期数周期筛选">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            role="tab"
            :aria-selected="filterType === tab.key"
            class="pill-btn"
            :class="{ active: filterType === tab.key }"
            @click="filterType = tab.key"
          >
            {{ tab.label }}
          </button>
        </div>

        <div v-if="isAdmin" class="admin-triggers">
          <button
            type="button"
            class="action-btn secondary"
            :disabled="Boolean(generatingType)"
            @click="triggerGenerate('daily')"
          >
            <RefreshCw :size="15" :class="{ spin: generatingType === 'daily' }" />
            <span>{{ generatingType === 'daily' ? '生成中…' : '立即生成今日日报' }}</span>
          </button>
          <button
            type="button"
            class="action-btn primary"
            :disabled="Boolean(generatingType)"
            @click="triggerGenerate('weekly')"
          >
            <Sparkles :size="15" :class="{ spin: generatingType === 'weekly' }" />
            <span>{{ generatingType === 'weekly' ? '生成中…' : '立即生成本周周报' }}</span>
          </button>
        </div>
      </div>
    </header>

    <div v-if="loadError" class="surface empty-card">
      <p>{{ loadError }}</p>
      <button type="button" class="action-btn secondary" @click="fetchList()">重新加载</button>
    </div>

    <div v-else-if="!loadingList && !digests.length" class="surface empty-card">
      <Newspaper :size="32" class="empty-icon" />
      <h2>暂无已生成的社区日报/周报</h2>
      <p>机器人会在每日 08:00 自动收集全站精选内容并持久化归档。</p>
      <button
        v-if="isAdmin"
        type="button"
        class="action-btn primary"
        :disabled="Boolean(generatingType)"
        @click="triggerGenerate('daily')"
      >
        <Sparkles :size="15" />
        <span>立即生成首期日报</span>
      </button>
    </div>

    <div v-else class="digest-workspace" v-loading="loadingList">
      <aside class="issue-rail surface" aria-label="历史期数列表">
        <div class="rail-head">
          <span>历史归档</span>
          <span class="rail-count">{{ digests.length }} 期</span>
        </div>
        <div class="issue-list">
          <button
            v-for="item in digests"
            :key="item.id"
            type="button"
            class="issue-item"
            :class="{ active: item.id === activeId }"
            @click="selectDigest(item)"
          >
            <div class="issue-top">
              <span class="period-tag" :class="item.periodType">
                {{ periodLabel(item.periodType) }}
              </span>
              <span class="period-key">{{ item.periodKey }}</span>
            </div>
            <div class="issue-title">{{ item.title }}</div>
            <div class="issue-meta">
              <span>{{ item.articleCount }} 篇 · {{ item.channelCount }} 频道</span>
              <span class="mode-dot" :class="item.mode">
                {{ item.mode === 'llm' ? 'AI 汇总' : '本地抽取' }}
              </span>
            </div>
          </button>
        </div>
      </aside>

      <article v-if="activeDigest" class="digest-reader" v-loading="loadingDetail">
        <section class="reader-hero surface">
          <div class="hero-top-row">
            <div class="hero-badges">
              <span class="period-tag lg" :class="activeDigest.periodType">
                {{ periodLabel(activeDigest.periodType) }}
              </span>
              <span class="mode-badge" :class="activeDigest.mode">
                <Sparkles v-if="activeDigest.mode === 'llm'" :size="13" />
                <Cpu v-else :size="13" />
                <span>{{ modeLabel(activeDigest.mode) }}</span>
              </span>
              <span v-if="activeDigest.fallbackReason" class="fallback-note">
                {{ fallbackReasonText(activeDigest.fallbackReason) }}
              </span>
            </div>

            <div class="hero-tools">
              <button
                type="button"
                class="tool-btn"
                :class="{ active: speaking }"
                :disabled="!speechText"
                @click="toggleDigestSpeech"
              >
                <Square v-if="speaking" :size="13" fill="currentColor" />
                <Volume2 v-else :size="14" />
                <span>{{ speaking ? '停止朗读' : '朗读本期周报' }}</span>
              </button>
              <button
                type="button"
                class="tool-btn"
                @click="exportMarkdown"
              >
                <Download :size="14" />
                <span>导出 Markdown</span>
              </button>
            </div>
          </div>

          <div v-if="voiceMessage" class="voice-status" role="status">{{ voiceMessage }}</div>

          <h2 class="reader-title">{{ activeDigest.title }}</h2>

          <div class="reader-metrics">
            <div class="metric-chip">
              <Calendar :size="14" />
              <span>期号 {{ activeDigest.periodKey }}</span>
            </div>
            <div class="metric-chip">
              <Clock :size="14" />
              <span>生成于 {{ formatTime(activeDigest.generatedAt) }}</span>
            </div>
            <div class="metric-chip">
              <FileText :size="14" />
              <span>收录 {{ activeDigest.articleCount }} 篇（原创 {{ originalCount }} / 外链 {{ linkCount }}）</span>
            </div>
            <div class="metric-chip">
              <Layers :size="14" />
              <span>覆盖 {{ activeDigest.channelCount }} 个频道</span>
            </div>
          </div>

          <div class="markdown-body">
            <template v-for="(block, idx) in markdownBlocks" :key="idx">
              <h3 v-if="block.type === 'h2'" class="md-h2">{{ block.text }}</h3>
              <h4 v-else-if="block.type === 'h3'" class="md-h3">{{ block.text }}</h4>
              <ul v-else-if="block.type === 'ul'" class="md-list">
                <li v-for="(li, liIdx) in block.items" :key="liIdx">
                  <template v-for="(seg, sIdx) in li" :key="sIdx">
                    <strong v-if="seg.type === 'strong'">{{ seg.value }}</strong>
                    <code v-else-if="seg.type === 'code'">{{ seg.value }}</code>
                    <template v-else>{{ seg.value }}</template>
                  </template>
                </li>
              </ul>
              <p v-else class="md-p">
                <template v-for="(seg, sIdx) in block.segments" :key="sIdx">
                  <strong v-if="seg.type === 'strong'">{{ seg.value }}</strong>
                  <code v-else-if="seg.type === 'code'">{{ seg.value }}</code>
                  <template v-else>{{ seg.value }}</template>
                </template>
              </p>
            </template>
          </div>
        </section>

        <section v-if="groupedItems.length" class="curated-section">
          <div class="section-head-row">
            <div class="section-head">
              <BookOpen :size="17" />
              <h3>
                分频道精选卡片（{{
                  selectedChannel === ALL_CHANNEL
                    ? `${activeItems.length} 篇`
                    : `${selectedChannel} · ${visibleItemCount} / ${activeItems.length} 篇`
                }}）
              </h3>
            </div>
            <div class="channel-filter-bar" role="tablist" aria-label="按频道筛选精选条目">
              <button
                v-for="cf in channelFilters"
                :key="cf.channel"
                type="button"
                role="tab"
                class="channel-filter-pill"
                :class="{ active: selectedChannel === cf.channel }"
                :aria-selected="selectedChannel === cf.channel"
                @click="selectedChannel = cf.channel"
              >
                <span>{{ cf.channel }}</span>
                <span class="cf-count">{{ cf.count }}</span>
              </button>
            </div>
          </div>

          <div v-for="group in filteredGroupedItems" :key="group.channel" class="channel-group">
            <div class="channel-bar">
              <span class="channel-pill">{{ group.channel }}</span>
              <span class="channel-count">{{ group.items.length }} 篇</span>
            </div>

            <div class="cards-grid">
              <div
                v-for="card in group.items"
                :key="card.id"
                class="digest-card surface"
              >
                <div class="card-top">
                  <span class="type-pill" :class="card.articleType">
                    {{ card.articleType === 'original' ? '站内原创' : '精选外链' }}
                  </span>
                  <span class="card-source">{{ card.source || card.author }}</span>
                </div>

                <button type="button" class="card-title-btn" @click="openArticle(card)">
                  {{ card.title }}
                </button>

                <p v-if="card.summary" class="card-summary">{{ card.summary }}</p>

                <div class="card-reason">{{ card.reason }}</div>

                <div class="card-foot">
                  <button type="button" class="read-link" @click="openArticle(card)">
                    站内阅读
                  </button>
                  <a
                    v-if="card.articleType === 'link' && card.url && card.url.startsWith('http')"
                    :href="card.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="ext-link"
                  >
                    <span>原文出处</span>
                    <ExternalLink :size="13" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>
      </article>
    </div>
  </section>
</template>

<style scoped>
.digest-page {
  display: grid;
  gap: 18px;
  max-width: 1280px;
  margin: 0 auto;
}

.digest-header {
  padding: 20px 24px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.header-title-row {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}

.header-icon {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: var(--accent-soft);
  color: var(--accent);
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.header-copy h1 {
  margin: 0 0 4px;
  font-size: 22px;
  font-weight: 750;
  color: var(--ink);
}

.header-copy p {
  margin: 0;
  font-size: 13.5px;
  color: var(--muted);
  line-height: 1.5;
}

.header-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.filter-pills {
  display: inline-flex;
  padding: 3px;
  border-radius: 11px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  gap: 2px;
}

.pill-btn {
  border: 0;
  background: transparent;
  color: var(--sub);
  font-size: 13px;
  font-weight: 500;
  padding: 6px 12px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.pill-btn.active {
  background: var(--surface);
  color: var(--accent);
  font-weight: 650;
  box-shadow: var(--shadow-xs);
}

.admin-triggers {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 14px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
}

.action-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.action-btn.primary {
  background: var(--btn-primary, #2563eb);
  border: 1px solid var(--btn-primary, #2563eb);
  color: #ffffff;
}

.action-btn.primary:hover:not(:disabled) {
  background: var(--btn-primary-hover, #1d4ed8);
}

.action-btn.secondary {
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  color: var(--ink);
}

.action-btn.secondary:hover:not(:disabled) {
  border-color: var(--line-strong);
  background: var(--surface-hover);
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.empty-card {
  padding: 56px 24px;
  text-align: center;
  display: grid;
  justify-items: center;
  gap: 10px;
}

.empty-icon {
  color: var(--muted);
}

.empty-card h2 {
  margin: 0;
  font-size: 17px;
  color: var(--ink);
}

.empty-card p {
  margin: 0;
  font-size: 13.5px;
  color: var(--muted);
}

.digest-workspace {
  display: grid;
  grid-template-columns: 296px minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}

.issue-rail {
  padding: 14px;
  position: sticky;
  top: 78px;
  max-height: calc(100vh - 100px);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 6px 8px;
  border-bottom: 1px solid var(--border);
  font-size: 12.5px;
  font-weight: 650;
  color: var(--muted);
}

.rail-count {
  font-family: var(--font-mono);
  font-size: 12px;
}

.issue-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
  padding-right: 2px;
}

.issue-item {
  width: 100%;
  text-align: left;
  padding: 11px 12px;
  border-radius: 12px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink);
  cursor: pointer;
  display: grid;
  gap: 6px;
  transition: background 0.14s ease, border-color 0.14s ease;
}

.issue-item:hover {
  background: var(--surface-subtle);
}

.issue-item.active {
  background: var(--accent-soft);
  border-color: var(--accent-ring, rgba(37, 99, 235, 0.25));
}

.issue-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.period-tag {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 650;
}

.period-tag.lg {
  padding: 4px 10px;
  font-size: 12px;
}

.period-tag.daily {
  background: rgba(37, 99, 235, 0.12);
  color: var(--accent);
}

.period-tag.weekly {
  background: rgba(124, 58, 237, 0.14);
  color: #7c3aed;
}

:global(.boom-dark) .period-tag.weekly {
  color: #c4b5fd;
  background: rgba(167, 139, 250, 0.16);
}

.period-key {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--muted);
}

.issue-title {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--ink);
  line-height: 1.4;
}

.issue-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--muted);
}

.mode-dot.llm {
  color: var(--success, #059669);
  font-weight: 600;
}

.mode-dot.extractive_fallback {
  color: #d97706;
  font-weight: 600;
}

:global(.boom-dark) .mode-dot.extractive_fallback {
  color: #fbbf24;
}

.digest-reader {
  display: grid;
  gap: 18px;
  min-width: 0;
}

.reader-hero {
  padding: 24px 28px;
  display: grid;
  gap: 16px;
}

.hero-top-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
}

.hero-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.hero-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.tool-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--surface-subtle);
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.tool-btn:hover:not(:disabled) {
  border-color: var(--accent-ring);
  background: var(--accent-soft);
  color: var(--accent);
}

.tool-btn.active {
  border-color: var(--accent);
  background: var(--accent);
  color: #ffffff;
}

.tool-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.voice-status {
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  font-size: 12.5px;
  color: var(--sub);
}

.mode-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 650;
}

.mode-badge.llm {
  background: rgba(5, 150, 105, 0.12);
  color: #047857;
}

:global(.boom-dark) .mode-badge.llm {
  background: rgba(52, 211, 153, 0.15);
  color: #34d399;
}

.mode-badge.extractive_fallback {
  background: rgba(217, 119, 6, 0.12);
  color: #b45309;
}

:global(.boom-dark) .mode-badge.extractive_fallback {
  background: rgba(251, 191, 36, 0.14);
  color: #fbbf24;
}

.fallback-note {
  font-size: 12px;
  color: var(--muted);
}

.reader-title {
  margin: 0;
  font-size: 24px;
  font-weight: 750;
  color: var(--ink);
  letter-spacing: -0.02em;
}

.reader-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
}

.metric-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--sub);
}

.markdown-body {
  display: grid;
  gap: 10px;
  line-height: 1.75;
  color: var(--text);
  font-size: 14.5px;
}

.md-h2 {
  margin: 10px 0 2px;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink);
  padding-bottom: 6px;
  border-bottom: 1px solid var(--border);
}

.md-h3 {
  margin: 6px 0 0;
  font-size: 14.5px;
  font-weight: 650;
  color: var(--accent);
}

.md-p {
  margin: 0;
}

.md-list {
  margin: 0;
  padding-left: 20px;
  display: grid;
  gap: 6px;
}

.md-list li strong,
.md-p strong {
  color: var(--ink);
  font-weight: 650;
}

.md-list code,
.md-p code {
  font-family: var(--font-mono);
  font-size: 12.5px;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--surface-subtle);
}

.curated-section {
  display: grid;
  gap: 16px;
}

.section-head-row {
  display: grid;
  gap: 10px;
}

.section-head {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ink);
}

.channel-filter-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.channel-filter-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--sub);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.channel-filter-pill:hover {
  border-color: var(--line-strong);
  color: var(--ink);
}

.channel-filter-pill.active {
  background: var(--accent-soft);
  border-color: var(--accent-ring);
  color: var(--accent);
}

.cf-count {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  opacity: 0.78;
}

.section-head h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
}

.channel-group {
  display: grid;
  gap: 10px;
}

.channel-bar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.channel-pill {
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 12px;
  font-weight: 650;
}

.channel-count {
  font-size: 12px;
  color: var(--muted);
}

.cards-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.digest-card {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.digest-card:hover {
  border-color: var(--line-strong);
  box-shadow: var(--shadow-sm);
}

.card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.type-pill {
  font-size: 11px;
  font-weight: 650;
  padding: 2px 7px;
  border-radius: 6px;
}

.type-pill.original {
  background: rgba(5, 150, 105, 0.12);
  color: #047857;
}

:global(.boom-dark) .type-pill.original {
  background: rgba(52, 211, 153, 0.15);
  color: #34d399;
}

.type-pill.link {
  background: var(--surface-subtle);
  color: var(--sub);
}

.card-source {
  font-size: 12px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-title-btn {
  border: 0;
  background: transparent;
  padding: 0;
  text-align: left;
  font-size: 15px;
  font-weight: 680;
  color: var(--ink);
  line-height: 1.45;
  cursor: pointer;
}

.card-title-btn:hover {
  color: var(--accent);
}

.card-summary {
  margin: 0;
  font-size: 13px;
  color: var(--sub);
  line-height: 1.6;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.card-reason {
  font-size: 12px;
  color: var(--muted);
  background: var(--surface-subtle);
  padding: 5px 9px;
  border-radius: 8px;
}

.card-foot {
  margin-top: auto;
  padding-top: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid var(--border);
}

.read-link {
  border: 0;
  background: transparent;
  padding: 0;
  color: var(--accent);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.read-link:hover {
  text-decoration: underline;
}

.ext-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  color: var(--muted);
  text-decoration: none;
}

.ext-link:hover {
  color: var(--ink);
}

@media (max-width: 1040px) {
  .digest-workspace {
    grid-template-columns: 1fr;
  }
  .issue-rail {
    position: static;
    max-height: 280px;
  }
}

@media (max-width: 720px) {
  .cards-grid {
    grid-template-columns: 1fr;
  }
  .reader-hero {
    padding: 18px;
  }
}
</style>
