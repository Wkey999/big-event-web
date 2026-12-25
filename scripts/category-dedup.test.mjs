import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function readText(relPath) {
  return readFileSync(path.join(root, relPath), 'utf8')
}

test('CommunityLayout provides channelsKey and SearchView / ArticleReadView reuse it without duplicate listCategories()', () => {
  const layout = readText('src/views/layout/CommunityLayout.vue')
  assert.match(layout, /provide\(\s*channelsKey\b/)
  assert.match(layout, /listCategories\(\)/)

  for (const relPath of ['src/views/SearchView.vue', 'src/views/ArticleReadView.vue']) {
    const src = readText(relPath)
    assert.match(src, /inject\(\s*channelsKey\s*,\s*null\s*\)/, `${relPath} must inject channelsKey`)
    assert.match(
      src,
      /if\s*\(\s*!injectedChannels\s*\)\s*\{\s*listCategories\(/s,
      `${relPath} must only call listCategories() as standalone fallback when channelsKey is absent`,
    )
  }
})

test('searchArticles sets explicit timeout >= 30000ms for cold-start hybrid search', () => {
  const api = readText('src/api/article.js')
  const match = api.match(/export const searchArticles\b[^\n]*timeout:\s*(\d+)/)
  assert.ok(match, 'searchArticles must configure an explicit timeout')
  assert.ok(Number(match[1]) >= 30000, `expected timeout >= 30000, got ${match[1]}`)
})
