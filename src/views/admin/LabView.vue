<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  Activity,
  BarChart3,
  Clock,
  FlaskConical,
  Play,
  RefreshCw,
  Search,
  AlertTriangle,
  Layers,
  CheckCircle2,
} from '@lucide/vue'
import { getAdminSearchStats, getAdminLabBenchmarks } from '@/api/admin'
import { searchArticles, listArticles } from '@/api/article'

const router = useRouter()

const activeTab = ref('logs')
const tabs = [
  { key: 'logs', label: '检索日志统计' },
  { key: 'compare', label: '四策略实时检索对照' },
  { key: 'benchmarks', label: 'P4 冻结实验与三路推荐对照' },
]

// ==================== Tab 1: Search Logs ====================
const logDays = ref(7)
const loadingLogs = ref(false)
const searchStats = ref({
  total: 0,
  zeroResultCount: 0,
  zeroResultRate: 0,
  averageElapsedMs: 0,
  topKeywords: [],
  zeroResultKeywords: [],
  dailyTrend: [],
  strategyDistribution: [],
})

const strategyNameMap = {
  hybrid: '混合检索 (RRF)',
  bm25: 'BM25 关键词',
  vector: '向量语义',
  like: 'MySQL LIKE',
  latest: '最新发布',
  popular: '最受欢迎',
}

function strategyLabel(code) {
  return strategyNameMap[code] || code || '未知'
}

const maxDailyCount = computed(() =>
  Math.max(1, ...(searchStats.value.dailyTrend || []).map((d) => Number(d.count || 0))),
)

const totalStrategyCalls = computed(() =>
  Math.max(
    1,
    (searchStats.value.strategyDistribution || []).reduce((acc, s) => acc + Number(s.count || 0), 0),
  ),
)

async function loadSearchStats() {
  loadingLogs.value = true
  try {
    const res = await getAdminSearchStats(logDays.value)
    if (res.data) {
      searchStats.value = {
        total: res.data.total ?? 0,
        zeroResultCount: res.data.zeroResultCount ?? 0,
        zeroResultRate: res.data.zeroResultRate ?? 0,
        averageElapsedMs: res.data.averageElapsedMs ?? 0,
        topKeywords: res.data.topKeywords || [],
        zeroResultKeywords: res.data.zeroResultKeywords || [],
        dailyTrend: res.data.dailyTrend || [],
        strategyDistribution: res.data.strategyDistribution || [],
      }
    }
  } catch {
    // Request interceptor displays error
  } finally {
    loadingLogs.value = false
  }
}

function changeDays(days) {
  logDays.value = days
  loadSearchStats()
}

function jumpToCompare(kw) {
  if (!kw) return
  compareKeyword.value = kw
  activeTab.value = 'compare'
  runFourWayCompare()
}

// ==================== Tab 2: Live 4-Strategy Search Compare ====================
const compareKeyword = ref('RAG')
const presetQueries = [
  'RAG',
  'Spring',
  '大模型',
  '如何在长文档里提升问答检索准确率',
  '游戏设计',
  'zzzz_no_such_topic_99999',
]
const compareLoading = ref(false)
const compareResults = ref([])
const compareRanKeyword = ref('')

const compareStrategies = [
  { key: 'like', title: 'MySQL LIKE', subtitle: '关系库子串模糊匹配基线' },
  { key: 'bm25', title: 'BM25 全库倒排', subtitle: '中英分词词频相关性排序' },
  { key: 'vector', title: '向量语义检索', subtitle: 'bge-small-zh-v1.5 段落语义召回' },
  { key: 'hybrid', title: '混合检索 (RRF)', subtitle: 'BM25 + 向量倒数排名融合 (k=60)' },
]

const hitFieldLabels = {
  title: '标题命中',
  summary: '摘要命中',
  content: '正文命中',
  semantic: '语义召回',
}

async function runFourWayCompare() {
  const kw = compareKeyword.value.trim()
  if (!kw) {
    ElMessage.warning('请输入要对照的检索关键词')
    return
  }
  compareLoading.value = true
  compareRanKeyword.value = kw
  try {
    const jobs = compareStrategies.map(async (cfg) => {
      const t0 = performance.now()
      try {
        const res = await searchArticles({
          keyword: kw,
          orderBy: cfg.key,
          timeRange: 'all',
          pageNum: 1,
          pageSize: 5,
        })
        const httpMs = Math.round((performance.now() - t0) * 10) / 10
        const data = res.data || {}
        return {
          ...cfg,
          ok: true,
          httpMs,
          serverMs: data.elapsedMs ?? null,
          actualStrategy: data.strategy || cfg.key,
          requestedStrategy: data.requestedStrategy || cfg.key,
          total: data.total ?? 0,
          indexedCount: data.indexedCount ?? 0,
          fallbackFlag: Boolean(data.fallbackFlag),
          fallbackReason: data.fallbackReason || '',
          items: (data.items || []).slice(0, 5),
        }
      } catch (err) {
        const httpMs = Math.round((performance.now() - t0) * 10) / 10
        return {
          ...cfg,
          ok: false,
          httpMs,
          serverMs: null,
          actualStrategy: cfg.key,
          requestedStrategy: cfg.key,
          total: 0,
          indexedCount: 0,
          fallbackFlag: true,
          fallbackReason: err?.message || '请求失败',
          items: [],
        }
      }
    })
    compareResults.value = await Promise.all(jobs)
    // Refresh search log stats quietly so Tab 1 reflects newly recorded queries
    loadSearchStats()
  } finally {
    compareLoading.value = false
  }
}

