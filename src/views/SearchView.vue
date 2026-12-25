<script setup>
import { useCovers } from '@/composables/useCovers'
import { computed, inject, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Clock, X } from '@lucide/vue'
import { listCategories } from '@/api/category'
import { searchArticles } from '@/api/article'
import { channelsKey } from '@/composables/useGlass'
import { useUserStore } from '@/stores/user'
import { formatTime } from '@/utils/format'
import {
  clearSearchHistory,
  loadSearchHistory,
  recordSearchHistory,
  removeSearchHistoryItem,
  resolveAccountScope,
} from '@/utils/searchHistory'
import AppIcon from '@/components/AppIcon.vue'
import ContentState from '@/components/ContentState.vue'

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()
const PAGE_SIZE = 10
const filters = reactive({ keyword: '', categoryId: undefined, timeRange: 'all', orderBy: 'hybrid' })
const injectedChannels = inject(channelsKey, null)
const fallbackCategories = ref([])
const categories = computed(() =>
  injectedChannels ? injectedChannels.channels.value : fallbackCategories.value,
)
const items = ref([])
const total = ref(0)
const page = ref(1)
const resultPage = ref(1)
const scope = ref('')
const names = computed(() => Object.fromEntries(categories.value.map(c => [c.id,c.categoryName])))
const {cards, failedCovers} = useCovers(items, names, scope, resultPage)
const loading = ref(false)
const error = ref(false)
const searched = ref(false)
const coreStrategies = [
  { key: 'hybrid', label: '混合检索' },
  { key: 'bm25', label: 'BM25' },
  { key: 'vector', label: '向量语义' },
  { key: 'like', label: 'MySQL LIKE' },
]
const strategies = {
  hybrid: '混合检索',
  bm25: 'BM25 关键词',
  vector: '向量语义',
  like: 'MySQL LIKE',
  latest: '最新发布',
  popular: '最受欢迎',
}
const searchNote = ref('')
const activeKeyword = ref('')
const executedStrategy = ref('')
const elapsedMs = ref(null)
const historyScope = computed(() => resolveAccountScope(userStore.userInfo, userStore.token))
const searchHistory = ref([])
let version = 0

function syncHistory() {
  searchHistory.value = loadSearchHistory(window.localStorage, historyScope.value)
}

function selectHistory(term) {
  filters.keyword = term
  submit(true)
}

function deleteHistory(term) {
  searchHistory.value = removeSearchHistoryItem(window.localStorage, historyScope.value, term)
}

function clearAllHistory() {
  searchHistory.value = clearSearchHistory(window.localStorage, historyScope.value)
}

function pickStrategy(strategyKey) {
  filters.orderBy = strategyKey
  if (filters.keyword.trim()) {
    submit(true)
  }
}

watch(historyScope, syncHistory, { immediate: true })

function query() {
  const q = {
    keyword: filters.keyword.trim(),
    timeRange: filters.timeRange,
    orderBy: filters.orderBy,
    pageNum: String(page.value),
  }
  if (filters.categoryId) q.categoryId = String(filters.categoryId)
  if (route.query.authorId) q.authorId = String(route.query.authorId)
  return q
}

async function fetchResults() {
  const current = ++version
  const keyword = String(route.query.keyword || '').trim().slice(0, 100)
  activeKeyword.value = keyword
  if (!keyword) {
    items.value = []
    total.value = 0
    searched.value = false
    loading.value = false
    return
  }
  searched.value = true
  loading.value = true
  error.value = false
  searchHistory.value = recordSearchHistory(window.localStorage, historyScope.value, keyword)
  const startedAt = performance.now()
  try {
    const requested = filters.orderBy
    const response = await searchArticles({
      keyword,
      categoryId: filters.categoryId,
      timeRange: filters.timeRange,
      orderBy: filters.orderBy,
      authorId: route.query.authorId || undefined,
      pageNum: page.value,
      pageSize: PAGE_SIZE,
    })
    if (current !== version) return
    const { strategy, limited, elapsedMs: serverElapsed } = response.data
    executedStrategy.value = strategy || requested
    elapsedMs.value =
      typeof serverElapsed === 'number' && Number.isFinite(serverElapsed)
        ? serverElapsed
        : Math.max(0, Math.round(performance.now() - startedAt))
    const notes = []
    if (strategy && strategy !== requested) {
      notes.push(
        strategy === 'latest' || strategy === 'like'
          ? '检索索引服务不可用，已平滑降级为 MySQL LIKE 匹配。'
          : '语义模型不可用，已切换为 BM25 关键词排序。',
      )
    }
    if (limited) notes.push('仅对筛选后最新的 300 篇内容排序，可缩小时间或频道范围。')
    searchNote.value = notes.join(' ')
    scope.value = JSON.stringify([keyword,filters.categoryId,filters.timeRange,requested,route.query.authorId])
    resultPage.value = page.value
    items.value = response.data.items || []
    total.value = response.data.total || 0
  } catch {
    if (current === version) {
      error.value = true
      items.value = []
    }
  } finally {
    if (current === version) loading.value = false
  }
}

