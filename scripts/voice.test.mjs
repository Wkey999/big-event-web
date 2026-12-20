import test from 'node:test'
import assert from 'node:assert/strict'
import { pcmWav, speechQueue, splitSentences } from '../src/utils/voice.js'

function setup(localService = true) {
  const played = []
  const changes = []
  let cancelled = 0
  const synth = {
    getVoices: () => [{ localService, lang: 'zh-CN' }],
    speak: utterance => played.push(utterance),
    cancel: () => { cancelled++; played.at(-1)?.onend() },
  }
  const queue = speechQueue(synth, class { constructor(text) { this.text = text } },
    (active, error) => changes.push({ active, error }))
  queue.begin()
  return { queue, played, changes, cancelled: () => cancelled }
}

test('PCM16 WAV has the exact format required by SenseVoice', () => {
  const wav = new DataView(pcmWav(new Float32Array([-2, 0, 2])))
  assert.equal(wav.getUint16(22, true), 1)
  assert.equal(wav.getUint32(24, true), 16000)
  assert.equal(wav.getUint16(34, true), 16)
  assert.equal(wav.getUint32(40, true), 6)
  assert.equal(wav.getInt16(44, true), -32768)
  assert.equal(wav.getInt16(48, true), 32767)
})

test('short answers stay intact and the short tail is merged', () => {
  assert.deepEqual(splitSentences('好的。你想听哪一篇？'), ['好的。你想听哪一篇？'])
  assert.deepEqual(splitSentences('我给你找到几篇技术文章。第一篇讲的是数据库缓存的失效问题。请查收。'),
    ['我给你找到几篇技术文章。', '第一篇讲的是数据库缓存的失效问题。请查收。'])
})

test('FIFO waits for completion and flushes unfinished last sentence', () => {
  const { queue, played } = setup()
  queue.push('这是第一句话需要顺序播报。')
  queue.push('这是第二句话不能抢播。')
  queue.push('最后', true)
  assert.equal(played.length, 1)
  played[0].onend()
  assert.equal(played[1].text, '这是第二句话不能抢播。')
  played[1].onend()
  assert.equal(played[2].text, '最后')
})

test('interrupt ignores stale completions and drops remaining text', () => {
  const { queue, played, cancelled } = setup()
  queue.push('我来为你读出第一篇内容。')
  queue.push('这一句不会在打断后播出。')
  queue.stop()
  queue.push('迟到的回复', true)
  queue.begin()
  queue.push('新回答', true)
  played[0].onend()
  assert.equal(cancelled(), 1)
  assert.deepEqual(played.map(p => p.text), ['我来为你读出第一篇内容。', '新回答'])
})

test('remote voices are not selected as a fallback', () => {
  const { queue, played, changes } = setup(false)
  queue.push('仅限本地朗读', true)
  assert.equal(played.length, 0)
  assert.match(changes.at(-1).error, /本地中文/)
})

test('only the active generation can report a speech start', () => {
  const played = []
  let starts = 0
  const synth = {
    getVoices: () => [{ localService: true, lang: 'zh-CN' }],
    speak: item => played.push(item),
    cancel() {},
  }
  const queue = speechQueue(synth, class {}, () => {}, () => starts++)
  queue.begin()
  queue.push('旧回答', true)
  queue.begin()
  queue.push('新回答', true)
  played[0].onstart()
  assert.equal(starts, 0)
  played[1].onstart()
  assert.equal(starts, 1)
})
