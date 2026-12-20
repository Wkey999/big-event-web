// The server collapses markup and whitespace. Match the complete excerpt once,
// keeping UTF-16 offsets into sanitized text nodes, never interpreting HTML.
export function citationSpans(parts, excerpt) {
  if (typeof excerpt !== 'string' || !excerpt.trim()) return []
  const needle = excerpt.replace(/\s+/gu, ' ').trim()
  for (const gap of [' ', '']) {
    let text = ''
    const offsets = []
    parts.forEach((part, index) => {
      if (gap && text && !text.endsWith(' ')) {
        text += gap
        offsets.push(null)
      }
      for (let i = 0; i < part.length; i++) {
        const ch = /\s/u.test(part[i]) ? ' ' : part[i]
        if (ch === ' ' && text.endsWith(' ')) continue
        text += ch
        offsets.push([index, i])
      }
    })
    const start = text.indexOf(needle)
    if (start < 0) continue
    if (text.indexOf(needle, start + 1) !== -1) return []
    const spans = []
    for (const point of offsets.slice(start, start + needle.length)) {
      if (!point) continue
      const [node, pos] = point
      if (spans.at(-1)?.node === node) spans.at(-1).end = pos + 1
      else spans.push({node, start:pos, end:pos+1})
    }
    return spans
  }
  return []
}

export function markCitation(root, excerpt) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes = []
  while (walker.nextNode()) nodes.push(walker.currentNode)
  const spans = citationSpans(nodes.map(n => n.data), excerpt)
  let first
  for (const {node, start, end} of spans) {
    const range = document.createRange()
    range.setStart(nodes[node], start)
    range.setEnd(nodes[node], end)
    const mark = document.createElement('mark')
    range.surroundContents(mark)
    first ??= mark
  }
  return first
}
