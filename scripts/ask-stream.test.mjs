import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readEvents } from '../src/api/askStream.js'

function bytes(data) {
  const encoded = new TextEncoder().encode(data)
  return new ReadableStream({
    start(controller) {
      for (const byte of encoded) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  })
}

test('handles split UTF-8, heartbeat, references, and CRLF', async () => {
  const received = []
  await readEvents(bytes(':keepalive\n\nevent:delta\r\ndata:{"type":"delta","value":"中文"}\r\n\r\n' +
    'data: {"type":"references","value":[{"id":2}]}\n\ndata:{"type":"done"}\n\n'), e => received.push(e.value))
  assert.deepEqual(received, ['中文', [{ id: 2 }]])
})

test('early EOF never counts as a complete answer', async () => {
  await assert.rejects(readEvents(bytes('data:{"type":"delta","value":"半句"}\n\n'), () => {}), /提前结束/)
})

test('surfaces controlled server failures', async () => {
  await assert.rejects(readEvents(bytes('data:{"type":"failure","value":"不可用"}\n\n'), () => {}), /不可用/)
})

test('bookmark arrives only with the final done frame', async () => {
  const bookmark = { id: 'test-id', count: 3, selected: 2, more: true }
  const data = 'data:' + JSON.stringify({ type: 'done', value: bookmark }) + '\n\n'
  assert.deepEqual(await readEvents(bytes(data), () => assert.fail()), bookmark)
})
