import { readEvents, streamArticle } from './askStream.js'

export const preferencePath = '/article/reduced-categories'
export const pluginPath = '/article/partner'

// Always use the initiating session, including the re-read after a write.
export async function scoped(token, path, method, signal, body) {
  if (!token || token !== localStorage.getItem('token')) throw Error('账号已切换')
  const response = await fetch('/api' + path, {
    method, signal, redirect:'error', cache:'no-store', headers:{Authorization:'Bearer '+token, ...(body === undefined ? {} : {'Content-Type':'application/json'})},
    body:body === undefined ? undefined : JSON.stringify(body)
  })
  const result = await response.json()
  if (!response.ok || result.code !== 0) throw Error(result.message || '请求失败')
  return {data:result.data, receipt:response.headers.get('X-Preference-Receipt')}
}

// A lost response can hide a committed write. Never replay a mutation automatically.
export async function changePreference(token, path, undo, signal, checking) {
  const deadline = () => AbortSignal.any([signal, AbortSignal.timeout(8000)])
  let result
  try {
    result = await scoped(token, path, undo ? 'DELETE' : 'PUT', deadline())
  } catch {
    if (signal.aborted) throw signal.reason
  }
  checking()
  // Notify open tabs even if the follow-up GET fails or the panel closes.
  if (token === localStorage.getItem('token')) localStorage.setItem('boom:pref-sync', String(Date.now()))
  const { data } = await scoped(token, preferencePath, 'GET', deadline())
  return { data, result }
}

export function createPartnerStreamState() {
  return {
    text: '',
    mode: '',
    fallbackReason: '',
    model: '',
    references: [],
    excerpt: '',
    proposal: null,
    notice: '',
  }
}

export function applyPartnerEvent(state, event, articleId, callbacks = {}) {
  if (!event || typeof event !== 'object') return state
  if (event.type === 'meta' && event.value && typeof event.value === 'object') {
    state.mode = event.value.mode || ''
    state.fallbackReason = event.value.fallbackReason || ''
    state.model = event.value.model || ''
    callbacks.onMeta?.({ mode: state.mode, fallbackReason: state.fallbackReason, model: state.model })
  } else if (event.type === 'delta' && typeof event.value === 'string') {
    state.text += event.value
    callbacks.onDelta?.(event.value, state.text)
  } else if (event.type === 'references' && Array.isArray(event.value)) {
    const matched = event.value.filter(x => x && x.excerpt && (articleId == null || Number(x.id) === Number(articleId)))
    state.references = matched
    state.excerpt = matched[0]?.excerpt || ''
    callbacks.onReferences?.(matched, state.excerpt)
  } else if (event.type === 'proposal') {
    state.proposal = event.value || null
    callbacks.onProposal?.(state.proposal)
  } else if (event.type === 'notice' && typeof event.value === 'string') {
    state.notice = event.value
    callbacks.onNotice?.(state.notice)
  }
  return state
}

export function finalizePartnerDone(state, doneValue, callbacks = {}) {
  if (doneValue && typeof doneValue === 'object' && doneValue.mode) {
    const changed = state.mode !== doneValue.mode || state.fallbackReason !== (doneValue.fallbackReason || '')
    state.mode = doneValue.mode
    state.fallbackReason = doneValue.fallbackReason || ''
    state.model = doneValue.model || state.model
    if (changed) {
      callbacks.onMeta?.({ mode: state.mode, fallbackReason: state.fallbackReason, model: state.model })
    }
  }
  return state
}

export async function consumePartnerStream(stream, articleId, callbacks = {}) {
  const state = createPartnerStreamState()
  const doneValue = await readEvents(stream, event => {
    applyPartnerEvent(state, event, articleId, callbacks)
  })
  return finalizePartnerDone(state, doneValue, callbacks)
}

export async function askPartnerStream(articleId, payload, token, signal, callbacks = {}) {
  const state = createPartnerStreamState()
  const doneValue = await streamArticle(
    '/api' + pluginPath + '/' + articleId + '/ask',
    payload,
    token,
    signal,
    event => applyPartnerEvent(state, event, articleId, callbacks),
  )
  return finalizePartnerDone(state, doneValue, callbacks)
}
