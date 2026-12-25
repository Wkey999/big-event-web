<script setup>
import BrandMark from '@/components/BrandMark.vue'
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useUserStore } from '@/stores/user'
import { useFeaturesStore } from '@/stores/features'
import { listCategories } from '@/api/category'
import { night, channelsKey, channelImages, toHome } from '@/composables/useGlass'
import {
  Compass,
  Flame,
  Users,
  Bookmark,
  History,
  Search,
  Moon,
  Sun,
  Menu,
  Trophy,
  Newspaper,
  PenLine,
  Sparkles,
  ChevronRight,
  ChevronDown,
  Gamepad2,
  Files,
  PanelLeftClose,
  PanelLeftOpen,
  UserRound,
  ShieldCheck,
  X,
} from '@lucide/vue'
import UserAvatar from '@/components/UserAvatar.vue'

const route = useRoute()
const router = useRouter()
const user = useUserStore()
const features = useFeaturesStore()

const stale = ref(false)
function checkSession(e) {
  if ((!e.key || e.key === 'token') && localStorage.getItem('token') !== user.token) stale.value = true
}
window.addEventListener('storage', checkSession)
onBeforeUnmount(() => window.removeEventListener('storage', checkSession))
function reload() {
  window.location.reload()
}

const keyword = ref('')
onMounted(() => {
  features.loadAssistant()
})
const name = computed(() => user.userInfo?.nickname || user.userInfo?.username || '我的账号')

watch(
  () => route.query.keyword,
  (value) => {
    keyword.value = String(value || '')
  },
  { immediate: true },
)

function search() {
  if (keyword.value.trim()) {
    router.push({ name: 'search', query: { keyword: keyword.value.trim() } })
  }
}

const desktopDemo = import.meta.env.VITE_BOOM_SANDBOX === 'true'
async function command(value) {
  if (value === 'logout' || value === 'switch-admin') {
    try {
      await user.logoutRemotely()
      router.replace(value === 'switch-admin' ? '/login?redirect=/admin/feeds' : '/login')
    } catch {
      // The request interceptor displays the error; keep the token if revocation failed.
    }
    return
  }
  router.push(value)
}

const mobile = ref(false)
const collapsed = ref(localStorage.getItem('boom:sidebar') === 'collapsed')
watch(collapsed, (val) => {
  localStorage.setItem('boom:sidebar', val ? 'collapsed' : 'expanded')
})

const input = ref()
const channels = ref([])
const categoryError = ref(false)
async function categories() {
  categoryError.value = false
  try {
    channels.value = (await listCategories()).data
  } catch {
    categoryError.value = true
  }
}
provide(channelsKey, { channels, categoryError, categories })
onMounted(categories)

const rail = computed(() =>
  [...channels.value].sort(
    (a, b) => Number(!!channelImages[b.categoryName]) - Number(!!channelImages[a.categoryName]),
  ),
)

const primaryNav = [
  ['发现', Compass, 'recommend'],
  ['热门', Flame, 'popular'],
  ['关注', Users, 'following'],
  ['收藏', Bookmark, 'saved'],
  ['历史', History, 'history'],
]

function isModeActive(mode) {
  if (route.name !== 'home' || route.query.category) return false
  const current = route.query.mode || 'recommend'
  return current === mode || (mode === 'recommend' && current === 'latest')
}

function keys(e) {
  if (e.key === 'Escape') mobile.value = false
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key === 'k' &&
    !document.querySelector('dialog[open],.el-overlay:not([style*="display: none"])')
  ) {
    e.preventDefault()
    input.value?.focus()
  }
}
onMounted(() => window.addEventListener('keydown', keys))
onBeforeUnmount(() => window.removeEventListener('keydown', keys))
watch(
  () => route.fullPath,
  () => {
    mobile.value = false
  },
)

function go(target) {
  mobile.value = false
  router.push(target)
}
</script>

