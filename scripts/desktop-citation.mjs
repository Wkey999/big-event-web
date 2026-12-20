// Integration smoke for the dedicated desktop instance, not the dev database.
// Pass an isolated jsdom installation directory as the first argument.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {readEvents} from '../src/api/askStream.js'
import {markCitation} from '../src/utils/citation.js'

const {JSDOM} = createRequire(resolve(process.argv[2], 'package.json'))('jsdom')
const base = 'http://127.0.0.1:15179/api/'
const {window} = new JSDOM('<main></main>', {url: base})
for (const name of ['window', 'document', 'DOMParser', 'NodeFilter']) globalThis[name] = window[name]
const {sanitizeRichText} = await import('../src/utils/sanitizeRichText.js')
const headers = {'Content-Type':'application/json'}
const login = await fetch(base+'user/login', {method:'POST', headers,
  body:JSON.stringify({username:'boomstudent',password:'BoomLocal2026'})})
const auth = await login.json()
assert.equal(auth.code, 0)
headers.Authorization = 'Bearer '+auth.data.token
for (const question of ['生成推荐简报','引用']) {
  const response = await fetch(base+'article/ask/stream', {method:'POST',headers,
    body:JSON.stringify({question,mode:'local'})})
  assert.match(response.headers.get('content-type'),/text\/event-stream/)
  let refs
  await readEvents(response.body, event => { if (event.type==='references') refs = event.value })
  assert.ok(refs.length)
  for (const ref of refs) {
    const article = (await (await fetch(base+'article/detail/'+ref.id, {headers})).json()).data
    const root = document.querySelector('main')
    root.innerHTML = sanitizeRichText(article.content)
    const original = root.textContent
    const first = markCitation(root,ref.excerpt)
    console.log(question,ref.id,ref.excerpt?.length,root.querySelectorAll('mark').length)
    assert.equal(first?.tagName, 'MARK')
    assert.equal(root.textContent, original)
    assert.equal(markCitation(root, '确实不存在的变更片段'), undefined)
  }
}