async function submit(resetPage = true) {
  if (!filters.keyword.trim()) return
  if (resetPage) page.value = 1
  const next = query()
  if (JSON.stringify(next) === JSON.stringify(route.query)) await fetchResults()
  else await router.push({ name: 'search', query: next })
}

function changePage(value) {
  page.value = value
  submit(false)
}

function highlight(text) {
  const value = text || ''
  const needle = activeKeyword.value
  const index = value.toLowerCase().indexOf(needle.toLowerCase())
  if (index < 0 || !needle) return [{ text: value }]
  return [
    { text: value.slice(0, index) },
    { text: value.slice(index, index + needle.length), hit: true },
    { text: value.slice(index + needle.length) },
  ]
}

watch(
  () => route.query,
  (q) => {
    filters.keyword = String(q.keyword || '').slice(0, 100)
    filters.categoryId = Number(q.categoryId) > 0 ? Number(q.categoryId) : undefined
    filters.timeRange = ['all', '1d', '7d', '30d'].includes(q.timeRange) ? q.timeRange : 'all'
    filters.orderBy = Object.hasOwn(strategies, q.orderBy) ? q.orderBy : 'hybrid'
    page.value = Math.max(1, Math.min(100000, Math.floor(Number(q.pageNum)) || 1))
    fetchResults()
  },
  { immediate: true },
)

onMounted(() => {
  if (!injectedChannels) {
    listCategories()
      .then((response) => {
        fallbackCategories.value = response.data
      })
      .catch(() => {})
  }
})
onBeforeUnmount(() => version++)
</script>

