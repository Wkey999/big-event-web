import index from '../data/coverIndex.json' with { type: 'json' }
import sources from './photoSources.js'

// Tags describe the actual photographs. Earlier tags have no special priority.
const subjects = {太阳:'nasa_sun',水星:'nasa_mercury',金星:'nasa_venus',火星:'nasa_mars',木星:'nasa_jupiter',地球:'planet',天王星:'earth',月球:'luna'}
const photos = {
  bread:'面包|麵包|烘焙|面团|麵團',
  kitchen:'厨房|廚房|烹饪|烹飪',
  food:'食物|美食|食品|飲食|饮食',
  bowl:'蔬菜|营养|沙拉|營養',
  run:'路跑|跑步|马拉松|馬拉松',
  stadium:'田徑|田径|运动|運動|短跑',
  soccer:'足球|英超|中超|女足|男足',
  basket:'籃球|篮球|nba',
  boxing:'拳击|拳擊|拳王',
  cinema:'电影|電影|影院|影评|影評',
  movie:'导演|導演|拍摄|影展',
  popcorn:'票房|电影|電影',
  book:'读书|阅读|書籍|書店|小说|小說',
  read:'书店|图书|書評|文学|文學',
  museum:'艺术|藝術|抽象',
  art:'绘画|繪畫|色彩|设计|設計',
  gallery:'展览|展覽|策展|场馆',
  train:'火车|铁路|鐵路|列车|列車',
  plane:'旅行|航班|搭机|機場',
  indoor:'装饰|室内|室內|家居|住宅',
  store:'服裝|服饰|时尚|時尚|潮流',
  vinyl:'唱片|专辑|專輯|黑胶|黑膠',
  walk:'城市|都会|都市|建筑|建築',

  nasa_sun:'太阳|日冕', nasa_mercury:'水星', nasa_venus:'金星', nasa_mars:'火星', nasa_jupiter:'木星',
  moon:'地球|空间站|航天',
  stars:'雪山|登山',
  space:'月球|月面|月亮',
  orbit:'地球|卫星|夜景',
  milky:'星空|银河|夜空',
  cosmos:'银河|星空|星座',
  planet:'地球|行星',
  luna:'月亮|月球|满月',
  earth:'天王星|行星',
  lens:'胶片|相机|摄影',
  shoot:'旅行摄影|相片|摄影',
  film:'影棚|灯光|布光|人像',
  portrait:'镜头|单反|相机',
  mountain:'风光|山峰|倒影',
  travel:'湖泊|风光|湖面',
  piano:'钢琴|键盘乐器|古典音乐',
  guitar:'吉他|乐器',
  violin:'小提琴|交响|管弦|乐团',
  stage:'音乐节|观众|听众',
  guitarist:'弹奏|吉他|和弦',
  vocals:'麦克风|录音|歌唱|人声',
  records:'音乐会|演唱会|现场音乐',
  deck:'街机|游戏厅',
  ps:'xbox|主机|游戏',
  control:'手柄|游戏',
  editor:'代码|fastapi|python',
  workspace:'后端|编程|spring',
  matrix:'加密|安全|认证',
  program:'接口|api|测试',
  programmer:'编程|spring|开发',
  developer:'开发者|协作|教程',
  laptop:'办公|前端|页面',
  office:'办公|团队',
  keyboard:'键盘|外设',
  build:'工作站|工程师|后端',
  science:'化学|实验室',
  lab:'生物|实验室',

  library:'rag|知识库|资料|书架|图书馆|library|检索增强',
  pages:'切块|引用|拒答|文献|阅读|书籍|读书|笔记|文档',
  notes:'论文|写作|手写|记录|笔记|实验|文献',
  charts:'评测|对照表|验收|监控|指标|统计|可视化|数据分析|benchmark',
  data:'计算|数学|算法|模型训练|公式|推理|机器学习',
  code:'fastapi|python|编程|源码|代码|api|后端',
  java:'spring|java|后端|开发|编码|编程',
  secure:'鉴权|权限|加密|安全|测试|登录|认证|接口',
  web:'vue|react|设计稿|网页|前端|css|javascript|ui',
  terminal:'mcp|终端|命令行|脚本|检索工具|调试|接口|linux',
  tools:'开发工具|开发|编程|代码|编译|工具链|fastapi|spring|api',
  server:'mysql|数据库|sql|索引|存储|服务器|postgresql|数据中心',
  rack:'docker|部署|容器|运维|网络|交换机|kubernetes|服务器',
  chip:'redis|缓存|芯片|内存|处理器|硬件|主板|gpu',
  network:'网络|计算机|芯片|硬件|redis|数据库|安全|系统架构',
  cloud:'云计算|分布式|云端|云服务|全球|卫星|地球|docker',
  bot:'agent|a2a|机器人|智能体|人工智能|ai|大模型',
  pc:'电竞|电脑|桌搭|显示器|桌面|游戏|前端',
  desk:'办公|工位|职场|创业|办公室|团队',
  mac:'电脑|笔记本电脑|macbook|苹果电脑|办公|软件|开发',
  camera:'摄影|拍摄|镜头|相机|拍照|camera',
  game:'游戏|主机|电竞|玩家|gaming',
  headphones:'耳机|降噪|音频|音乐|听歌|播客',
  live:'音乐|演出|演唱会|音乐节|舞台|乐队',
  camp:'露营|帐篷|户外|野营|营地',
  car:'汽车|跑车|保时捷|赛车|porsche',
  road:'森林|徒步|树林|林间|户外|自然',
  field:'野生动物|动物|鹿|生态|自然',
  sea:'山谷|峡谷|风景|户外|自然|旅行',
  sky:'天文|星云|星系|宇宙|深空|太空|星空|哈勃|nasa',
  street:'城市|建筑|街道|街拍|纽约|都市|旅行',
  night:'夜景|夜晚|夜色|夜拍|城市|霓虹',
  coffee:'咖啡|饮品|拿铁|咖啡馆|coffee',
}

