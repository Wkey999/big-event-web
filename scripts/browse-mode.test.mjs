import test from 'node:test'
import assert from 'node:assert/strict'
import { browseMode } from '../src/utils/browseMode.js'

test('navigation and reading preserve the actual source', () => {
  for (const source of ['latest', 'recommend', 'popular', 'following', 'saved', 'history', 'ask', 'search']) {
    assert.equal(browseMode(source), source)
  }
})

test('missing, malformed or repeated query parameters fall back safely', () => {
  for (const value of [null, undefined, 'invalid', ['saved'], '__proto__', '']) {
    assert.equal(browseMode(value), 'latest')
  }
})