<template>
  <section class="search-page">
    <header class="page-heading">
      <div>
        <h1>搜索社区</h1>
      </div>
      <RouterLink
        class="button button-secondary"
        :to="{ name: 'ask', query: filters.keyword ? { q: filters.keyword } : {} }"
      >
        <AppIcon name="spark" :size="17" />
        用 AI 检索
      </RouterLink>
    </header>

    <form class="search-panel surface" @submit.prevent="submit()">
      <div class="search-input-row">
        <AppIcon name="search" :size="20" />
        <input
          v-model="filters.keyword"
          maxlength="100"
          aria-label="文章关键词"
          placeholder="输入你关心的话题、技术栈或关键词…"
        />
        <button
          type="submit"
          class="button button-primary"
          :disabled="loading || !filters.keyword.trim()"
        >
          搜索内容
          <AppIcon name="arrow" :size="16" />
        </button>
      </div>
      <div v-if="searchHistory.length" class="history-strip" aria-label="最近搜索历史">
        <span class="history-label">
          <Clock :size="13" />
          最近搜索
        </span>
        <div class="history-chips">
          <span v-for="term in searchHistory" :key="term" class="history-chip">
            <button type="button" class="history-term" @click="selectHistory(term)">
              {{ term }}
            </button>
            <button
              type="button"
              class="history-remove"
              :aria-label="`删除搜索历史 ${term}`"
              @click.stop="deleteHistory(term)"
            >
              <X :size="12" />
            </button>
          </span>
        </div>
        <button type="button" class="history-clear" @click="clearAllHistory">清空历史</button>
      </div>

      <div class="search-filters">
        <div class="strategy-group" role="tablist" aria-label="检索策略切换">
          <button
            v-for="st in coreStrategies"
            :key="st.key"
            type="button"
            role="tab"
            class="strategy-pill"
            :class="{ active: filters.orderBy === st.key }"
            :aria-selected="filters.orderBy === st.key"
            @click="pickStrategy(st.key)"
          >
            {{ st.label }}
          </button>
        </div>

        <el-select v-model="filters.categoryId" clearable placeholder="全部频道" aria-label="频道">
          <el-option
            v-for="category in categories"
            :key="category.id"
            :value="category.id"
            :label="category.categoryName"
          />
        </el-select>
        <el-select v-model="filters.timeRange" aria-label="发布时间">
          <el-option label="全部时间" value="all" />
          <el-option label="最近24小时" value="1d" />
          <el-option label="最近7天" value="7d" />
          <el-option label="最近30天" value="30d" />
        </el-select>
        <el-select v-model="filters.orderBy" aria-label="排序">
          <el-option v-for="(label, key) in strategies" :key="key" :label="label" :value="key" />
        </el-select>
        <button
          class="text-action"
          type="submit"
          :disabled="loading || !filters.keyword.trim()"
        >
          应用筛选
        </button>
      </div>
    </form>

    <p v-if="searched && !loading && !error && searchNote" class="result-count" role="status">{{ searchNote }}</p>
    <div v-if="loading" class="search-skeleton surface">
      <el-skeleton :rows="8" animated />
    </div>
    <ContentState
      v-else-if="error"
      error
      title="搜索暂时没有完成"
      description="请检查连接后再试一次。"
      @retry="fetchResults"
    />
    <ContentState
      v-else-if="!searched"
      title="从一个关键词开始"
      description="工具、技术、开发中的问题，都可以成为发现的起点。"
    />
    <ContentState
      v-else-if="!items.length"
      title="还没有找到相关内容"
      description="试试更简短的关键词，或扩大发布时间范围。"
    >
      <RouterLink
        class="button button-secondary"
        :to="{ name: 'ask', query: { q: filters.keyword } }"
      >
        <AppIcon name="spark" :size="16" />
        让 AI 试试看
      </RouterLink>
    </ContentState>

    <template v-else>
      <div class="result-summary-bar">
        <p class="result-count">与「{{ activeKeyword }}」相关的 {{ total }} 篇内容</p>
        <div class="exec-meta">
          <span v-if="executedStrategy" class="exec-badge">
            执行策略 · {{ strategies[executedStrategy] || executedStrategy }}
          </span>
          <span v-if="elapsedMs != null" class="exec-badge muted">
            耗时 {{ elapsedMs }} ms
          </span>
        </div>
      </div>
      <div class="result-list">
        <article
          v-for="item in cards"
          :key="item.id"
          class="result-card surface"
          :class="{ 'has-cover': Boolean(item.cover) }"
        >
          <RouterLink
            v-if="item.cover"
            class="result-cover"
            :to="{ name: 'read', params: { id: item.id }, query: { mode: 'search' } }"
            :aria-label="item.title"
          >
            <img
              :src="item.cover"
              :alt="item.title"
              loading="lazy"
              @error="failedCovers.add(item.cover)"
            />
          </RouterLink>
          <div class="result-body">
            <div class="result-meta">
              <span v-if="item.categoryName" class="tag">{{ item.categoryName }}</span>
              <span class="meta-author">{{ item.sourceName || item.authorNickname || '社区作者' }}</span>
              <span v-if="item.sourceUrl" class="meta-external">外部链接</span>
              <span>{{ formatTime(item.publishedAt) }}</span>
            </div>
            <RouterLink
              class="result-title"
              :to="{ name: 'read', params: { id: item.id }, query: { mode: 'search' } }"
            >
              <h2>{{ item.title }}</h2>
            </RouterLink>
            <p class="result-summary">
              <span
                v-for="(part, i) in highlight(item.hitSnippet || item.summary)"
                :key="i"
                :class="{ 'search-hit': part.hit }"
              >{{ part.text }}</span>
            </p>
            <div class="result-footer">
              <span>
                <AppIcon name="eye" :size="14" />
                {{ item.viewCount || 0 }}
                <AppIcon name="heart" :size="14" />
                {{ item.likeCount || 0 }}
              </span>
              <RouterLink
                class="text-action"
                :to="{ name: 'read', params: { id: item.id }, query: { mode: 'search' } }"
              >
                阅读全文
                <AppIcon name="external" :size="15" />
              </RouterLink>
            </div>
          </div>
        </article>
      </div>
      <el-pagination
        v-if="total > PAGE_SIZE"
        class="search-pagination"
        background
        layout="prev, pager, next, total"
        :current-page="page"
        :page-size="PAGE_SIZE"
        :total="total"
        @current-change="changePage"
      />
    </template>
  </section>
</template>

<style scoped>
.search-page {
  max-width: 1100px;
  margin: auto;
}

.search-panel {
  padding: 20px 24px;
}

.search-input-row {
  display: flex;
  gap: 14px;
  align-items: center;
  background: var(--surface-subtle);
  border: 1px solid var(--line-strong);
  border-radius: 14px;
  padding: 6px 8px 6px 16px;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.search-input-row:focus-within {
  border-color: var(--accent);
  background: var(--surface);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.search-input-row > svg {
  color: var(--accent);
}

.search-input-row input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: none;
  outline: none;
  font-size: 15px;
  padding: 8px 4px;
  color: var(--ink);
}

.history-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 10px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--border);
}

