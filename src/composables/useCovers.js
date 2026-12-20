import { computed, ref, watch } from 'vue'
import { matchCovers } from '../utils/covers.js'

// Keep only local photo choices in memory so opening the reader keeps the same illustration.
const recent = new Map()
export function useCovers(rows, names, scope, page) {
  const failedCovers = ref(new Set())
  const pages = new Map()
  if (scope) watch(scope, () => {
    failedCovers.value.clear()
    pages.clear()
  }, {flush:'sync'})
  const cards = computed(() => {
    const reserved = page ? [...pages].filter(([id]) => id !== page.value).flatMap(([,urls]) => urls) : []
    return matchCovers(rows.value, names.value, failedCovers.value, recent, reserved)
  })
  watch(cards, list => {
    if (page && list.length) pages.set(page.value, list.map(a => a.cover).filter(Boolean))
    for (const a of list) {
      if (!a.cover.startsWith('/editorial/')) continue
      recent.delete(a.id)
      recent.set(a.id, a.cover)
      if (recent.size > 500) recent.delete(recent.keys().next().value)
    }
  }, { immediate:true })
  return { cards, failedCovers }
}
