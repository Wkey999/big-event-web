const KEY_PREFIX = 'boom:search-history:'
export const MAX_SEARCH_HISTORY = 12

function hashToken(token) {
  let h = 2166136261
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

/**
 * Resolve per-account isolation scope so different logged-in users and guests
 * never share local search history or persisted AI chat sessions.
 */
export function resolveAccountScope(userInfo, token) {
  if (userInfo && userInfo.id != null) return `user-${userInfo.id}`
  if (userInfo && userInfo.username) return `user-${String(userInfo.username).trim()}`
  const tok = typeof token === 'string' ? token.trim() : ''
  if (tok) return `tok-${hashToken(tok)}`
  return 'guest'
}

export function searchHistoryKey(scope) {
  return `${KEY_PREFIX}${scope || 'guest'}`
}

export function loadSearchHistory(storage, scope) {
  if (!storage) return []
  try {
    const raw = storage.getItem(searchHistoryKey(scope))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set()
    const clean = []
    for (const item of parsed) {
      const value = typeof item === 'string' ? item.trim().slice(0, 100) : ''
      if (!value) continue
      const lower = value.toLowerCase()
      if (seen.has(lower)) continue
      seen.add(lower)
      clean.push(value)
      if (clean.length >= MAX_SEARCH_HISTORY) break
    }
    return clean
  } catch {
    return []
  }
}

export function recordSearchHistory(storage, scope, keyword, max = MAX_SEARCH_HISTORY) {
  const value = String(keyword || '').trim().slice(0, 100)
  const current = loadSearchHistory(storage, scope)
  if (!value) return current
  const lower = value.toLowerCase()
  const next = [value, ...current.filter((item) => item.toLowerCase() !== lower)].slice(0, max)
  if (storage) {
    try {
      storage.setItem(searchHistoryKey(scope), JSON.stringify(next))
    } catch {
      // ignore storage quota errors
    }
  }
  return next
}

export function removeSearchHistoryItem(storage, scope, keyword) {
  const target = String(keyword || '').trim().toLowerCase()
  const next = loadSearchHistory(storage, scope).filter((item) => item.toLowerCase() !== target)
  if (storage) {
    try {
      if (next.length) storage.setItem(searchHistoryKey(scope), JSON.stringify(next))
      else storage.removeItem(searchHistoryKey(scope))
    } catch {
      // ignore storage errors
    }
  }
  return next
}

export function clearSearchHistory(storage, scope) {
  if (storage) {
    try {
      storage.removeItem(searchHistoryKey(scope))
    } catch {
      // ignore storage errors
    }
  }
  return []
}