<template>
  <button v-if="stale" class="button button-primary stale-banner" @click="reload">
    账号已切换，刷新页面
  </button>
  <div v-else class="shell boom-frame" :class="{ light: !night, collapsed }">
    <div v-if="mobile" class="scrim" @click="mobile = false"></div>

    <aside class="boom-sidebar" :class="{ visible: mobile }" aria-label="主侧边导航">
      <div class="sidebar-top">
        <BrandMark class="sidebar-brand" />
        <button
          type="button"
          class="sidebar-collapse-btn"
          :aria-label="collapsed ? '展开侧边栏' : '收起侧边栏'"
          :title="collapsed ? '展开侧边栏' : '收起侧边栏'"
          @click="collapsed = !collapsed"
        >
          <PanelLeftOpen v-if="collapsed" :size="17" />
          <PanelLeftClose v-else :size="17" />
        </button>
        <button
          type="button"
          class="sidebar-mobile-close"
          aria-label="关闭侧边栏"
          @click="mobile = false"
        >
          <X :size="18" />
        </button>
      </div>

      <div class="sidebar-scroll">
        <div class="nav-group">
          <div class="group-label">社区浏览</div>
          <nav aria-label="信息流导航">
            <button
              v-for="[label, icon, mode] in primaryNav"
              :key="mode"
              type="button"
              class="nav-item"
              :class="{ active: isModeActive(mode) }"
              :title="label"
              @click="go(toHome(mode))"
            >
              <component :is="icon" class="nav-icon" />
              <span class="nav-text">{{ label }}</span>
            </button>
          </nav>
        </div>

        <div class="nav-group">
          <div class="group-label">智能与生态</div>
          <nav aria-label="站内工具">
            <button
              type="button"
              class="nav-item"
              :class="{ active: route.name === 'ask' }"
              title="全站 AI 检索"
              @click="go('/ask')"
            >
              <Sparkles class="nav-icon" />
              <span class="nav-text">全站 AI 检索</span>
            </button>
            <button
              type="button"
              class="nav-item"
              :class="{ active: route.name === 'leaderboard' }"
              title="AI 评测榜"
              @click="go('/leaderboard')"
            >
              <Trophy class="nav-icon" />
              <span class="nav-text">AI 评测榜</span>
            </button>
            <button
              type="button"
              class="nav-item"
              :class="{ active: route.name === 'digest' }"
              title="社区周报"
              @click="go('/digest')"
            >
              <Newspaper class="nav-icon" />
              <span class="nav-text">社区周报</span>
            </button>
            <button
              v-if="features.assistantEnabled"
              type="button"
              class="nav-item"
              :class="{ active: route.name === 'documents' }"
              title="文档助手"
              @click="go('/documents')"
            >
              <Files class="nav-icon" />
              <span class="nav-text">文档助手</span>
            </button>
            <button
              type="button"
              class="nav-item"
              :class="{ active: route.name === 'games' }"
              title="休闲局"
              @click="go('/games')"
            >
              <Gamepad2 class="nav-icon" />
              <span class="nav-text">休闲局</span>
            </button>
          </nav>
        </div>

        <div class="nav-group channels-group">
          <div class="group-label group-label-row">
            <span>兴趣频道</span>
            <button
              v-if="route.name === 'home' && route.query.category"
              type="button"
              class="reset-channel"
              @click="go(toHome(route.query.mode || 'recommend'))"
            >
              全部
            </button>
          </div>
          <nav class="channels" aria-label="兴趣频道">
            <button v-if="categoryError" type="button" class="nav-item retry-btn" @click="categories">
              加载失败，点击重试
            </button>
            <button
              v-for="c in rail"
              :key="c.id"
              type="button"
              class="nav-item channel-item"
              :class="{ active: route.name === 'home' && Number(route.query.category) === c.id }"
              :title="c.categoryName"
              @click="go(toHome('recommend', c.id))"
            >
              <img
                v-if="channelImages[c.categoryName]"
                class="channel-thumb"
                :src="'/editorial/' + channelImages[c.categoryName] + '.jpg'"
                alt=""
              />
              <span v-else class="channel-hash">#</span>
              <span class="nav-text channel-name">{{ c.categoryName }}</span>
            </button>
          </nav>
        </div>
      </div>

      <div class="sidebar-footer">
        <button
          type="button"
          class="nav-item footer-item"
          :class="{ active: route.name === 'creator' }"
          title="我的创作"
          @click="go('/creator')"
        >
          <PenLine class="nav-icon" />
          <span class="nav-text">我的创作</span>
        </button>
        <button
          type="button"
          class="nav-item footer-item"
          :class="{ active: route.name === 'profile' }"
          title="个人中心"
          @click="go('/profile')"
        >
          <UserRound class="nav-icon" />
          <span class="nav-text">个人中心</span>
        </button>
        <button
          v-if="user.userInfo?.role === 1"
          type="button"
          class="nav-item footer-item"
          title="管理后台"
          @click="go('/admin/articles')"
        >
          <ShieldCheck class="nav-icon" />
          <span class="nav-text">管理后台</span>
        </button>
      </div>
    </aside>

    <div class="shell-main">
      <header class="topbar">
        <div class="topbar-inner">
          <button type="button" class="icon-btn hamburger" aria-label="打开菜单" @click="mobile = true">
            <Menu :size="19" />
          </button>

          <form class="search-box" role="search" @submit.prevent="search">
            <Search class="search-icon" :size="16" />
            <input
              ref="input"
              v-model="keyword"
              aria-label="搜索社区内容"
              maxlength="100"
              placeholder="搜索文章、频道、关键词…"
            />
            <button v-if="keyword" type="submit" class="search-go" aria-label="搜索">
              <ChevronRight :size="16" />
            </button>
            <kbd v-else class="search-kbd">Ctrl K</kbd>
          </form>

          <div class="topbar-actions">
            <button
              type="button"
              class="icon-btn theme-btn"
              :aria-label="night ? '切换日间模式' : '切换夜间模式'"
              :title="night ? '切换日间模式' : '切换夜间模式'"
              @click="night = !night"
            >
              <Sun v-if="night" :size="18" />
              <Moon v-else :size="18" />
            </button>

            <button
              type="button"
              class="compose-btn"
              aria-label="发布创作"
              @click="go('/creator?compose=1')"
            >
              <PenLine :size="15" />
              <span>写文章</span>
            </button>

            <el-dropdown trigger="click" @command="command">
              <button type="button" class="account-pill" aria-label="打开账号菜单">
                <UserAvatar :size="28" :src="user.userInfo?.avatar || undefined">
                  {{ name.slice(0, 1) }}
                </UserAvatar>
                <span class="account-name">{{ name }}</span>
                <ChevronDown class="account-chevron" :size="14" />
              </button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="/creator">我的创作</el-dropdown-item>
                  <el-dropdown-item command="/profile">个人主页与设置</el-dropdown-item>
                  <el-dropdown-item v-if="user.userInfo?.role === 1" command="/admin/articles" divided>
                    管理后台
                  </el-dropdown-item>
                  <el-dropdown-item v-else-if="desktopDemo" command="switch-admin" divided>
                    退出并登录后台
                  </el-dropdown-item>
                  <el-dropdown-item command="logout" divided>退出登录</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </div>
      </header>

      <main class="content-stage">
        <div :class="route.name === 'home' ? 'home-view' : 'route-view'">
          <RouterView />
        </div>
      </main>
    </div>
  </div>
