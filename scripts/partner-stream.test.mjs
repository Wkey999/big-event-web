import { test } from 'node:test'
import assert from 'node:assert/strict'
import { consumePartnerStream } from '../src/api/partner.js'

function sseStream(frames) {
  const encoded = new TextEncoder().encode(frames)
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < encoded.length; i += 7) {
        controller.enqueue(encoded.subarray(i, i + 7))
      }
      controller.close()
    },
  })
}

test('parses LLM streaming chunks, mode meta, and clickable reference callbacks', async () => {
  const deltas = []
  let metaReceived = null
  let refsReceived = []

  const payload =
    'event:meta\ndata:{"type":"meta","value":{"mode":"llm","fallbackReason":null,"model":"custom:deepseek/deepseek-chat"}}\n\n' +
    'event:delta\ndata:{"type":"delta","value":"核心要点："}\n\n' +
    'event:delta\ndata:{"type":"delta","value":"双路召回与 RRF 融合。"}\n\n' +
    'event:references\ndata:{"type":"references","value":[{"id":103,"excerpt":"BM25 与稠密向量双路召回"},{"id":999,"excerpt":"其他文章忽略"}]}\n\n' +
    'event:done\ndata:{"type":"done","value":{"mode":"llm","fallbackReason":null,"model":"custom:deepseek/deepseek-chat"}}\n\n'

  const state = await consumePartnerStream(sseStream(payload), 103, {
    onMeta: m => { metaReceived = m },
    onDelta: chunk => deltas.push(chunk),
    onReferences: refs => { refsReceived = refs },
  })

  assert.equal(state.mode, 'llm')
  assert.equal(state.fallbackReason, '')
  assert.equal(state.model, 'custom:deepseek/deepseek-chat')
  assert.deepEqual(deltas, ['核心要点：', '双路召回与 RRF 融合。'])
  assert.equal(state.text, '核心要点：双路召回与 RRF 融合。')
  assert.equal(refsReceived.length, 1)
  assert.equal(refsReceived[0].excerpt, 'BM25 与稠密向量双路召回')
  assert.equal(state.excerpt, 'BM25 与稠密向量双路召回')
  assert.deepEqual(metaReceived, { mode: 'llm', fallbackReason: '', model: 'custom:deepseek/deepseek-chat' })
})

test('switches cleanly to local_fallback state with reason and preserves excerpts', async () => {
  const metaUpdates = []
  const payload =
    'event:meta\ndata:{"type":"meta","value":{"mode":"local_fallback","fallbackReason":"未配置个人 API Key，已自动切换本地证据摘录","model":null}}\n\n' +
    'event:delta\ndata:{"type":"delta","value":"本地证据摘录 · 本文核心片段"}\n\n' +
    'event:references\ndata:{"type":"references","value":[{"id":103,"excerpt":"平滑常数 k 设为 60"}]}\n\n' +
    'event:done\ndata:{"type":"done","value":{"mode":"local_fallback","fallbackReason":"未配置个人 API Key，已自动切换本地证据摘录","model":null}}\n\n'

  const state = await consumePartnerStream(sseStream(payload), 103, {
    onMeta: m => metaUpdates.push(m),
  })

  assert.equal(state.mode, 'local_fallback')
  assert.match(state.fallbackReason, /本地证据摘录/)
  assert.equal(state.excerpt, '平滑常数 k 设为 60')
  assert.equal(metaUpdates.length, 1)
  assert.equal(metaUpdates[0].mode, 'local_fallback')
})

test('handles preference proposal event cleanly without emitting text or references', async () => {
  let proposed = null
  const payload =
    'event:proposal\ndata:{"type":"proposal","value":{"id":3,"name":"RAG"}}\n\n' +
    'event:done\ndata:{"type":"done","value":{"mode":"proposal","fallbackReason":null,"model":null}}\n\n'

  const state = await consumePartnerStream(sseStream(payload), 103, {
    onProposal: p => { proposed = p },
  })

  assert.deepEqual(proposed, { id: 3, name: 'RAG' })
  assert.deepEqual(state.proposal, { id: 3, name: 'RAG' })
  assert.equal(state.references.length, 0)
})
