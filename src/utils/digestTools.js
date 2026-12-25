export const ALL_CHANNEL = '全部'

export function groupDigestItems(items) {
  const map = new Map()
  for (const item of Array.isArray(items) ? items : []) {
    if (!item) continue
    const ch = String(item.channel || '综合').trim() || '综合'
    if (!map.has(ch)) map.set(ch, [])
    map.get(ch).push(item)
  }
  return Array.from(map.entries()).map(([channel, list]) => ({ channel, items: list }))
}

export function extractDigestChannels(items) {
  const groups = groupDigestItems(items)
  const total = groups.reduce((sum, g) => sum + g.items.length, 0)
  return [
    { channel: ALL_CHANNEL, count: total },
    ...groups.map((g) => ({ channel: g.channel, count: g.items.length })),
  ]
}

export function filterDigestGroups(groups, selectedChannel) {
  const list = Array.isArray(groups) ? groups : []
  if (!selectedChannel || selectedChannel === ALL_CHANNEL) return list
  return list.filter((g) => g.channel === selectedChannel)
}

function stripMarkdown(md) {
  return String(md || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[-*]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildDigestSpeechText(digest, items) {
  if (!digest) return ''
  const parts = []
  if (digest.title) {
    parts.push(`${digest.title}。`)
  }
  const summaryPlain = stripMarkdown(digest.summaryMd)
  if (summaryPlain) {
    parts.push(summaryPlain.slice(0, 600))
  }
  const list = Array.isArray(items) ? items.slice(0, 8) : []
  if (list.length) {
    parts.push('以下是本期精选条目要点。')
    list.forEach((item, index) => {
      const ch = item.channel ? `${item.channel}频道，` : ''
      const title = item.title || ''
      const brief = item.summary ? `，${String(item.summary).slice(0, 80)}` : ''
      parts.push(`第${index + 1}篇，${ch}${title}${brief}。`)
    })
  }
  return parts.join('')
}

function periodText(type) {
  return type === 'weekly' ? '每周周报' : '每日精选'
}

function modeText(mode) {
  return mode === 'llm' ? 'AI 机器人汇总' : '本地抽取降级'
}

export function buildDigestMarkdown(digest, items, formatDate = (v) => String(v || '')) {
  if (!digest) return ''
  const list = Array.isArray(items) ? items : []
  const groups = groupDigestItems(list)
  const originalCount = list.filter((i) => i.articleType === 'original').length
  const linkCount = list.length - originalCount

  const lines = [
    `# ${digest.title || 'BOOM 社区周报'}`,
    '',
    `- **周期类型**：${periodText(digest.periodType)}`,
    `- **期号**：${digest.periodKey || '—'}`,
    `- **生成时间**：${formatDate(digest.generatedAt) || '—'}`,
    `- **生成模式**：${modeText(digest.mode)}${digest.fallbackReason ? `（${digest.fallbackReason}）` : ''}`,
    `- **收录规模**：共 ${digest.articleCount ?? list.length} 篇（站内原创 ${originalCount} / 精选外链 ${linkCount}），覆盖 ${digest.channelCount ?? groups.length} 个频道`,
    '',
  ]

  if (digest.summaryMd && String(digest.summaryMd).trim()) {
    lines.push('## 本期导读', '', String(digest.summaryMd).trim(), '')
  }

  if (groups.length) {
    lines.push('## 分频道精选列表', '')
    for (const group of groups) {
      lines.push(`### ${group.channel}（${group.items.length} 篇）`, '')
      for (const item of group.items) {
        const typeTag = item.articleType === 'original' ? '站内原创' : '精选外链'
        const by = item.source || item.author || '社区作者'
        const siteLink = item.id ? `/read/${item.id}` : ''
        const titleLine = item.url && /^https?:\/\//i.test(item.url)
          ? `- **[${item.title}](${item.url})** · \`${typeTag}\` · ${by}`
          : `- **${item.title}** · \`${typeTag}\` · ${by}`
        lines.push(titleLine)
        if (item.summary) lines.push(`  - 摘要：${String(item.summary).trim()}`)
        if (item.reason) lines.push(`  - 入选理由：${String(item.reason).trim()}`)
        if (siteLink) lines.push(`  - 站内路径：\`${siteLink}\``)
      }
      lines.push('')
    }
  }

  return lines.join('\n').trim() + '\n'
}

export function buildDigestFilename(digest) {
  const prefix = digest?.periodType === 'weekly' ? 'BOOM-每周周报' : 'BOOM-每日精选'
  const rawKey = String(digest?.periodKey || 'latest').replace(/[^a-zA-Z0-9_-]+/g, '-')
  return `${prefix}-${rawKey}.md`
}