const catalog = Object.entries(photos).map(([name, tags]) => ({
  name,
  url: '/editorial/' + name + '.jpg',
  key: imageKey('/editorial/' + name + '.jpg'),
  terms: tags.split('|').map(word => /^[a-z]/.test(word)
    ? new RegExp('(?:^|[^a-z0-9])' + word + '(?![a-z0-9])', 'i')
    : new RegExp(word)),
}))

// Retain resource identifiers, ignore resizing and temporary signatures.
export function imageKey(src) {
  if (!src) return ''
  try {
    const u = new URL(src, globalThis.location?.origin || 'https://local.invalid')
    if (!/^https?:$/.test(u.protocol)) return src
    if (u.hostname === 'images.unsplash.com' && u.pathname.startsWith('/photo-')) return u.pathname
    if (u.hostname === 'science.nasa.gov') return u.pathname
    const local = u.pathname.match(/^\/editorial\/(\w+)\.jpg$/)
    if (local && Object.hasOwn(sources,local[1])) return '/' + sources[local[1]]
    for (const k of [...u.searchParams.keys()]) {
      if (/^(w|h|width|height|fit|crop|q|quality|fm|format|auto|dpr|ixid|ixlib|expires|signature|token|x-amz-.+|x-oss-process)$/i.test(k)) u.searchParams.delete(k)
    }
    u.searchParams.sort()
    return u.host + u.pathname + u.search
  } catch { return src }
}

// Lower-weight alternatives for series whose titles share the same topic.
const clusters = [
  [/rag|文档|知识库|检索增强/i, ['library','pages','notes','tools']],
  [/fastapi|spring|编程|前端|后端|vue|react|python|javascript/i, ['code','terminal','java','tools','web','mac']],
  [/mysql|redis|docker|云服务|服务器|数据库/i, ['server','rack','network','chip','terminal']],
  [/游戏|电竞|主机|手柄/, ['ps','game','pc','headphones']],
  [/摄影|旅行|旅游|徒步/, ['camera','road','sea','street']],
  [/音乐|演唱会|耳机/, ['live','headphones']],
  [/a2a|智能体|大模型|人工智能|\b(ai|mcp|agent)\b/i, ['bot','chip','terminal','charts']],
]

// The offline index contains only scores and title revision keys, never article bodies.
export function semanticMatches(a) {
  let hash = 0
  for (const c of a.title || '') hash = (Math.imul(hash,31) + c.codePointAt(0)) >>> 0
  return index.ranking[a.id + '-' + hash] || []
}

const similar = new Map()
for (const [left,right,cosine,distance] of index.pairs) {
  for (const [a,b] of [[left,right],[right,left]]) {
    if (!sources[a] || !sources[b]) continue
    const key = '/' + sources[a]
    if (!similar.has(key)) similar.set(key,[])
    similar.get(key).push({key:'/' + sources[b],cosine,distance})
  }
}

export function conflicts(key, used) {
  return similar.get(key)?.some(p => used.has(p.key) &&
    (p.cosine >= 968 || (p.distance <= 6 && p.cosine >= 800))) || false
}