// ==================== Tab 3: P4 Frozen Benchmarks + Live 3-Way Recommend ====================
const loadingBenchmarks = ref(false)
const benchmarks = ref({ available: false, retrieval: null, recommend: null, mindDev: null })
const retrievalViewKey = ref('all')
const recommendTopK = ref('top10')
const mindGroupFilter = ref('全部')

const retrievalViews = [
  { key: 'all', label: '全集 (56 题)' },
  { key: 'probe', label: 'Probe (24 题)' },
  { key: 'holdout', label: 'Holdout (32 题)' },
  { key: 'group:同义改写', label: '同义改写互补' },
  { key: 'group:精确术语', label: '精确术语' },
  { key: 'group:原创深处', label: '原创深处' },
  { key: 'group:301-1000长尾', label: '301-1000 长尾' },
  { key: 'group:跨频道复合', label: '跨频道复合' },
  { key: 'group:明确无答案', label: '明确无答案' },
]

const retrievalRows = computed(() => {
  const view = benchmarks.value.retrieval?.views?.[retrievalViewKey.value]
  if (!view) return []
  return ['like', 'bm25', 'vector', 'hybrid']
    .map((k) => view[k])
    .filter(Boolean)
})

const recommendTableRows = computed(() => {
  const bucket = benchmarks.value.recommend?.[recommendTopK.value]
  const latency = benchmarks.value.recommend?.latency_warm_ms || {}
  if (!bucket) return []
  const strategies = [
    { key: 'popular', label: '热门基线 (popular)' },
    { key: 'legacy', label: '旧版推荐 (legacy)' },
    { key: 'optimized', label: '优化推荐 (optimized)' },
  ]
  const rows = []
  for (const s of strategies) {
    const sData = bucket[s.key]
    if (!sData) continue
    const lat = latency[s.key] || {}
    for (const grp of ['G0', 'G1', 'G2', 'G3']) {
      const g = sData[grp]
      if (!g) continue
      rows.push({
        strategyKey: s.key,
        strategy: s.label,
        group: grp,
        interestHitRate: g.interest_hit_rate,
        distinctChannels: g.distinct_channels,
        distinctSources: g.distinct_sources,
        channelEntropy: g.channel_norm_entropy,
        maxSourceShare: g.max_single_source_share,
        originalCount: g.original_count,
        crossGroupJaccard: sData.cross_group_jaccard_all,
        warmHttpP50: lat.all_http?.p50 ?? null,
        warmServerP50: lat.all_server?.p50 ?? null,
      })
    }
  }
  return rows
})

const mindGroups = ['全部', '候选超过 10 篇', '历史至少 3 条', '历史不足 3 条', '全部显示']
const filteredMindRows = computed(() => {
  const all = benchmarks.value.mindDev?.rows || []
  if (mindGroupFilter.value === '全部显示') return all
  return all.filter((r) => r.group === mindGroupFilter.value)
})

async function loadBenchmarks() {
  loadingBenchmarks.value = true
  try {
    const res = await getAdminLabBenchmarks()
    if (res.data) {
      benchmarks.value = res.data
    }
  } catch {
    // Request interceptor displays error
  } finally {
    loadingBenchmarks.value = false
  }
}

// Live 3-way recommendation comparison
const liveRecLoading = ref(false)
const liveRecResults = ref([])

async function runLiveRecommendCompare() {
  liveRecLoading.value = true
  const specs = [
    {
      key: 'popular',
      label: '热门基线 (popular)',
      params: { mode: 'popular', pageNum: 1, pageSize: 10 },
    },
    {
      key: 'legacy',
      label: '旧版推荐 (legacy)',
      params: { mode: 'recommend', algo: 'legacy', pageNum: 1, pageSize: 10 },
    },
    {
      key: 'optimized',
      label: '优化推荐 (optimized)',
      params: { mode: 'recommend', algo: 'optimized', pageNum: 1, pageSize: 10 },
    },
  ]
  try {
    liveRecResults.value = await Promise.all(
      specs.map(async (spec) => {
        const t0 = performance.now()
        try {
          const res = await listArticles(spec.params)
          const httpMs = Math.round((performance.now() - t0) * 10) / 10
          const data = res.data || {}
          const top10 = (data.items || []).slice(0, 10)
          const channels = new Set(top10.map((a) => a.categoryName || a.categoryId).filter(Boolean))
          const sources = new Set(
            top10.map((a) => a.sourceName || (a.sourceUrl ? '外链' : a.authorNickname || '原创')),
          )
          const originals = top10.filter((a) => !a.sourceUrl).length
          return {
            ...spec,
            ok: true,
            httpMs,
            serverMs: data.elapsedMs ?? null,
            coldStart: Boolean(data.coldStart),
            vectorUsed: Boolean(data.vectorUsed),
            vectorReusedCount: data.vectorReusedCount ?? 0,
            fallbackFlag: Boolean(data.fallbackFlag),
            fallbackReason: data.fallbackReason || '',
            distinctChannels: channels.size,
            distinctSources: sources.size,
            originalCount: originals,
            items: top10,
          }
        } catch (err) {
          return {
            ...spec,
            ok: false,
            httpMs: Math.round((performance.now() - t0) * 10) / 10,
            serverMs: null,
            error: err?.message || '拉取失败',
            items: [],
          }
        }
      }),
    )
  } finally {
    liveRecLoading.value = false
  }
}

