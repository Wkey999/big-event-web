// URL parameters are untrusted. Keep the allowlist aligned with BrowseLogDTO.
const sources = new Set(['latest', 'recommend', 'search', 'ask', 'popular', 'following', 'saved', 'history'])

export function browseMode(value) {
  return sources.has(value) ? value : 'latest'
}
