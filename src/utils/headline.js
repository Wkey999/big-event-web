// Keep Chinese words together in large display type without changing stored titles.
const wordBreaker = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('zh-CN', { granularity: 'word' }) : null
export function headlineWords(text) {
  if (!wordBreaker) return [text]
  const words = []
  for (const { segment, isWordLike } of wordBreaker.segment(text)) {
    if (!isWordLike && words.length) words[words.length - 1] += segment
    else words.push(segment)
  }
  return words
}
