const SIGNAL_META = {
  interest: { code: 'interest', label: '兴趣频道', tone: 'interest' },
  profile: { code: 'profile', label: '画像匹配', tone: 'profile' },
  semantic: { code: 'semantic', label: '语义相似', tone: 'semantic' },
  popular: { code: 'popular', label: '近期热门', tone: 'popular' },
  original: { code: 'original', label: '站内原创', tone: 'original' },
  explore: { code: 'explore', label: '多样探索', tone: 'explore' },
  seen: { code: 'seen', label: '近期互动', tone: 'muted' },
  reduced: { code: 'reduced', label: '已降权', tone: 'muted' },
}

/**
 * Resolve a single deterministic recommendation signal badge from real backend fields.
 * Never fabricates a signal when neither recommendationSignal nor recommendationReason exists.
 */
export function resolveRecommendationSignal(article) {
  if (!article || typeof article !== 'object') return null

  const rawCode = typeof article.recommendationSignal === 'string'
    ? article.recommendationSignal.trim().toLowerCase()
    : ''
  if (rawCode && Object.hasOwn(SIGNAL_META, rawCode)) {
    return SIGNAL_META[rawCode]
  }

  const reason = typeof article.recommendationReason === 'string'
    ? article.recommendationReason.trim()
    : ''
  if (!reason) return null

  if (reason.includes('降低')) return SIGNAL_META.reduced
  if (reason.includes('读过')) return SIGNAL_META.seen
  if (reason.includes('选择') && reason.includes('兴趣')) return SIGNAL_META.interest
  if (reason.includes('相似')) return SIGNAL_META.semantic
  if (reason.includes('关注较多')) return SIGNAL_META.profile
  if (reason.includes('热门')) return SIGNAL_META.popular
  if (reason.includes('原创')) return SIGNAL_META.original
  if (reason.includes('探索') || reason.includes('新鲜')) return SIGNAL_META.explore
  return null
}