</template>

<style scoped>
.stale-banner {
  position: fixed;
  top: 20px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 100;
}

.shell {
  --rail-w: 236px;
  min-height: 100vh;
  background: var(--bg);
  color: var(--ink);
}

.shell.collapsed {
  --rail-w: 72px;
}

/* Sidebar */
.boom-sidebar {
  position: fixed;
  top: 0;
  left: 0;
  bottom: 0;
  width: var(--rail-w);
  background: var(--sidebar-bg);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  z-index: 20;
  transition: width 0.2s ease;
}

.sidebar-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 62px;
  padding: 0 14px 0 18px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.shell.collapsed .sidebar-top {
  padding: 0 10px;
  justify-content: center;
}

.sidebar-brand {
  color: var(--ink);
  font-size: 21px;
  gap: 6px;
}

.sidebar-brand :deep(svg) {
  width: 28px;
  height: 26px;
}

.shell.collapsed .sidebar-brand :deep(strong) {
  display: none;
}

.sidebar-collapse-btn,
.sidebar-mobile-close {
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.sidebar-collapse-btn:hover,
.sidebar-mobile-close:hover {
  background: var(--surface-subtle);
  color: var(--ink);
}

.shell.collapsed .sidebar-collapse-btn {
  position: absolute;
  right: -14px;
  top: 16px;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--surface);
  border: 1px solid var(--line-strong);
  box-shadow: var(--shadow-xs);
}

.sidebar-mobile-close {
  display: none;
}

.sidebar-scroll {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 14px 12px 12px;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.nav-group + .nav-group {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}

.group-label {
  padding: 0 10px 8px;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--muted);
  user-select: none;
}

.group-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.reset-channel {
  border: 0;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  cursor: pointer;
}

.shell.collapsed .group-label {
  display: none;
}

.nav-group nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nav-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 11px;
  height: 38px;
  padding: 0 11px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--sub);
  font-size: 14px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
}

.shell.collapsed .nav-item {
  justify-content: center;
  padding: 0;
}

.nav-item:hover {
  background: var(--surface-subtle);
  color: var(--ink);
}

.nav-item.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 650;
}

