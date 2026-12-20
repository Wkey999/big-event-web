// Adapted from GameMate 3aa5a57, audio/tts.rs and pipeline/speech.rs.
// Copyright (c) 2026 Wkey999. MIT license in public/licenses/GameMate.txt.
export function splitSentences(text) {
  text = text.trim()
  if (!text) return []
  if ([...text].length <= 28) return [text]
  const parts = text.split(/(?<=[。！？!?；;\n])/u).map(s => s.trim()).filter(Boolean)
  const merged = []
  for (const part of parts) {
    const prev = merged.at(-1)
    if (prev && ([...prev].length < 10 ||
        ([...part].length < 8 && [...(prev + part)].length <= 42))) {
      merged[merged.length - 1] += part
    } else merged.push(part)
  }
  if (merged.length >= 2 && [...merged.at(-1)].length < 8) {
    const tail = merged.pop()
    merged[merged.length - 1] += tail
  }
  return merged
}

export function speechQueue(synth, Utterance, state, started = () => {}) {
  let generation = 0
  let buffer = ''
  let active = false
  let blocked = false
  const pending = []

  function stop() {
    generation++
    pending.length = 0
    buffer = ''
    blocked = true
    if (active) synth?.cancel()
    active = false
    state(false, '')
  }

  function next() {
    if (active || blocked || !pending.length) return
    const voice = synth?.getVoices().find(v => v.localService && /^zh([-_]|$)/i.test(v.lang))
    if (!voice || !Utterance) {
      stop()
      state(false, '没有可用的本地中文音色，请检查系统语音设置。')
      return
    }
    const token = generation
    const utterance = new Utterance(pending.shift())
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.onstart = () => {
      if (token === generation && active) started()
    }
    utterance.onend = () => {
      if (token !== generation) return
      active = false
      if (pending.length) next()
      else state(false, '')
    }
    utterance.onerror = () => {
      if (token !== generation) return
      stop()
      state(false, '朗读未完成，请点击重新朗读。')
    }
    active = true
    state(true, '')
    try { synth.speak(utterance) } catch { utterance.onerror() }
  }

  function push(delta, final = false) {
    if (blocked) return
    buffer += delta
    let end = final ? buffer.length : 0
    if (!final) {
      for (const m of buffer.matchAll(/[。！？!?；;\n]/gu)) {
        if (m.index >= 9) end = m.index + 1
      }
      if (!end && buffer.length > 160) end = [...buffer].slice(0, 140).join('').length
    }
    if (!end) return
    const text = buffer.slice(0, end).replace(/https?:\/\/\S+/g, '').replace(/[*#`]/g, '')
    buffer = buffer.slice(end)
    pending.push(...splitSentences(text))
    next()
  }
  return { begin() { stop(); blocked = false }, push, stop }
}

export function pcmWav(samples) {
  const data = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(data)
  const write = (i, value) => [...value].forEach((ch, j) => view.setUint8(i + j, ch.charCodeAt(0)))
  write(0, 'RIFF')
  view.setUint32(4, data.byteLength - 8, true)
  write(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16000, true)
  view.setUint32(28, 32000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  write(36, 'data')
  view.setUint32(40, data.byteLength - 44, true)
  samples.forEach((sample, i) => {
    const x = Math.min(1, Math.max(-1, sample))
    view.setInt16(44 + 2 * i, Math.round(x * (x < 0 ? 32768 : 32767)), true)
  })
  return data
}