function fmtNum(val, digits = 4) {
  if (val === null || val === undefined || val === 'N/A') return '—'
  const n = Number(val)
  if (Number.isNaN(n)) return String(val)
  return n.toFixed(digits)
}

function fmtPct(val, digits = 1) {
  if (val === null || val === undefined || val === 'N/A') return '—'
  const n = Number(val)
  if (Number.isNaN(n)) return String(val)
  return `${(n * 100).toFixed(digits)}%`
}

function fmtMs(val) {
  if (val === null || val === undefined) return '—'
  const n = Number(val)
  if (Number.isNaN(n)) return '—'
  return `${n.toFixed(1)} ms`
}

function openRead(id) {
  if (!id) return
  router.push(`/read/${id}`)
}

onMounted(() => {
  loadSearchStats()
  loadBenchmarks()
})
</script>

<template>
  <section class="lab-page">
    <header class="page-heading lab-header">
      <div>
        <h1>实验中心与检索分析</h1>
        <p>面向检索日志观测、四策略实时对照与 P4 冻结实验复核的一体化评测工作台。</p>
      </div>
      <div class="lab-tabs" role="tablist" aria-label="实验中心视图切换">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          role="tab"
          :aria-selected="activeTab === tab.key"
          class="tab-btn"
          :class="{ active: activeTab === tab.key }"
          @click="activeTab = tab.key"
        >
          {{ tab.label }}
        </button>
      </div>
    </header>

    <!-- ==================== TAB 1: SEARCH LOG ANALYTICS ==================== -->
    <div v-show="activeTab === 'logs'" class="tab-panel" v-loading="loadingLogs">
      <div class="panel-toolbar surface">
        <div class="toolbar-left">
          <BarChart3 :size="17" class="accent-icon" />
          <strong>站内检索日志实时统计</strong>
          <span class="sub-hint">数据来源：MySQL <code>search_log</code> 实时聚合</span>
        </div>
        <div class="toolbar-right">
          <div class="window-pills">
            <button
              v-for="d in [7, 30, 90]"
              :key="d"
              type="button"
              class="mini-pill"
              :class="{ active: logDays === d }"
              @click="changeDays(d)"
            >
              近 {{ d }} 天
            </button>
          </div>
          <button type="button" class="button button-secondary compact-btn" @click="loadSearchStats">
            <RefreshCw :size="14" />
            <span>刷新</span>
          </button>
        </div>
      </div>

      <div class="kpi-grid">
        <article class="kpi-card surface">
          <div class="kpi-label"><Search :size="14" /><span>检索总次数</span></div>
          <div class="kpi-value">{{ searchStats.total }}</div>
          <div class="kpi-sub">近 {{ logDays }} 天站内查询</div>
        </article>
        <article class="kpi-card surface">
          <div class="kpi-label"><Clock :size="14" /><span>平均服务端耗时</span></div>
          <div class="kpi-value">{{ fmtMs(searchStats.averageElapsedMs) }}</div>
          <div class="kpi-sub">后端执行检索平均耗时</div>
        </article>
        <article class="kpi-card surface">
          <div class="kpi-label"><AlertTriangle :size="14" /><span>零结果查询</span></div>
          <div class="kpi-value">{{ searchStats.zeroResultCount }}</div>
          <div class="kpi-sub">零结果占比 {{ fmtPct(searchStats.zeroResultRate) }}</div>
        </article>
        <article class="kpi-card surface">
          <div class="kpi-label"><Layers :size="14" /><span>活跃检索策略</span></div>
          <div class="kpi-value">{{ searchStats.strategyDistribution.length }}</div>
          <div class="kpi-sub">含 hybrid / bm25 / vector / like</div>
        </article>
      </div>

      <div class="two-col-grid">
        <article class="surface block-card">
          <div class="block-head">
            <h2>检索策略分布</h2>
            <span class="muted-note">按执行策略聚合调用量与耗时</span>
          </div>
          <div v-if="!searchStats.strategyDistribution.length" class="empty-inline">
            当前时间窗口内暂无检索日志记录，可前往「四策略实时检索对照」执行查询后查看。
          </div>
          <div v-else class="strategy-bars">
            <div v-for="row in searchStats.strategyDistribution" :key="row.strategy" class="bar-item">
              <div class="bar-meta">
                <span class="bar-name">{{ strategyLabel(row.strategy) }}</span>
                <span class="bar-nums">
                  {{ row.count }} 次（{{ fmtPct(row.count / totalStrategyCalls) }}） · 均耗 {{ fmtMs(row.averageElapsedMs) }} · 零结果 {{ fmtPct(row.zeroResultRate) }}
                </span>
              </div>
              <div class="bar-track">
                <div
                  class="bar-fill"
                  :style="{ width: `${Math.max(4, Math.round((row.count / totalStrategyCalls) * 100))}%` }"
                ></div>
              </div>
            </div>
          </div>
        </article>

        <article class="surface block-card">
          <div class="block-head">
            <h2>每日检索趋势</h2>
            <span class="muted-note">近 {{ logDays }} 天按日请求数</span>
          </div>
          <div v-if="!searchStats.dailyTrend.length" class="empty-inline">
            当前时间窗口内暂无日趋势数据。
          </div>
          <div v-else class="trend-chart">
            <div v-for="day in searchStats.dailyTrend" :key="day.day" class="trend-col">
              <span class="trend-val">{{ day.count }}</span>
              <div class="trend-bar-wrap">
                <div
                  class="trend-bar"
                  :style="{ height: `${Math.max(10, Math.round((day.count / maxDailyCount) * 100))}%` }"
                ></div>
              </div>
              <span class="trend-day">{{ day.day.slice(5) }}</span>
            </div>
          </div>
        </article>
      </div>

      <div class="two-col-grid">
        <article class="surface block-card">
          <div class="block-head">
            <h2>热门检索关键词 Top 10</h2>
            <span class="muted-note">点击关键词可直接做四策略实时对照</span>
          </div>
          <div v-if="!searchStats.topKeywords.length" class="empty-inline">暂无热门检索词</div>
          <div v-else class="kw-list">
            <button
              v-for="(kw, i) in searchStats.topKeywords"
              :key="kw.keyword"
              type="button"
              class="kw-row"
              @click="jumpToCompare(kw.keyword)"
            >
              <span class="kw-rank">{{ i + 1 }}</span>
              <span class="kw-word">{{ kw.keyword }}</span>
              <span class="kw-count">{{ kw.count }} 次</span>
            </button>
          </div>
        </article>

        <article class="surface block-card">
          <div class="block-head">
            <h2>零结果查询词 Top 10</h2>
            <span class="muted-note">定位语料缺口或同义改写需求</span>
          </div>
          <div v-if="!searchStats.zeroResultKeywords.length" class="empty-inline">
            近期无零结果查询词，召回状态良好。
          </div>
          <div v-else class="kw-list">
            <button
              v-for="(kw, i) in searchStats.zeroResultKeywords"
              :key="kw.keyword"
              type="button"
              class="kw-row zero"
              @click="jumpToCompare(kw.keyword)"
            >
              <span class="kw-rank zero">{{ i + 1 }}</span>
              <span class="kw-word">{{ kw.keyword }}</span>
              <span class="kw-count">{{ kw.count }} 次零命中</span>
            </button>
          </div>
        </article>
      </div>
    </div>

    <!-- ==================== TAB 2: LIVE 4-STRATEGY COMPARE ==================== -->
    <div v-show="activeTab === 'compare'" class="tab-panel" v-loading="compareLoading">
      <div class="surface compare-bar">
        <form class="compare-form" @submit.prevent="runFourWayCompare">
          <div class="compare-input-wrap">
            <Search :size="16" class="muted-icon" />
            <input
              v-model="compareKeyword"
              maxlength="100"
              placeholder="输入任意关键词或自然语言语义问题，实时并行对比 4 路检索…"
              aria-label="对照检索关键词"
            />
          </div>
          <button type="submit" class="button button-primary compact-btn" :disabled="compareLoading">
            <Play :size="14" />
            <span>{{ compareLoading ? '并行检索中…' : '一键并行对照' }}</span>
          </button>
        </form>
        <div class="preset-row">
          <span class="preset-label">快速体验：</span>
          <button
            v-for="q in presetQueries"
            :key="q"
            type="button"
            class="preset-chip"
            @click="compareKeyword = q; runFourWayCompare()"
          >
            {{ q }}
          </button>
        </div>
      </div>

      <div v-if="!compareResults.length" class="surface empty-block">
        <FlaskConical :size="28" class="muted-icon" />
        <p>输入关键词并点击「一键并行对照」，即可同时调用 MySQL LIKE / BM25 / 向量 / 混合检索（RRF），现场观测 Top 5 排序与真实耗时。</p>
      </div>

      <template v-else>
        <div class="surface summary-table-card">
          <div class="block-head">
            <h2>四策略实时对比总览 · 「{{ compareRanKeyword }}」</h2>
            <span class="muted-note">并行触发 4 路真实 <code>/article/search</code> 接口</span>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>策略</th>
                  <th>实际执行策略</th>
                  <th>命中总数</th>
                  <th>服务端耗时</th>
                  <th>HTTP 耗时</th>
                  <th>降级状态</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in compareResults" :key="r.key">
                  <td><strong>{{ r.title }}</strong></td>
                  <td><code>{{ r.actualStrategy }}</code></td>
                  <td class="num">{{ r.total }}</td>
                  <td class="num">{{ r.serverMs !== null ? `${r.serverMs} ms` : '—' }}</td>
                  <td class="num">{{ r.httpMs }} ms</td>
                  <td>
                    <span v-if="!r.fallbackFlag" class="status-pill ok">
                      <CheckCircle2 :size="12" />正常
                    </span>
                    <span v-else class="status-pill warn">
                      降级：{{ r.fallbackReason || 'fallback' }}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="compare-grid">
          <article v-for="r in compareResults" :key="r.key" class="surface strategy-col">
            <div class="strategy-head">
              <div>
                <h3>{{ r.title }}</h3>
                <p>{{ r.subtitle }}</p>
              </div>
              <div class="strategy-badges">
                <span class="metric-tag">命中 {{ r.total }}</span>
                <span class="metric-tag">服务端 {{ r.serverMs ?? '—' }}ms</span>
                <span class="metric-tag">HTTP {{ r.httpMs }}ms</span>
              </div>
            </div>

            <div v-if="r.fallbackFlag" class="fallback-banner">
              触发降级：实际执行 <code>{{ r.actualStrategy }}</code>（{{ r.fallbackReason }}）
            </div>

            <div v-if="!r.items.length" class="empty-inline">
              未命中任何已发布文章（0 条结果）。
            </div>

            <ol v-else class="hit-list">
              <li v-for="(item, idx) in r.items" :key="item.id" class="hit-item">
                <div class="hit-top">
                  <span class="hit-rank">#{{ idx + 1 }}</span>
                  <span class="hit-cat">{{ item.categoryName || '综合' }}</span>
                  <span class="hit-type" :class="item.contentType">
                    {{ item.contentType === 'original' ? '原创' : '外链' }}
                  </span>
                  <span v-if="item.hitField" class="hit-field">
                    {{ hitFieldLabels[item.hitField] || item.hitField }}
                  </span>
                  <span v-if="item.score !== null && item.score !== undefined" class="hit-score">
                    score {{ Number(item.score).toFixed(4) }}
                  </span>
                </div>
                <button type="button" class="hit-title" @click="openRead(item.id)">
                  {{ item.title }}
                </button>
                <p v-if="item.hitSnippet" class="hit-snippet">{{ item.hitSnippet }}</p>
              </li>
            </ol>
          </article>
        </div>
      </template>
    </div>

    <!-- ==================== TAB 3: P4 BENCHMARKS + LIVE RECOMMEND ==================== -->
    <div v-show="activeTab === 'benchmarks'" class="tab-panel" v-loading="loadingBenchmarks">
      <div v-if="!benchmarks.available" class="surface empty-block">
        <AlertTriangle :size="26" class="muted-icon" />
        <p>暂未读取到 P4 冻结实验文件（<code>logs/p4-eval/</code>），请确认数据目录已就绪。</p>
      </div>

      <template v-else>
        <!-- Section A: 1000-article 56-query Retrieval Benchmark -->
        <article v-if="benchmarks.retrieval" class="surface block-card">
          <div class="block-head wrap">
            <div>
              <h2>一、千篇 56 题四策略检索评测（冻结快照）</h2>
              <p class="block-desc">
                Run ID：<code>{{ benchmarks.retrieval.run_id }}</code> · 模型：<code>{{ benchmarks.retrieval.model_version }}</code>
                · 语料：{{ benchmarks.retrieval.vector_index_status?.indexed_articles }} 篇（原创 {{ benchmarks.retrieval.vector_index_status?.original_articles }} / 外链 {{ benchmarks.retrieval.vector_index_status?.link_articles }}）
                · 共 {{ benchmarks.retrieval.total_queries }} 题 × {{ benchmarks.retrieval.rounds }} 轮 = {{ benchmarks.retrieval.total_requests }} 次请求
              </p>
            </div>
          </div>

          <div class="view-pills">
            <button
              v-for="v in retrievalViews"
              :key="v.key"
              type="button"
              class="mini-pill"
              :class="{ active: retrievalViewKey === v.key }"
              @click="retrievalViewKey = v.key"
            >
              {{ v.label }}
            </button>
          </div>

          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>策略</th>
                  <th class="num">P@5 (rel≥1)</th>
                  <th class="num">R@5 (rel=2)</th>
                  <th class="num">NDCG@5</th>
                  <th class="num">MRR@10</th>
                  <th class="num">频道覆盖@5</th>
                  <th class="num">无答案空返率</th>
                  <th class="num">服务端 P50/P95</th>
                  <th class="num">HTTP P50/P95</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in retrievalRows"
                  :key="row.strategy"
                  :class="{ highlight: row.strategy === 'hybrid' }"
                >
                  <td><strong>{{ strategyLabel(row.strategy) }}</strong></td>
                  <td class="num">{{ fmtNum(row.p5_rel1) }}</td>
                  <td class="num">{{ fmtNum(row.r5_rel2) }}</td>
                  <td class="num"><strong>{{ fmtNum(row.ndcg5) }}</strong></td>
                  <td class="num">{{ fmtNum(row.mrr10_rel1) }}</td>
                  <td class="num">{{ fmtNum(row.channel_coverage5, 2) }}</td>
                  <td class="num">{{ fmtPct(row.no_answer_empty_rate) }}</td>
                  <td class="num">{{ row.server_ms_p50 }} / {{ row.server_ms_p95 }} ms</td>
                  <td class="num">{{ row.http_ms_p50 }} / {{ row.http_ms_p95 }} ms</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="footnote">
            同义改写互补亮点：在「同义改写」10 题中，MySQL LIKE 指标为 0.0000，BM25 与向量各自召回不同语义视角，RRF 混合融合实现最高综合排序质量；冷启动首查全库向量同步耗时约 {{ benchmarks.retrieval.cold_warmup?.cold_hybrid_server_ms }} ms，热态 P95 稳定在 10 ms 以内。
          </p>
        </article>

        <!-- Section B: In-site 3-Way Recommendation Benchmark -->
        <article v-if="benchmarks.recommend" class="surface block-card">
          <div class="block-head wrap">
            <div>
              <h2>二、站内三路推荐对照实验（1,000 篇快照）</h2>
              <p class="block-desc">
                Run ID：<code>{{ benchmarks.recommend.run_id }}</code> · 覆盖 {{ benchmarks.recommend.corpus?.active_channels }} 频道 / {{ benchmarks.recommend.corpus?.distinct_sources_universe }} 来源
                · 热态向量复用均 {{ Math.round(benchmarks.recommend.warm_vector_reuse?.avg_reused_vectors || 0) }} 条（0 次重算）
              </p>
            </div>
            <div class="window-pills">
              <button
                type="button"
                class="mini-pill"
                :class="{ active: recommendTopK === 'top10' }"
                @click="recommendTopK = 'top10'"
              >
                Top 10
              </button>
              <button
                type="button"
                class="mini-pill"
                :class="{ active: recommendTopK === 'top30' }"
                @click="recommendTopK = 'top30'"
              >
                Top 30
              </button>
            </div>
          </div>

          <div class="boundary-callout">
            <strong>实验边界与稀疏回填声明：</strong>
            ① 本表基于 <strong>脚本模拟账号</strong>（G0 冷启动 / G1 单兴趣 / G2 双兴趣 / G3 负反馈降权，共 12 账号）在 1,000 篇隔离副本上实测，衡量个性化差异、多样性与负反馈抑制，不可等同于真实线上点击率；
            ② <strong>G3 稀疏回填边界</strong>（仅保留 {{ benchmarks.recommend.g3_sparse_backfill_boundary?.kept_channel }} 频道 1 篇、其余 {{ benchmarks.recommend.g3_sparse_backfill_boundary?.suppressed_channels_count }} 个频道全部降权时）：
            <code>optimized</code> 与 <code>legacy</code> 均返回满 30 篇，非降权文章排第 1 位、第 {{ benchmarks.recommend.g3_sparse_backfill_boundary?.strategies?.optimized?.first_backfill_rank }} 位起按序回填降权项（严格保证非降权项位于回填项之前，避免空页）；
            ③ 向量服务断连容灾：全员 HTTP 200 且满 30 篇，热态账号全部标记 <code>fallback_flag=true</code>。
          </div>

          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>策略</th>
                  <th>账号组</th>
                  <th class="num">兴趣命中率</th>
                  <th class="num">跨组 Jaccard</th>
                  <th class="num">频道数</th>
                  <th class="num">来源数</th>
                  <th class="num">最大单源占比</th>
                  <th class="num">原创篇数</th>
                  <th class="num">热态服务端 P50</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in recommendTableRows"
                  :key="`${row.strategyKey}-${row.group}`"
                  :class="{ highlight: row.strategyKey === 'optimized' }"
                >
                  <td><strong>{{ row.strategy }}</strong></td>
                  <td><code>{{ row.group }}</code></td>
                  <td class="num">{{ fmtPct(row.interestHitRate) }}</td>
                  <td class="num">{{ fmtNum(row.crossGroupJaccard) }}</td>
                  <td class="num">{{ fmtNum(row.distinctChannels, 2) }}</td>
                  <td class="num">{{ fmtNum(row.distinctSources, 2) }}</td>
                  <td class="num">{{ fmtPct(row.maxSourceShare) }}</td>
                  <td class="num">{{ fmtNum(row.originalCount, 2) }}</td>
                  <td class="num">{{ row.warmServerP50 !== null ? `${row.warmServerP50} ms` : '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </article>

        <!-- Section C: MIND-small Official Dev 73,152 Impressions -->
        <article v-if="benchmarks.mindDev" class="surface block-card">
          <div class="block-head wrap">
            <div>
              <h2>三、MIND-small 官方验证集复核（73,152 次曝光）</h2>
              <p class="block-desc">
                独立官方验证集 <code>MINDsmall_dev.zip</code>（{{ benchmarks.mindDev.totalImpressions?.toLocaleString() }} 次曝光，{{ benchmarks.mindDev.candidateNewsCount?.toLocaleString() }} 篇候选新闻），全局热度严格冻结自训练集（{{ benchmarks.mindDev.trainImpressions?.toLocaleString() }} 次曝光）零泄露。
              </p>
            </div>
            <div class="window-pills">
              <button
                v-for="g in mindGroups"
                :key="g"
                type="button"
                class="mini-pill"
                :class="{ active: mindGroupFilter === g }"
                @click="mindGroupFilter = g"
              >
                {{ g }}
              </button>
            </div>
          </div>

          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>分组</th>
                  <th>策略</th>
                  <th class="num">曝光次数</th>
                  <th class="num">P@10</th>
                  <th class="num">R@10</th>
                  <th class="num">NDCG@10</th>
                  <th class="num">平均频道数@10</th>
                  <th class="num">覆盖率@10</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(row, idx) in filteredMindRows"
                  :key="`${row.group}-${row.strategy}-${idx}`"
                  :class="{ highlight: row.strategy.startsWith('C ') || row.strategy.startsWith('D ') }"
                >
                  <td>{{ row.group }}</td>
                  <td><strong>{{ row.strategy }}</strong></td>
                  <td class="num">{{ Number(row.impressions || 0).toLocaleString() }}</td>
                  <td class="num">{{ fmtNum(row.p10) }}</td>
                  <td class="num">{{ fmtNum(row.r10) }}</td>
                  <td class="num"><strong>{{ fmtNum(row.ndcg10) }}</strong></td>
                  <td class="num">{{ fmtNum(row.avgChannels10) }}</td>
                  <td class="num">{{ row.coverage10 }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="benchmarks.mindDev.boundaryNotes?.length" class="footnote">
            口径边界：{{ benchmarks.mindDev.boundaryNotes.join(' ') }}
          </p>
        </article>
      </template>

      <!-- Section D: Live 3-Way Recommendation Top10 Compare -->
      <article class="surface block-card" v-loading="liveRecLoading">
        <div class="block-head wrap">
          <div>
            <h2>四、现场三路推荐实时 Top 10 对照</h2>
            <p class="block-desc">
              以当前管理员账号实时并行请求 <code>popular</code> / <code>legacy</code> / <code>optimized</code>，直观查看排序差异、多样性与向量复用情况。
            </p>
          </div>
          <button
            type="button"
            class="button button-primary compact-btn"
            :disabled="liveRecLoading"
            @click="runLiveRecommendCompare"
          >
            <Activity :size="14" />
            <span>{{ liveRecLoading ? '拉取中…' : '一键拉取三路 Top 10' }}</span>
          </button>
        </div>

        <div v-if="!liveRecResults.length" class="empty-inline">
          点击右上角「一键拉取三路 Top 10」即可现场对比三路推荐真实返回结果。
        </div>

        <div v-else class="rec-live-grid">
          <div v-for="col in liveRecResults" :key="col.key" class="rec-col">
            <div class="rec-col-head">
              <h3>{{ col.label }}</h3>
              <div class="strategy-badges">
                <span class="metric-tag">HTTP {{ col.httpMs }}ms</span>
                <span v-if="col.serverMs !== null" class="metric-tag">服务端 {{ col.serverMs }}ms</span>
                <span class="metric-tag">{{ col.distinctChannels }} 频道 / {{ col.distinctSources }} 来源</span>
                <span class="metric-tag">原创 {{ col.originalCount }}/10</span>
              </div>
              <div v-if="col.key !== 'popular'" class="rec-flags">
                <span>{{ col.coldStart ? '冷启动' : '热态画像' }}</span>
                <span>·</span>
                <span>{{ col.vectorUsed ? `向量复用 ${col.vectorReusedCount}` : '未使用向量' }}</span>
                <span v-if="col.fallbackFlag" class="warn-txt">· 降级({{ col.fallbackReason }})</span>
              </div>
            </div>

            <ol class="rec-list">
              <li v-for="(item, idx) in col.items" :key="item.id">
                <span class="hit-rank">#{{ idx + 1 }}</span>
                <div class="rec-item-body">
                  <button type="button" class="hit-title sm" @click="openRead(item.id)">
                    {{ item.sourceTranslatedTitle || item.sourceTitle || item.title }}
                  </button>
                  <span class="rec-sub">
                    {{ item.categoryName || `频道#${item.categoryId}` }} · {{ item.sourceName || (item.sourceUrl ? '外链' : '站内原创') }}
                  </span>
                </div>
              </li>
            </ol>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.lab-page {
  display: grid;
  gap: 18px;
}

.lab-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
}

.lab-header h1 {
  margin: 0 0 4px;
}

.lab-header p {
  margin: 0;
  font-size: 13.5px;
  color: var(--muted);
}

.lab-tabs {
  display: inline-flex;
  padding: 4px;
  border-radius: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  gap: 4px;
  flex-wrap: wrap;
}

.tab-btn {
  border: 0;
  background: transparent;
  color: var(--sub);
  font-size: 13.5px;
  font-weight: 550;
  padding: 7px 14px;
  border-radius: 9px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.tab-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 680;
}

.tab-panel {
  display: grid;
  gap: 16px;
}

.panel-toolbar {
  padding: 14px 18px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.toolbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.accent-icon {
  color: var(--accent);
}

.sub-hint {
  font-size: 12px;
  color: var(--muted);
}

.toolbar-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.window-pills,
.view-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.mini-pill {
  border: 1px solid var(--border);
  background: var(--surface-subtle);
  color: var(--sub);
  font-size: 12px;
  font-weight: 550;
  padding: 5px 10px;
  border-radius: 8px;
  cursor: pointer;
}

.mini-pill.active {
  background: var(--accent-soft);
  border-color: var(--accent-ring, rgba(37, 99, 235, 0.3));
  color: var(--accent);
  font-weight: 650;
}

.compact-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 14px;
  font-size: 13px;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}

.kpi-card {
  padding: 16px 18px;
  display: grid;
  gap: 6px;
}

.kpi-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--muted);
}

