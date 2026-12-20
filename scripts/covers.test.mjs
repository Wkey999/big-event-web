import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import index from '../src/data/coverIndex.json' with { type:'json' }
import { matchCovers, imageKey, conflicts } from '../src/utils/covers.js'
import sources from '../src/utils/photoSources.js'

test('all photos are local JPEGs with distinct sources', () => {
  assert.equal(new Set(Object.values(sources)).size, Object.keys(sources).length)
  for (const name of Object.keys(sources)) {
    const data = readFileSync(new URL('../public/editorial/' + name + '.jpg',import.meta.url))
    assert.equal(data.readUInt16BE(0), 0xffd8)
    assert.equal(data.readUInt16BE(data.length - 2), 0xffd9)
  }
})

test('resized URLs and local mirrors share a key without conflating article IDs', () => {
  assert.equal(imageKey('/x?id=4&w=40'),imageKey('/x?width=200&id=4'))
  assert.notEqual(imageKey('/x?id=5'),imageKey('/x?id=4'))
  assert.equal(imageKey('https://images.unsplash.com/'+sources.sky+'?q=90'),imageKey('/editorial/sky.jpg'))
})

test('reserve originals before assigning, replace duplicates without mutating input', () => {
  const rows = [{id:1,title:'RAG'}, {id:2,coverImg:'/editorial/library.jpg'}, {id:3,title:'游戏',coverImg:'/editorial/library.jpg?w=20'}]
  const covers = matchCovers(rows).map(a => a.cover)
  assert.equal(covers[1], rows[1].coverImg)
  assert.equal(new Set(covers).size, 3)
  assert.ok(covers.every(Boolean))
  assert.equal(rows[0].coverImg, undefined)
})

test('broken originals fall back and irrelevant topics stay text only', () => {
  const rows = [{id:1,title:'游戏',coverImg:'/broken'}, {id:2,title:'水彩颜料'}]
  const [first,second] = matchCovers(rows,{},new Set(['/broken']))
  assert.match(first.cover, /^\/editorial\/(?:game|ps|pc|deck|control|headphones)\.jpg$/)
  assert.equal(second.cover,'')
})

test('series uses related shots once and respects earlier pages', () => {
  const rows = Array.from({length:8},(_,id)=>({id,title:'RAG 系列'}))
  const allocated = matchCovers(rows,{},new Set(),new Map(),['/editorial/library.jpg'])
  const used = allocated.map(a => a.cover).filter(Boolean)
  assert.equal(new Set(used).size,3)
  assert.ok(!used.includes('/editorial/library.jpg'))
  assert.equal(used.length,3)
})

test('specific titles win, and paging does not replace prior choices', () => {
  const rows = [{id:2,title:'知识库'}, {id:3,title:'RAG 知识库'}]
  assert.equal(matchCovers(rows)[1].cover, '/editorial/library.jpg')
  const previous = new Map([[2,'/editorial/library.jpg']])
  assert.equal(matchCovers(rows,{},new Set(),previous)[0].cover,previous.get(2))
  assert.equal(matchCovers([{id:4,summary:'星云'}])[0].cover,'/editorial/sky.jpg')
  assert.match(matchCovers([{id:5,categoryId:3}],{3:'摄影'})[0].cover,/\/(lens|shoot|camera)\.jpg$/)
})

test('CLIP ranking affects a title with no keyword and ignores stale revisions', () => {
  const article = {id:909090,title:'未命名'}
  let hash = 0
  for (const char of article.title) hash = (hash * 31 + char.codePointAt(0)) >>> 0
  const key = article.id + '-' + hash
  const original = index.ranking[key]
  try {
    index.ranking[key] = [['piano', 465], ['camera', 280]]
    assert.equal(matchCovers([article])[0].cover, '/editorial/piano.jpg')
    assert.equal(matchCovers([{...article,title:'未命名二'}])[0].cover, '')
    assert.equal(matchCovers([{...article,categoryName:'摄影'}])[0].cover.includes('piano'),false)
  } finally {
    if (original) index.ranking[key] = original
    else delete index.ranking[key]
  }
})

test('known near duplicates from different files are excluded in both directions', () => {
  const [left,right] = index.pairs.find(([, , score]) => score >= 968)
  const key = name => imageKey('/editorial/'+name+'.jpg')
  assert.ok(conflicts(key(left),new Set([key(right)])))
  assert.ok(conflicts(key(right),new Set([key(left)])))
  const results = matchCovers([{id:100, title:'代码 编程 spring java fastapi 接口'}],{},new Set(),new Map(),['/editorial/'+left+'.jpg'])
  assert.notEqual(imageKey(results[0].cover),key(right))
})

test('a named planet cannot be substituted with a different planet', () => {
  const item = {id:99,title:'水星：距离太阳最近的行星'}
  assert.equal(matchCovers([item])[0].cover,'/editorial/nasa_mercury.jpg')
  assert.equal(matchCovers([item],{},new Set(['/editorial/nasa_mercury.jpg']))[0].cover,'')
})

test('dedicated channel pools cover 自然、科学、数码、Vue、RAG and all 98 editorial photos are indexed', () => {
  const expected = {
    自然: /^\/editorial\/(?:field|road|mountain|travel|sea|stars|camp)\.jpg$/,
    科学: /^\/editorial\/(?:sky|science|lab|milky|cosmos|planet|moon|orbit|space|luna|earth|data|nasa_\w+)\.jpg$/,
    数码: /^\/editorial\/(?:headphones|mac|laptop|keyboard|pc|chip|desk|camera|network|tools)\.jpg$/,
    Vue: /^\/editorial\/(?:web|code|editor|laptop|developer|tools|mac|pc|workspace)\.jpg$/,
    RAG: /^\/editorial\/(?:library|pages|notes|charts|data|terminal|tools|code|bot)\.jpg$/,
  }
  let id = 8001
  for (const [channel, pattern] of Object.entries(expected)) {
    const out = matchCovers([{ id: id++, title: channel + '专题', categoryName: channel }])
    assert.match(out[0].cover, pattern, `频道 ${channel} 应命中独立配图池`)
  }
  const indexedInPairs = new Set()
  for (const [left, right] of index.pairs) {
    indexedInPairs.add(left)
    indexedInPairs.add(right)
  }
  assert.equal(Object.keys(sources).length, 98)
  for (const name of Object.keys(sources)) {
    assert.ok(indexedInPairs.has(name), `封面 ${name} 应被纳入 coverIndex.json 向量索引`)
  }
})