.nav-icon {
  width: 17px;
  height: 17px;
  flex-shrink: 0;
  stroke-width: 1.9;
}

.nav-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.shell.collapsed .nav-text {
  display: none;
}

.channel-item {
  height: 36px;
  font-size: 13.5px;
}

.channel-thumb {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  object-fit: cover;
  flex-shrink: 0;
  border: 1px solid var(--border);
}

.channel-hash {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--surface-subtle);
  color: var(--accent);
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 700;
  flex-shrink: 0;
}

.channel-item.active .channel-hash {
  background: var(--accent);
  color: #ffffff;
}

.retry-btn {
  color: var(--accent);
  font-size: 13px;
}

.sidebar-footer {
  padding: 10px 12px 14px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex-shrink: 0;
}

.footer-item {
  height: 35px;
  font-size: 13.5px;
  color: var(--muted);
}

/* Main Content Area */
.shell-main {
  margin-left: var(--rail-w);
  min-width: 0;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  transition: margin-left 0.2s ease;
}

.topbar {
  position: sticky;
  top: 0;
  z-index: 15;
  height: 62px;
  background: var(--topbar-bg);
  backdrop-filter: blur(16px) saturate(160%);
  -webkit-backdrop-filter: blur(16px) saturate(160%);
  border-bottom: 1px solid var(--border);
}

.topbar-inner {
  max-width: 1340px;
  height: 100%;
  margin: 0 auto;
  padding: 0 clamp(20px, 2.8vw, 36px);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.hamburger {
  display: none;
}

.search-box {
  flex: 1;
  max-width: 460px;
  height: 38px;
  padding: 0 12px 0 13px;
  border-radius: 11px;
  background: var(--surface);
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  gap: 9px;
  color: var(--muted);
  transition: border-color 0.16s ease, box-shadow 0.16s ease;
}

.search-box:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.search-icon {
  flex-shrink: 0;
  color: var(--muted);
}

.search-box input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-size: 13.5px;
  outline: none;
}

.search-box input::placeholder {
  color: var(--muted);
}

.search-go {
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 6px;
  background: var(--accent-soft);
  color: var(--accent);
  display: grid;
  place-items: center;
  cursor: pointer;
}

.search-kbd {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--muted);
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 2px 6px;
  line-height: 1.3;
  flex-shrink: 0;
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.icon-btn {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--sub);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.icon-btn:hover {
  background: var(--surface-subtle);
  color: var(--ink);
  border-color: var(--line-strong);
}

.icon-btn.hamburger {
  display: none;
}

.compose-btn {
  height: 36px;
  padding: 0 15px;
  border: 0;
  border-radius: 10px;
  background: #2563eb;
  color: #ffffff;
  font-size: 13.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(37, 99, 235, 0.28);
  transition: background 0.15s ease, transform 0.12s ease;
}

.compose-btn:hover {
  background: #1d4ed8;
}

.compose-btn:active {
  transform: translateY(0.5px);
}

.account-pill {
  height: 36px;
  padding: 3px 10px 3px 4px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.account-pill:hover {
  background: var(--surface-subtle);
  border-color: var(--line-strong);
}

.account-name {
  font-size: 13px;
  font-weight: 600;
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-chevron {
  color: var(--muted);
}

.content-stage {
  flex: 1;
  width: 100%;
  max-width: 1340px;
  margin: 0 auto;
  padding: 22px clamp(20px, 2.8vw, 36px) 56px;
  min-width: 0;
}

.home-view,
.route-view {
  min-width: 0;
}

.scrim {
  display: none;
}

@media (max-width: 1180px) {
  .shell {
    --rail-w: 212px;
  }
}

@media (max-width: 990px) {
  .shell,
  .shell.collapsed {
    --rail-w: 0px;
  }
  .boom-sidebar {
    width: 244px;
    transform: translateX(-100%);
    transition: transform 0.22s ease;
  }
  .boom-sidebar.visible {
    transform: translateX(0);
    box-shadow: var(--shadow-md);
  }
  .sidebar-collapse-btn {
    display: none;
  }
  .sidebar-mobile-close {
    display: grid;
  }
  .icon-btn.hamburger {
    display: grid;
  }
  .scrim {
    display: block;
    position: fixed;
    inset: 0;
    background: rgba(10, 15, 28, 0.48);
    backdrop-filter: blur(4px);
    z-index: 19;
  }
  .account-name,
  .account-chevron,
  .search-kbd {
    display: none;
  }
  .account-pill {
    padding: 3px;
  }
}
</style>