.kpi-value {
  font-size: 26px;
  font-weight: 750;
  color: var(--ink);
  font-family: var(--font-mono);
}

.kpi-sub {
  font-size: 12px;
  color: var(--muted);
}

.two-col-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.block-card {
  padding: 18px 20px;
  display: grid;
  gap: 14px;
  align-content: start;
}

.block-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.block-head.wrap {
  flex-wrap: wrap;
  align-items: center;
}

.block-head h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
}

.block-desc {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: var(--muted);
}

.muted-note {
  font-size: 12px;
  color: var(--muted);
}

.empty-inline {
  padding: 18px 14px;
  border-radius: 10px;
  background: var(--surface-subtle);
  color: var(--muted);
  font-size: 13px;
  text-align: center;
}

.empty-block {
  padding: 40px 24px;
  display: grid;
  justify-items: center;
  gap: 10px;
  text-align: center;
  color: var(--muted);
  font-size: 13.5px;
}

.muted-icon {
  color: var(--muted);
}

.strategy-bars {
  display: grid;
  gap: 12px;
}

.bar-item {
  display: grid;
  gap: 6px;
}

.bar-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
  flex-wrap: wrap;
}

.bar-name {
  font-weight: 650;
  color: var(--ink);
}

.bar-nums {
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 11.5px;
}

