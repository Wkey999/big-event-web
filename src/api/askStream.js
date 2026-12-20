// POST preserves the existing bearer header and keeps provider credentials out of URLs.
export async function readEvents(stream, receive) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      let boundary
      while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
        const frame = buffer.slice(0, boundary.index)
        buffer = buffer.slice(boundary.index + boundary[0].length)
        const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n')
        if (!data) continue
        const event = JSON.parse(data)
        if (event.type === 'done') return event.value
        if (event.type === 'failure') throw new Error(event.value)
        receive(event)
      }
      if (done) throw new Error('连接提前结束，回答可能不完整。')
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function askStream(question, mode, aiConfig, signal, receive, contextId) {
  const token = localStorage.getItem('token')
  return streamArticle('/api/article/ask/stream', {question, mode, aiConfig, contextId}, token, signal, receive)
}

export async function streamArticle(path, payload, token, signal, receive) {
  const response = await fetch(path, {
    method: 'POST',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
    },
    body: JSON.stringify(payload),
    signal,
  })
  if (response.status === 401) throw new Error('登录已失效，请重新登录。')
  if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.message || '暂时无法建立问答连接。')
  }
  return readEvents(response.body, receive)
}
