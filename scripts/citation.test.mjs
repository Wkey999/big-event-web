import test from 'node:test'
import assert from 'node:assert/strict'
import {citationSpans} from '../src/utils/citation.js'

test('maps a full excerpt over markup, line breaks and supplementary characters', () => {
  assert.deepEqual(citationSpans(['前文😀正文', '\n  引用后文'], '😀正文 引用'), [
    {node:0,start:2,end:6}, {node:1,start:3,end:5}
  ])
})
test('missing, ambiguous and edited excerpts never produce a false location', () => {
  for (const excerpt of [null,' ', '内容', '内容已修改']) {
    assert.deepEqual(citationSpans(['内容', '内容'], excerpt), [])
  }
})