.bar-track {
  height: 8px;
  border-radius: 999px;
  background: var(--surface-subtle);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--accent);
}

.trend-chart {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  height: 156px;
  padding: 8px 6px 0;
  overflow-x: auto;
}

.trend-col {
  flex: 1;
  min-width: 34px;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}

.trend-val {
  font-size: 11px;
  font-family: var(--font-mono);
  color: var(--sub);
}

.trend-bar-wrap {
  flex: 1;
  width: 100%;
  max-width: 28px;
  display: flex;
  align-items: flex-end;
  background: var(--surface-subtle);
  border-radius: 6px;
  overflow: hidden;
}

.trend-bar {
  width: 100%;
  background: var(--accent);
  border-radius: 6px 6px 0 0;
}

.trend-day {
  font-size: 11px;
  color: var(--muted);
  font-family: var(--font-mono);
}

.kw-list {
  display: grid;
  gap: 6px;
  align-content: start;
}

.kw-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-subtle);
  color: var(--ink);
  cursor: pointer;
  text-align: left;
  transition: border-color 0.14s ease, background 0.14s ease;
}

.kw-row:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.kw-rank {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 700;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.kw-rank.zero {
  background: rgba(225, 29, 72, 0.12);
  color: var(--danger, #e11d48);
}

.kw-word {
  flex: 1;
  font-size: 13.5px;
  font-weight: 550;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kw-count {
  font-size: 12px;
  font-family: var(--font-mono);
  color: var(--muted);
}

/* Tab 2 */
.compare-bar {
  padding: 18px 20px;
  display: grid;
  gap: 12px;
}

.compare-form {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.compare-input-wrap {
  flex: 1;
  min-width: 260px;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 38px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-subtle);
}

.compare-input-wrap input {
  flex: 1;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-size: 14px;
  outline: none;
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.preset-label {
  font-size: 12px;
  color: var(--muted);
}

.preset-chip {
  border: 1px solid var(--border);
  background: var(--surface-subtle);
  color: var(--sub);
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
}

.preset-chip:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.summary-table-card {
  padding: 18px 20px;
  display: grid;
  gap: 12px;
}

.table-scroll {
  overflow-x: auto;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.data-table th,
.data-table td {
  padding: 9px 10px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  white-space: nowrap;
}

.data-table th {
  font-size: 12px;
  font-weight: 650;
  color: var(--muted);
  background: var(--surface-subtle);
}

.data-table th.num,
.data-table td.num {
  text-align: right;
  font-family: var(--font-mono);
}

.data-table tr.highlight td {
  background: var(--accent-soft);
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
}

.status-pill.ok {
  background: rgba(5, 150, 105, 0.12);
  color: var(--success, #059669);
}

.status-pill.warn {
  background: rgba(217, 119, 6, 0.14);
  color: #b45309;
}

:global(.boom-dark) .status-pill.warn {
  color: #fbbf24;
}

.compare-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.strategy-col {
  padding: 18px 20px;
  display: grid;
  gap: 12px;
  align-content: start;
}

.strategy-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
  flex-wrap: wrap;
}

.strategy-head h3 {
  margin: 0;
  font-size: 15.5px;
  font-weight: 700;
  color: var(--ink);
}

.strategy-head p {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--muted);
}

.strategy-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.metric-tag {
  font-size: 11.5px;
  font-family: var(--font-mono);
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  color: var(--sub);
}

.fallback-banner {
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(217, 119, 6, 0.12);
  color: #b45309;
  font-size: 12px;
}

:global(.boom-dark) .fallback-banner {
  color: #fbbf24;
}

.hit-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 10px;
}

.hit-item {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  display: grid;
  gap: 5px;
}

.hit-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
}

.hit-rank {
  font-family: var(--font-mono);
  font-weight: 700;
  color: var(--accent);
}

.hit-cat {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.hit-type {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--surface);
  color: var(--muted);
}

.hit-type.original {
  color: var(--success, #059669);
}

.hit-field {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--sub);
}

.hit-score {
  margin-left: auto;
  font-family: var(--font-mono);
  color: var(--muted);
}

.hit-title {
  border: 0;
  background: transparent;
  padding: 0;
  text-align: left;
  font-size: 13.5px;
  font-weight: 650;
  color: var(--ink);
  cursor: pointer;
  line-height: 1.4;
}

.hit-title.sm {
  font-size: 13px;
}

.hit-title:hover {
  color: var(--accent);
}

.hit-snippet {
  margin: 0;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.5;
}

/* Tab 3 */
.boundary-callout {
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--surface-subtle);
  border-left: 3px solid var(--accent);
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--sub);
}

.footnote {
  margin: 0;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.6;
}

.rec-live-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.rec-col {
  padding: 14px;
  border-radius: 12px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  display: grid;
  gap: 10px;
  align-content: start;
}

.rec-col-head {
  display: grid;
  gap: 6px;
}

.rec-col-head h3 {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
  color: var(--ink);
}

.rec-flags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11.5px;
  color: var(--muted);
}

.warn-txt {
  color: #d97706;
  font-weight: 600;
}

.rec-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}

.rec-list li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}

.rec-item-body {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.rec-sub {
  font-size: 11.5px;
  color: var(--muted);
}

@media (max-width: 1100px) {
  .kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .two-col-grid,
  .compare-grid,
  .rec-live-grid {
    grid-template-columns: 1fr;
  }
}
</style>