// Limit weak model guesses for ambiguous titles such as "curves" and "signals".
const programming = 'code java secure terminal tools editor program programmer workspace build developer web mac laptop keyboard desk pc matrix network server chip rack cloud'
const pools = {
  AI: 'bot charts data programmer desk office cloud chip terminal network',
  RAG: 'library pages notes charts data terminal tools code bot',
  Vue: 'web code editor laptop developer tools mac pc workspace',
  自然: 'field road mountain travel sea stars camp',
  科学: 'sky science lab milky cosmos planet moon orbit space luna earth nasa_sun nasa_mercury nasa_venus nasa_mars nasa_jupiter data',
  数码: 'headphones mac laptop keyboard pc chip desk camera network tools',
  阅读: 'library pages book read notes coffee',
  影视: 'cinema movie popcorn film stage',
  体育: 'run stadium soccer basket boxing',
  美食: 'bread food bowl kitchen',
  设计: 'art museum gallery indoor street walk desk camera',
  生活: 'indoor store street desk book read coffee walk gallery camp',
  人文: 'gallery notes office street walk museum art',
  旅行: 'travel plane train street road mountain stars sea',
  摄影: 'camera shoot lens film portrait night street travel mountain stars',
  音乐: 'vinyl piano guitar violin guitarist headphones vocals live stage records',
  游戏: 'game deck ps pc control',
  Spring: programming, FastAPI: programming,
}
const topics = new Map(Object.entries(pools).map(([key,list]) => [key.toLowerCase(),new Set(list.split(' '))]))

function rank(a, channel) {
  const pool = topics.get(channel?.trim().toLowerCase())
  const title = [a.title, a.sourceTranslatedTitle, a.sourceTitle].filter(Boolean).join(' ')
  const summary = (a.summary || a.hitSnippet || '').slice(0, 320)
  const subject = subjects[title.trim().split(/[：: ]/)[0]]
  const matches = semanticMatches(a)
  const floor = Math.max(350,(matches[0]?.[1] || 0)-55)
  const relevance = new Map(matches)
  const alternatives = new Set(clusters.filter(([re]) => re.test(title)).flatMap(([,names]) => names))
  return catalog.map(({name, url, key, terms}) => {
    let score = alternatives.has(name) ? 1 : 0
    for (const term of terms) {
      if (term.test(title)) score += 20
      else if (term.test(summary)) score += 4
      if (channel && term.test(channel)) score += 2
    }
    if (pool && !pool.has(name) && !subject) return {score:0}
    if (pool?.has(name)) score += 1
    if (subject && name !== subject) return {score:0}
    if (name.startsWith('nasa_') && !subject && !terms.some(term => term.test(title))) return {score:0}
    if (name === subject) score += 100
    const cosine = relevance.get(name)
    if (cosine >= floor) score += 5 + (cosine-floor)*0.4
    return {url, key, score}
  }).filter(p => p.score)
}

// Reserve all supplied covers before allocating any illustrations, including on append.
export function matchCovers(rows, names = {}, failed = new Set(), previous = new Map(), reserved = []) {
  const used = new Set([...failed, ...reserved].map(imageKey))
  const result = rows.map(a => {
    const key = imageKey(a.coverImg)
    const cover = key && !used.has(key) ? a.coverImg : ''
    if (cover) used.add(key)
    return {...a, cover}
  })
  const choices = []
  // Examine high-confidence matches first. Defer similar neighbours until the
  // second pass, but never relax the hard near-duplicate or exact URL exclusion.
  const positions = new Map()
  result.forEach((row,i) => { if (row.cover) positions.set(imageKey(row.cover),i) })
  for (const [position,row] of result.entries()) {
    if (row.cover) continue
    for (const p of rank(row, names[row.categoryId] || row.categoryName)) {
      choices.push({...p, row, position, keep:previous.get(row.id) === p.url})
    }
  }
  choices.sort((a,b) => Number(b.keep)-Number(a.keep) || b.score-a.score || a.row.id-b.row.id)
  for (const strict of [true,false]) {
    for (const {row,url,key,position,keep} of choices) {
      if (row.cover || used.has(key) || conflicts(key,used)) continue
      if (strict && !keep && similar.get(key)?.some(p =>
        p.cosine >= 870 && Math.abs(positions.get(p.key)-position) <= 5)) continue
      row.cover = url
      used.add(key)
      positions.set(key,position)
    }
  }
  return result
}
