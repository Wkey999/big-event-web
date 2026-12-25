import { resolveAccountScope } from './searchHistory.js'

const KEY_PREFIX = 'boom:ask-session:'
export const ASK_CONTEXT_TTL_MS = 15 * 60 * 1000
export const MAX_ASK_TURNS = 10
export const MAX_ASK_STORAGE_CHARS = 48_000
const MAX_ANSWER_CHARS = 4000
const MAX_EXCERPT_CHARS = 320

export function resolveAskScope(userInfo, token) {
  return resolveAccountScope(userInfo, token)
}

export function askSessionKey(scope) {
  return `${KEY_PREFIX}${scope || 'guest'}`
}

export function isAskContextExpired(session, now = Date.now(), ttlMs = ASK_CONTEXT_TTL_MS) {
  if (!session || !session.context || !session.context.id) return false
  const updatedAt = Number(session.updatedAt)
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return true
  return now - updatedAt > ttlMs
}

function sanitizeReference(ref) {
  if (!ref || typeof ref !== 'object' || ref.id == null) return null
  return {
    id: ref.id,
    title: String(ref.title || '').slice(0, 200),
    summary: ref.summary ? String(ref.summary).slice(0, MAX_EXCERPT_CHARS) : '',
    excerpt: ref.excerpt ? String(ref.excerpt).slice(0, MAX_EXCERPT_CHARS) : '',
    recommendationReason: ref.recommendationReason ? String(ref.recommendationReason).slice(0, 120) : '',
    sourceUrl: ref.sourceUrl ? String(ref.sourceUrl).slice(0, 400) : '',
    sourceName: ref.sourceName ? String(ref.sourceName).slice(0, 80) : '',
    authorNickname: ref.authorNickname ? String(ref.authorNickname).slice(0, 80) : '',
    categoryName: ref.categoryName ? String(ref.categoryName).slice(0, 60) : '',
    publishedAt: ref.publishedAt || null,
  }
}

function sanitizeTurn(turn) {
  if (!turn || typeof turn !== 'object' || !turn.question) return null
  const refs = Array.isArray(turn.references)
    ? turn.references.map(sanitizeReference).filter(Boolean).slice(0, 8)
    : []
  return {
    id: String(turn.id || `${turn.createdAt || Date.now()}`),
    question: String(turn.question).slice(0, 200),
    answer: String(turn.answer || '').slice(0, MAX_ANSWER_CHARS),
    references: refs,
    mode: String(turn.mode || 'local'),
    degraded: Boolean(turn.degraded),
    notice: turn.notice ? String(turn.notice).slice(0, 300) : '',
    timings: turn.timings && typeof turn.timings === 'object' ? { ...turn.timings } : {},
    createdAt: Number(turn.createdAt) || Date.now(),
  }
}

function sanitizeContext(ctx) {
  if (!ctx || typeof ctx !== 'object' || !ctx.id) return null
  return {
    id: String(ctx.id),
    count: Number(ctx.count) || 0,
    selected: ctx.selected == null ? null : Number(ctx.selected),
    more: Boolean(ctx.more),
  }
}

export function trimAskSession(session, maxTurns = MAX_ASK_TURNS, maxChars = MAX_ASK_STORAGE_CHARS) {
  const turns = Array.isArray(session?.turns)
    ? session.turns.map(sanitizeTurn).filter(Boolean).slice(-maxTurns)
    : []
  const payload = {
    version: 1,
    updatedAt: Number(session?.updatedAt) || Date.now(),
    context: sanitizeContext(session?.context),
    turns,
  }
  while (payload.turns.length > 1 && JSON.stringify(payload).length > maxChars) {
    payload.turns.shift()
  }
  if (JSON.stringify(payload).length > maxChars && payload.turns.length === 1) {
    payload.turns[0].answer = payload.turns[0].answer.slice(0, 1200)
    payload.turns[0].references = payload.turns[0].references.slice(0, 3)
  }
  return payload
}

export function loadAskSession(storage, scope, now = Date.now(), ttlMs = ASK_CONTEXT_TTL_MS) {
  if (!storage) return { session: null, contextExpired: false }
  try {
    const raw = storage.getItem(askSessionKey(scope))
    if (!raw) return { session: null, contextExpired: false }
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.turns) || !parsed.turns.length) {
      return { session: null, contextExpired: false }
    }
    const clean = trimAskSession(parsed)
    if (!clean.turns.length) return { session: null, contextExpired: false }
    const expired = isAskContextExpired(clean, now, ttlMs)
    if (expired) {
      clean.context = null
    }
    return { session: clean, contextExpired: expired }
  } catch {
    return { session: null, contextExpired: false }
  }
}

export function saveAskSession(storage, scope, session) {
  if (!storage || !session) return null
  const clean = trimAskSession(session)
  try {
    if (!clean.turns.length) {
      storage.removeItem(askSessionKey(scope))
      return null
    }
    storage.setItem(askSessionKey(scope), JSON.stringify(clean))
    return clean
  } catch {
    return null
  }
}

export function clearAskSession(storage, scope) {
  if (!storage) return
  try {
    storage.removeItem(askSessionKey(scope))
  } catch {
    // ignore storage errors
  }
}
