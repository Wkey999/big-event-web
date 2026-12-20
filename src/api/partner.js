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
