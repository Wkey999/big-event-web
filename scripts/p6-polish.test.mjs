import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clearSearchHistory,
  loadSearchHistory,
  MAX_SEARCH_HISTORY,
  recordSearchHistory,
  removeSearchHistoryItem,
  resolveAccountScope,
} from '../src/utils/searchHistory.js'
import {
  ALL_CHANNEL,
  buildDigestFilename,
  buildDigestMarkdown,
  buildDigestSpeechText,
  extractDigestChannels,
  filterDigestGroups,
  groupDigestItems,
} from '../src/utils/digestTools.js'
import {
  ASK_CONTEXT_TTL_MS,
  clearAskSession,
  isAskContextExpired,
  loadAskSession,
  resolveAskScope,
  saveAskSession,
  trimAskSession,
} from '../src/utils/askSession.js'
import { resolveRecommendationSignal } from '../src/utils/recommendationSignal.js'

function createMemoryStorage() {
  const map = new Map()
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null
    },
    setItem(k, v) {
      map.set(k, String(v))
    },
    removeItem(k) {
      map.delete(k)
    },
  }
}

test('search history deduplicates, caps at 12, removes single item, and isolates by account', () => {
  const storage = createMemoryStorage()
  const scopeA = resolveAccountScope({ id: 7, username: 'alice' }, 'tok-a')
  const scopeB = resolveAccountScope({ id: 9, username: 'bob' }, 'tok-b')
  const guest = resolveAccountScope(null, '')

  assert.notEqual(scopeA, scopeB)
  assert.notEqual(scopeA, guest)
  assert.equal(guest, 'guest')

  for (let i = 1; i <= 15; i++) {
    recordSearchHistory(storage, scopeA, `关键词${i}`)
  }
  const capped = loadSearchHistory(storage, scopeA)
  assert.equal(capped.length, MAX_SEARCH_HISTORY)
  assert.equal(capped[0], '关键词15')
  assert.equal(capped.at(-1), '关键词4')

  // Case-insensitive dedup moves latest casing to front
  recordSearchHistory(storage, scopeA, 'Spring Boot')
  recordSearchHistory(storage, scopeA, 'spring boot')
  const deduped = loadSearchHistory(storage, scopeA)
  assert.equal(deduped[0], 'spring boot')
  assert.equal(deduped.filter((x) => x.toLowerCase() === 'spring boot').length, 1)

  // Account B and guest stay isolated
  recordSearchHistory(storage, scopeB, 'Rust 异步')
  assert.deepEqual(loadSearchHistory(storage, scopeB), ['Rust 异步'])
  assert.deepEqual(loadSearchHistory(storage, guest), [])

  // Single delete & clear only affect target scope
  removeSearchHistoryItem(storage, scopeA, 'spring boot')
  assert.ok(!loadSearchHistory(storage, scopeA).includes('spring boot'))
  clearSearchHistory(storage, scopeA)
  assert.deepEqual(loadSearchHistory(storage, scopeA), [])
  assert.deepEqual(loadSearchHistory(storage, scopeB), ['Rust 异步'])
})