.history-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
  white-space: nowrap;
}

.history-chips {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  flex: 1;
  min-width: 0;
}

.history-chip {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  overflow: hidden;
  transition: border-color 0.15s ease;
}

.history-chip:hover {
  border-color: var(--accent-ring);
}

.history-term {
  border: 0;
  background: transparent;
  color: var(--ink);
  font-size: 12px;
  font-weight: 550;
  padding: 4px 6px 4px 10px;
  cursor: pointer;
}

.history-term:hover {
  color: var(--accent);
}

.history-remove {
  border: 0;
  background: transparent;
  color: var(--muted);
  display: inline-grid;
  place-items: center;
  padding: 4px 8px 4px 2px;
  cursor: pointer;
}

.history-remove:hover {
  color: var(--danger);
}

.history-clear {
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.history-clear:hover {
  color: var(--accent);
}

.search-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 12px;
  padding-top: 14px;
  margin-top: 12px;
  border-top: 1px solid var(--border);
}

.strategy-group {
  display: inline-flex;
  flex-wrap: wrap;
  padding: 3px;
  border-radius: 10px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  gap: 2px;
}

.strategy-pill {
  border: 0;
  background: transparent;
  color: var(--sub);
  font-size: 12.5px;
  font-weight: 600;
  padding: 5px 11px;
  border-radius: 7px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.strategy-pill:hover {
  color: var(--ink);
}

.strategy-pill.active {
  background: var(--surface);
  color: var(--accent);
  box-shadow: var(--shadow-xs);
}

.search-filters > .el-select {
  width: 144px;
}

.search-filters .text-action {
  margin-left: auto;
  font-size: 12.5px;
}

.search-skeleton {
  padding: 32px;
  margin-top: 24px;
}

.result-summary-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
  margin: 22px 0 14px;
}

.result-summary-bar .result-count {
  margin: 0;
}

.exec-meta {
  display: flex;
  align-items: center;
  gap: 8px;
}

.exec-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  background: var(--accent-soft);
  color: var(--accent);
  border: 1px solid var(--accent-ring);
  font-variant-numeric: tabular-nums;
}

.exec-badge.muted {
  background: var(--surface-subtle);
  color: var(--sub);
  border-color: var(--border);
}

.result-count {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--muted);
  margin: 24px 0 14px;
}

.result-list {
  display: grid;
  gap: 14px;
}

.result-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 22px;
  min-width: 0;
  max-width: 100%;
  padding: 22px 24px;
  transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}

.result-card.has-cover {
  grid-template-columns: 200px minmax(0, 1fr);
}

.result-card:hover {
  transform: translateY(-2px);
  border-color: rgba(0, 102, 255, 0.24);
  box-shadow: var(--glass-shadow-hover);
}

.result-cover {
  display: block;
  width: 200px;
  height: 136px;
  overflow: hidden;
  border-radius: 12px;
  background: var(--surface-subtle);
  text-decoration: none;
}

.result-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.result-body {
  min-width: 0;
}

.result-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  font-size: 11.5px;
  color: var(--muted);
}

.meta-author {
  font-weight: 600;
  color: var(--text);
  overflow-wrap: anywhere;
}

.meta-external {
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  color: var(--sub);
  font-size: 10.5px;
  font-weight: 600;
}

.result-title {
  display: block;
  text-decoration: none;
}

.result-title h2 {
  font-size: 18px;
  font-weight: 700;
  line-height: 1.5;
  margin: 10px 0 8px;
  color: var(--ink);
  overflow-wrap: anywhere;
  transition: color 0.18s ease;
}

.result-title:hover h2 {
  color: var(--brand);
}

.result-summary {
  font-size: 13px;
  color: var(--text);
  line-height: 1.75;
  margin: 0 0 16px;
  overflow-wrap: anywhere;
}

.search-hit {
  background: rgba(0, 102, 255, 0.12);
  color: var(--brand);
  font-weight: 700;
  padding: 1px 4px;
  border-radius: 4px;
}

.result-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.result-footer > span {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
}

.result-footer > span svg:nth-of-type(2) {
  margin-left: 10px;
}

.result-footer .text-action {
  font-size: 12.5px;
}

.search-pagination {
  justify-content: center;
  margin: 30px 0;
}

@media (max-width: 640px) {
  .result-card,
  .result-card.has-cover {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }

  .result-cover {
    width: 100%;
    height: auto;
    aspect-ratio: 16 / 9;
  }

  .result-title h2 {
    font-size: 16px;
    line-height: 1.45;
    margin: 8px 0 6px;
  }

  .result-summary {
    margin-bottom: 12px;
  }
}
</style>
