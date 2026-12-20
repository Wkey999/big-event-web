import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import coverIndex from '../src/data/coverIndex.json' with { type: 'json' }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const publicDir = path.join(root, 'public')

function readText(relPath) {
  return readFileSync(path.join(root, relPath), 'utf8')
}

function stripQueryAndHash(rawPath) {
  return rawPath.split(/[?#]/, 1)[0]
}

function resolvePublicFile(href, baseDir = publicDir) {
  const clean = stripQueryAndHash(href)
  if (clean.startsWith('/')) {
    return path.join(publicDir, clean.slice(1))
  }
  return path.resolve(baseDir, clean)
}

function assertNonEmptyFile(filePath, label) {
  assert.ok(existsSync(filePath), `${label} 不存在: ${path.relative(root, filePath)}`)
  const stat = statSync(filePath)
  assert.ok(stat.isFile() && stat.size > 0, `${label} 为空或不是文件: ${path.relative(root, filePath)}`)
}

function extractAttributes(tag) {
  const attrs = {}
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  let match
  while ((match = re.exec(tag)) !== null) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? ''
  }
  return attrs
}

function extractIconLinks(html) {
  const links = []
  const re = /<link\b[^>]*>/gi
  let match
  while ((match = re.exec(html)) !== null) {
    const attrs = extractAttributes(match[0])
    const rel = (attrs.rel || '').toLowerCase().split(/\s+/)
    if (rel.includes('icon') || (rel.includes('shortcut') && rel.includes('icon')) || rel.includes('apple-touch-icon')) {
      links.push(attrs)
    }
  }
  return links
}

function extractSvgVectorInfo(source) {
  const svgMatch = source.match(/<svg\b[^>]*>[\s\S]*?<\/svg>/i)
  assert.ok(svgMatch, '未找到 <svg> 元素')
  const svg = svgMatch[0]
  const pathMatch = svg.match(/<path\b[^>]*>/i)
  assert.ok(pathMatch, '未找到 <path> 元素')
  const pathAttrs = extractAttributes(pathMatch[0])
  const d = (pathAttrs.d || '').replace(/\s+/g, ' ').trim()
  assert.ok(d.length > 0, '<path> 缺少 d 属性')

  // 支持 fill 写在 <path>、<g> 或 <svg> 上
  const fills = []
  for (const tag of svg.match(/<(?:svg|g|path)\b[^>]*>/gi) || []) {
    const fill = extractAttributes(tag).fill
    if (fill) fills.push(fill.trim().toLowerCase())
  }
  return { d, fills }
}

function findFilesByExt(dir, ext) {
  const results = []
  if (!existsSync(dir)) return results
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...findFilesByExt(full, ext))
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(ext)) {
      results.push(full)
    }
  }
  return results
}

function importsComponent(source, componentName) {
  const re = new RegExp(`import\\s+${componentName}\\s+from\\s+['"]([^'"]+)['"]`)
  return source.match(re)?.[1] || ''
}

function usesComponentInTemplate(source, componentName) {
  const templateMatch = source.match(/<template>([\s\S]*)<\/template>/i)
  if (!templateMatch) return false
  const kebab = componentName.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
  const re = new RegExp(`<\\s*(?:${componentName}|${kebab})(?:\\s|/?>)`)
  return re.test(templateMatch[1])
}

function extractJsObjectBlock(source, exportName) {
  const startRe = new RegExp(`export\\s+const\\s+${exportName}\\s*=\\s*\\{`)
  const match = startRe.exec(source)
  assert.ok(match, `未找到 export const ${exportName} = { ... }`)
  const braceStart = source.indexOf('{', match.index)
  let depth = 0
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') {
      depth--
      if (depth === 0) return source.slice(braceStart + 1, i)
    }
  }
  assert.fail(`${exportName} 对象字面量未正确闭合`)
}

test('首页、登录/注册与管理布局共用 BrandMark 组件', () => {
  const layoutChecks = [
    { file: 'src/views/layout/CommunityLayout.vue', role: '首页/社区布局', expectFrom: /BrandMark\.vue$/ },
    { file: 'src/components/AuthShell.vue', role: '认证外壳', expectFrom: /BrandMark\.vue$/ },
    { file: 'src/views/layout/AdminLayout.vue', role: '管理后台布局', expectFrom: /BrandMark\.vue$/ },
    { file: 'src/views/layout/LayoutView.vue', role: '通用布局', expectFrom: /BrandMark\.vue$/ },
    { file: 'src/views/NotFoundView.vue', role: '404 页面', expectFrom: /BrandMark\.vue$/ },
  ]

  for (const item of layoutChecks) {
    const src = readText(item.file)
    const from = importsComponent(src, 'BrandMark')
    assert.match(from, item.expectFrom, `${item.role} (${item.file}) 应导入 BrandMark.vue`)
    assert.ok(usesComponentInTemplate(src, 'BrandMark'), `${item.role} (${item.file}) 模板中应渲染 <BrandMark />`)
  }

  for (const authView of ['src/views/LoginView.vue', 'src/views/RegisterView.vue']) {
    const src = readText(authView)
    assert.match(importsComponent(src, 'AuthShell'), /AuthShell\.vue$/, `${authView} 应导入 AuthShell.vue`)
    assert.ok(usesComponentInTemplate(src, 'AuthShell'), `${authView} 应复用 <AuthShell>`)
  }
})