test('digest tools extract channel counts, filter groups, synthesize speech, and build structured Markdown', () => {
  const digest = {
    id: 12,
    periodType: 'weekly',
    periodKey: '2026-W52',
    title: 'BOOM 第 52 周技术精选',
    generatedAt: '2026-12-26T08:00:00',
    mode: 'extractive_fallback',
    fallbackReason: 'llm_unconfigured',
    articleCount: 3,
    channelCount: 2,
    summaryMd: '## 本周焦点\n- **AI Agent** 工程化实践升温\n- `MySQL` 检索性能调优',
  }
  const items = [
    {
      id: 101,
      channel: '技术',
      articleType: 'original',
      title: 'Spring Boot 混合检索实践',
      author: '小明',
      summary: '结合 BM25 与向量索引提升召回率。',
      reason: '站内高赞原创长文',
    },
    {
      id: 102,
      channel: '技术',
      articleType: 'link',
      title: 'BGE Embedding 工程指南',
      source: 'HuggingFace',
      url: 'https://example.com/bge',
      summary: '向量归一化与相似度阈值调参经验。',
      reason: '外部权威指南',
    },
    {
      id: 103,
      channel: '设计',
      articleType: 'original',
      title: '日夜双主题设计令牌系统',
      author: '阿林',
      summary: '用 CSS 变量统一全站卡片与表单对比度。',
      reason: '设计频道精选',
    },
  ]

  const channels = extractDigestChannels(items)
  assert.deepEqual(channels, [
    { channel: ALL_CHANNEL, count: 3 },
    { channel: '技术', count: 2 },
    { channel: '设计', count: 1 },
  ])

  const groups = groupDigestItems(items)
  assert.equal(filterDigestGroups(groups, ALL_CHANNEL).length, 2)
  const techOnly = filterDigestGroups(groups, '技术')
  assert.equal(techOnly.length, 1)
  assert.equal(techOnly[0].items.length, 2)

  const speech = buildDigestSpeechText(digest, items)
  assert.match(speech, /BOOM 第 52 周技术精选/)
  assert.doesNotMatch(speech, /\*\*|##|`/)
  assert.match(speech, /Spring Boot 混合检索实践/)

  const md = buildDigestMarkdown(digest, items, (v) => v)
  assert.match(md, /^# BOOM 第 52 周技术精选/m)
  assert.match(md, /2026-W52/)
  assert.match(md, /本地抽取降级（llm_unconfigured）/)
  assert.match(md, /## 本期导读/)
  assert.match(md, /### 技术（2 篇）/)
  assert.match(md, /\[BGE Embedding 工程指南\]\(https:\/\/example\.com\/bge\)/)
  assert.match(md, /\/read\/101/)
  assert.equal(buildDigestFilename(digest), 'BOOM-每周周报-2026-W52.md')
})

test('ask session persists per user, enforces capacity bounds, and flags 15-minute context TTL expiry', () => {
  const storage = createMemoryStorage()
  const scope1 = resolveAskScope({ id: 1, username: 'u1' }, 't1')
  const scope2 = resolveAskScope({ id: 2, username: 'u2' }, 't2')
  const t0 = 1_700_000_000_000

  saveAskSession(storage, scope1, {
    updatedAt: t0,
    context: { id: 'ctx-abc', count: 3, selected: 1, more: false },
    turns: [
      {
        id: 'turn-1',
        question: '推荐几篇 Spring Boot 文章',
        answer: '为你找到 3 篇相关文章。',
        references: [{ id: 50, title: 'Spring Boot 入门', summary: '实战记录' }],
        mode: 'local',
        degraded: false,
        createdAt: t0,
      },
    ],
  })

  // Fresh restore within 15 min keeps active context
  const fresh = loadAskSession(storage, scope1, t0 + 5 * 60 * 1000)
  assert.equal(fresh.contextExpired, false)
  assert.equal(fresh.session.context?.id, 'ctx-abc')
  assert.equal(fresh.session.turns.length, 1)

  // Other user cannot see scope1 session
  assert.equal(loadAskSession(storage, scope2, t0 + 1000).session, null)

  // Expired (> 15 min) preserves visible turns for reading but clears stale context
  assert.equal(isAskContextExpired({ updatedAt: t0, context: { id: 'ctx-abc' } }, t0 + ASK_CONTEXT_TTL_MS + 1), true)
  const expired = loadAskSession(storage, scope1, t0 + ASK_CONTEXT_TTL_MS + 5000)
  assert.equal(expired.contextExpired, true)
  assert.equal(expired.session.context, null)
  assert.equal(expired.session.turns.length, 1)
  assert.equal(expired.session.turns[0].question, '推荐几篇 Spring Boot 文章')

  // Capacity bound trims oldest turns
  const hugeTurns = Array.from({ length: 16 }, (_, idx) => ({
    id: `t-${idx}`,
    question: `问题 ${idx}`,
    answer: '回答内容'.repeat(800),
    references: [],
    mode: 'local',
    createdAt: t0 + idx * 1000,
  }))
  const trimmed = trimAskSession({ updatedAt: t0, context: null, turns: hugeTurns }, 10, 12_000)
  assert.ok(trimmed.turns.length <= 10)
  assert.ok(JSON.stringify(trimmed).length <= 12_000)
  assert.equal(trimmed.turns.at(-1).question, '问题 15')

  clearAskSession(storage, scope1)
  assert.equal(loadAskSession(storage, scope1, t0).session, null)
})

test('recommendation signal resolves real backend codes and fallback reasons without fabricating', () => {
  assert.equal(resolveRecommendationSignal({ recommendationSignal: 'interest' })?.label, '兴趣频道')
  assert.equal(resolveRecommendationSignal({ recommendationSignal: 'semantic' })?.label, '语义相似')
  assert.equal(resolveRecommendationSignal({ recommendationSignal: 'popular' })?.label, '近期热门')
  assert.equal(resolveRecommendationSignal({ recommendationSignal: 'original' })?.label, '站内原创')
  assert.equal(resolveRecommendationSignal({ recommendationReason: '来自你近期关注较多的频道' })?.label, '画像匹配')
  assert.equal(resolveRecommendationSignal({ recommendationReason: '探索其他频道的新内容' })?.label, '多样探索')
  assert.equal(resolveRecommendationSignal({ title: '普通最新列表文章' }), null)
})
