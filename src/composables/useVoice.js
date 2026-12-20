import { onBeforeUnmount, ref } from 'vue'
import request from '@/utils/request'
import { pcmWav, speechQueue } from '@/utils/voice'

export function useVoice(question, submittedQuestion, onSpeechStart) {
  const asrMs = ref(null)
  const phase = ref('idle')
  const seconds = ref(0)
  const message = ref('')
  const speaking = ref(false)
  const autoplay = ref(false)
  const synth = window.speechSynthesis
  synth?.getVoices()
  const speech = speechQueue(synth, window.SpeechSynthesisUtterance, (active, error) => {
    speaking.value = active
    if (error) message.value = error
  }, onSpeechStart)
  let session

  function release(s) {
    clearTimeout(s.timer)
    s.stream?.getTracks().forEach(track => track.stop())
    if (s.node) s.node.port.onmessage = null
    s.node?.disconnect()
    s.context?.close().catch(() => {})
  }

  function cancel() {
    const s = session
    session = null
    if (s) {
      s.abort.abort()
      release(s)
    }
    phase.value = 'idle'
    message.value = ''
  }

  async function finish() {
    if (phase.value !== 'recording') return
    const s = session
    phase.value = 'processing'
    release(s)
    try {
      if (s.size < 3200) {
        message.value = '录音太短，请再试一次。'
        return
      }
      const start = performance.now()
      const { data } = await request.post('/article/voice/transcribe', pcmWav(s.pcm.subarray(0, s.size)), {
        signal: s.abort.signal,
        headers: { 'Content-Type': 'audio/wav' },
        timeout: 18000,
        silent: true,
      })
      if (s !== session) return
      const text = data.text.trim()
      if (!text) { message.value = '没有听清，请重试。'; return }
      const draft = question.value.trim()
      const combined = draft && draft !== submittedQuestion.value ? draft + ' ' + text : text
      if (combined.length > 200) {
        message.value = '转写后超过 200 字，请精简原问题再录音。'
        return
      }
      asrMs.value = Math.round(performance.now() - start)
      question.value = combined
      message.value = '已转写，请核对后选择检索方式。'
    } catch (error) {
      if (session === s) message.value = error.response?.data?.message || '本地识别失败，请改用文字。'
    } finally {
      if (session === s) {
        session = null
        phase.value = 'idle'
      }
    }
  }

  async function record() {
    if (session) return
    speech.stop()
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
      message.value = '请用支持录音的浏览器通过 localhost 或 HTTPS 打开。'
      return
    }
    const s = { pcm: new Float32Array(320000), size: 0, abort: new AbortController() }
    session = s
    asrMs.value = null
    phase.value = 'permission'
    message.value = ''
    seconds.value = 0
    try {
      s.context = new AudioContext({ sampleRate: 16000 })
      await s.context.resume()
      if (s !== session) return
      await s.context.audioWorklet.addModule('/boom-mic.js')
      if (s !== session) return
      s.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      })
      if (s !== session) { release(s); return }
      s.node = new AudioWorkletNode(s.context, 'boom-mic', { numberOfOutputs: 0 })
      s.node.port.onmessage = ({ data }) => {
        if (session !== s || phase.value !== 'recording') return
        const chunk = data.subarray(0, s.pcm.length - s.size)
        s.pcm.set(chunk, s.size)
        s.size += chunk.length
        seconds.value = Math.floor(s.size / 16000)
        if (s.size >= s.pcm.length) finish()
      }
      s.context.createMediaStreamSource(s.stream).connect(s.node)
      phase.value = 'recording'
      s.timer = setTimeout(finish, 20000)
    } catch (error) {
      if (session !== s) return
      cancel()
      message.value = error.name === 'NotAllowedError' ? '麦克风权限未开启，可继续打字。' : '无法启动录音，请检查麦克风。'
    }
  }

  function replay(text) {
    message.value = ''
    speech.begin()
    speech.push(text, true)
  }

  onBeforeUnmount(() => { cancel(); speech.stop() })
  return { asrMs, phase, seconds, message, speaking, autoplay, speech, cancel, finish, record, replay }
}