test('网页 favicon 与 BrandMark 的蓝色 B 矢量路径一致', () => {
  const indexHtml = readText('index.html')
  const iconLinks = extractIconLinks(indexHtml)
  assert.ok(iconLinks.length > 0, 'index.html 缺少 favicon <link> 声明')

  const svgIconLink = iconLinks.find((link) => (link.href || '').includes('.svg'))
  assert.ok(svgIconLink, 'index.html 缺少 SVG favicon 声明')

  const faviconPath = resolvePublicFile(svgIconLink.href)
  assertNonEmptyFile(faviconPath, 'index.html 引用的 favicon')

  const brandVector = extractSvgVectorInfo(readText('src/components/BrandMark.vue'))
  const faviconVector = extractSvgVectorInfo(readFileSync(faviconPath, 'utf8'))

  assert.equal(
    faviconVector.d,
    brandVector.d,
    'public/favicon.svg 的 <path d> 与 BrandMark.vue 蓝色 B 矢量路径不一致',
  )
  assert.ok(
    brandVector.fills.includes('#4385ff'),
    `BrandMark.vue 应使用蓝色填充 #4385ff，实际: ${brandVector.fills.join(', ')}`,
  )
  assert.ok(
    faviconVector.fills.includes('#4385ff'),
    `favicon.svg 应使用蓝色填充 #4385ff，实际: ${faviconVector.fills.join(', ')}`,
  )
})

test('public 下内嵌独立 HTML 的图标路径均有效', () => {
  const htmlFiles = findFilesByExt(publicDir, '.html')
  assert.ok(htmlFiles.length > 0, 'public/ 下未发现独立 HTML 文件')

  const gamesView = readText('src/views/GamesView.vue')
  const gameUrlMatch = gamesView.match(/const\s+GAME_URL\s*=\s*['"]([^'"]+)['"]/)
  assert.ok(gameUrlMatch, 'GamesView.vue 中未找到 GAME_URL')
  const embeddedGameFile = resolvePublicFile(gameUrlMatch[1])
  assertNonEmptyFile(embeddedGameFile, 'GamesView.vue 内嵌游戏页面')

  for (const file of htmlFiles) {
    const html = readFileSync(file, 'utf8')
    const rel = path.relative(root, file)
    const iconLinks = extractIconLinks(html)
    assert.ok(iconLinks.length > 0, `${rel} 缺少图标 <link rel="icon"> 声明`)

    for (const link of iconLinks) {
      assert.ok(link.href && link.href.trim().length > 0, `${rel} 的图标链接 href 为空`)
      assert.ok(!/^https?:\/\//i.test(link.href), `${rel} 的图标不应依赖外链: ${link.href}`)
      assert.ok(!/^data:/i.test(link.href), `${rel} 的图标不应使用内联 data URL`)
      const target = resolvePublicFile(link.href, path.dirname(file))
      assertNonEmptyFile(target, `${rel} 引用的图标 (${link.href})`)
    }
  }
})

test('coverIndex.json、频道映射与静态样式引用的本地图片均存在', () => {
  const indexKeys = new Set()

  for (const pair of coverIndex.pairs || []) {
    if (pair[0]) indexKeys.add(pair[0])
    if (pair[1]) indexKeys.add(pair[1])
  }
  for (const list of Object.values(coverIndex.ranking || {})) {
    for (const entry of list || []) {
      if (entry[0]) indexKeys.add(entry[0])
    }
  }

  assert.ok(indexKeys.size > 0, 'coverIndex.json 未包含任何封面索引键')
  for (const key of indexKeys) {
    assertNonEmptyFile(path.join(publicDir, 'editorial', `${key}.jpg`), `coverIndex 图片 "${key}"`)
  }

  const useGlass = readText('src/composables/useGlass.js')
  const backdropMatch = useGlass.match(/export\s+const\s+backdrop\s*=\s*ref\(\s*['"]([^'"]+)['"]\s*\)/)
  assert.ok(backdropMatch, 'useGlass.js 中未找到 backdrop 默认图片')
  assertNonEmptyFile(resolvePublicFile(backdropMatch[1]), 'useGlass.js 默认 backdrop')

  const channelBlock = extractJsObjectBlock(useGlass, 'channelImages')
  const channelEntries = [...channelBlock.matchAll(/(['"]?[^:\s,'"]+['"]?)\s*:\s*['"]([^'"]+)['"]/g)]
  assert.ok(channelEntries.length > 0, 'channelImages 映射为空')
  for (const [, channelName, imageName] of channelEntries) {
    assertNonEmptyFile(
      path.join(publicDir, 'editorial', `${imageName}.jpg`),
      `频道 ${channelName} 图片 "${imageName}"`,
    )
  }

  for (const staticFile of ['src/styles/continuity.css', 'src/views/HomeView.vue']) {
    const content = readText(staticFile)
    const refs = new Set([...content.matchAll(/\/editorial\/[a-z0-9_.-]+/gi)].map((m) => m[0]))
    for (const refPath of refs) {
      assertNonEmptyFile(resolvePublicFile(refPath), `${staticFile} 引用的图片 ${refPath}`)
    }
  }
})
