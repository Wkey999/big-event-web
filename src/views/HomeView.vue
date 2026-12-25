<script setup>
import { useCovers } from '@/composables/useCovers'
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { channelsKey, backdrop, shelves, toHome } from '@/composables/useGlass'
import { actOnArticle } from '@/api/article'
import UserAvatar from '@/components/UserAvatar.vue'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  LayoutGrid,
  List,
  Ellipsis,
  SlidersHorizontal,
  Heart,
  Bookmark,
  Play,
  Square,
  Headphones,
  ArrowUpRight,
  RotateCcw,
} from '@lucide/vue'
import { scoped, preferencePath, changePreference } from '@/api/partner'
import { useUserStore } from '@/stores/user'
import { useFeed } from '@/composables/useFeed'
import { useVoice } from '@/composables/useVoice'
import { resolveRecommendationSignal } from '@/utils/recommendationSignal'
import PartnerSwitch from '@/components/PartnerSwitch.vue'
import InterestOverview from '@/components/InterestOverview.vue'
import AiBriefingCard from '@/components/AiBriefingCard.vue'
import AiSettingsDialog from '@/components/AiSettingsDialog.vue'
import InterestPicker from '@/components/InterestPicker.vue'

const { items, mode, categoryId, loading, error, finished, sentinel, stateKey, registerCard, loadMore, reset } =
  useFeed()

const picker = ref()
function reloadInterests() {
  hero.value = 0
  actionMenu.value = null
  if (mode.value !== 'recommend' || categoryId.value) select('recommend', null)
  else reset()
}

const sandbox = import.meta.env.VITE_BOOM_SANDBOX === 'true'
const token = useUserStore().token
const enabled = ref(false)
const partnerSwitch = ref()
const router = useRouter()

async function startReading(article) {
  const sourceRoute = router.currentRoute.value
  if ((await partnerSwitch.value?.enableForReading()) && sourceRoute === router.currentRoute.value) {
    router.push(path(article, true))
  }
}

const reduced = ref([])
const pending = ref(false)
const uncertain = ref(false)
const notice = ref('')
const confirmation = ref(null)
watch(stateKey, () => {
  confirmation.value = null
})

let controller
let queued = false
async function preferences(id, undo = false) {
  if (pending.value) {
    if (id == null) queued = true
    return
  }
  if (id != null && !undo && !names.value[id]) return
  confirmation.value = null
  pending.value = true
  notice.value = id == null ? '' : undo ? '正在撤销…' : '正在调整推荐…'
  const c = (controller = new AbortController())
  const active = () => !c.signal.aborted && token === localStorage.getItem('token')
  try {
    const { data, result } =
      id == null
        ? await scoped(token, preferencePath, 'GET', AbortSignal.any([c.signal, AbortSignal.timeout(8000)]))
        : await changePreference(token, preferencePath + '/' + id, undo, c.signal, () => {
            if (active()) notice.value = '正在核对最新偏好…'
          })
    if (!active()) return
    reduced.value = data
    if ((uncertain.value || id != null) && mode.value === 'recommend') reset()
    uncertain.value = false
    if (id != null) {
      const name = names.value[id] || '频道 ' + id
      const matches = data.includes(id) !== undo
      if (!result || !matches) {
        notice.value = '操作未确认，当前' + (data.includes(id) ? '已减少' : '未减少') + ' · ' + name
      } else {
        notice.value = (undo ? '已撤销 · ' : '已减少 · ') + name
      }
    }
  } catch {
    if (!active()) return
    notice.value = ''
    uncertain.value = true
    reduced.value = []
  } finally {
    pending.value = false
    if (queued && active()) {
      queued = false
      uncertain.value = true
      preferences()
    }
  }
}

function sync(e) {
  if (e.key === 'boom:pref-sync') {
    confirmation.value = null
    uncertain.value = true
    preferences()
  }
}
onMounted(() => {
  window.addEventListener('storage', sync)
  preferences()
})
onBeforeUnmount(() => {
  window.removeEventListener('storage', sync)
  controller?.abort()
})

const { replay, speaking, speech, message } = useVoice(ref(''), ref(''), () => {})
const title = (a) => a.sourceTranslatedTitle || a.sourceTitle || a.title
const digest = computed(() => {
  const stories = features.value.length
    ? [...features.value, ...timeline.value.slice(0, Math.max(0, 3 - features.value.length))]
    : items.value.slice(0, 3)
  return stories.map((a) => [title(a), a.summary].filter(Boolean).join('。')).join('。')
})

const path = (a, partner = false) => ({
  name: 'read',
  params: { id: a.id },
  query: { mode: mode.value, partner: partner ? '1' : undefined },
})
const proposal = computed(() => items.value.find((a) => a.id === confirmation.value)?.categoryId)
const { channels: topics, categoryError, categories } = inject(channelsKey)
const names = computed(() => Object.fromEntries(topics.value.map((t) => [t.id, t.categoryName.trim()])))
const { cards, failedCovers } = useCovers(items, names, stateKey)

const list = ref(false)
const hero = ref(0)
const actionMenu = ref(null)
const options = ref(false)
const selectedShelf = computed(() => shelves[mode.value])

const showFeatures = computed(() => !selectedShelf.value && !categoryId.value && cards.value.length >= 3)
const curated = computed(() => {
  const all = cards.value.filter((c) => c.cover)
  if (mode.value !== 'recommend') return all
  const seen = new Set()
  const first = []
  const rest = []
  for (const item of all) {
    if (seen.has(item.categoryId)) rest.push(item)
    else first.push(item)
    seen.add(item.categoryId)
  }
  return [...first, ...rest]
})

const features = computed(() => {
  if (!showFeatures.value || curated.value.length < 3) return []
  const all = curated.value
  const head = [all[0], ...all.slice(3, 6)]
  return [head[hero.value] || head[0], all[1], all[2]]
})

const timeline = computed(() => cards.value.filter((a) => !features.value.includes(a)))
watch(digest, () => {
  speech.stop()
  message.value = ''
})
const slideCount = computed(() => Math.min(4, Math.max(1, curated.value.length - 2)))
watch(features, (v) => {
  backdrop.value = v[0]?.cover || '/editorial/mountain.jpg'
})
watch(stateKey, () => {
  hero.value = 0
  actionMenu.value = null
})

const source = (a) => a.sourceName || a.authorNickname || '社区作者'
const shortDate = (a) => String(a.createTime || '').slice(5, 10)
const recSignal = (a) => (mode.value === 'recommend' ? resolveRecommendationSignal(a) : null)
const busyActions = ref(new Set())

async function react(a, type) {
  const row = items.value.find((item) => item.id === a.id)
  if (!row || busyActions.value.has(a.id)) return
  const flag = type === 1 ? 'liked' : 'collected'
  const count = type === 1 ? 'likeCount' : 'collectCount'
  const on = !row[flag]
  busyActions.value.add(a.id)
  try {
    await actOnArticle(a.id, type, Number(on))
    row[flag] = on
    row[count] = Math.max(0, (row[count] || 0) + (on ? 1 : -1))
    if (mode.value === 'saved' && type === 2 && !on) reset()
  } finally {
    busyActions.value.delete(a.id)
  }
}

function select(next, channel = categoryId.value) {
  router.push(toHome(next, channel))
}

watch(
  () => router.currentRoute.value.query,
  (query) => {
    if (router.currentRoute.value.name !== 'home') return
    const next = ['latest', ...Object.keys(shelves)].includes(query.mode) ? query.mode : 'recommend'
    const channel = Number(query.category) > 0 ? Number(query.category) : null
    if (mode.value !== next || categoryId.value !== channel) reset(next, channel)
  },
  { immediate: true },
)

function dismiss(e) {
  if (!e.target.closest?.('.menu-wrap')) actionMenu.value = null
}
onMounted(() => window.addEventListener('click', dismiss))
onBeforeUnmount(() => window.removeEventListener('click', dismiss))
</script>

<template>
  <div class="boom-home" @keydown.esc="actionMenu = null">
    <!-- 一大两小精选区 -->
    <section v-if="features.length" class="showcase" aria-label="精选文章">
      <article
        v-for="(a, i) in features"
        :key="a.id"
        :ref="(el) => registerCard(a.id, el)"
        class="feature"
        :class="{ lead: !i }"
      >
        <button type="button" class="story" @click="router.push(path(a))">
          <img class="photo" :src="a.cover" alt="" @error="failedCovers.add(a.cover)" />
          <span class="tag" :class="{ 'lead-tag': !i }">
            <Sparkles v-if="!i" :size="13" />
            {{ i ? names[a.categoryId] || '精选' : mode === 'latest' ? '最新分享' : '为你精选' }}
          </span>
          <span class="caption">
            <strong>{{ title(a) }}</strong>
            <span class="meta">
              <UserAvatar :size="i ? 20 : 24" :src="a.sourceName ? undefined : a.authorAvatar">
                {{ source(a)[0] }}
              </UserAvatar>
              <span class="meta-author">{{ source(a) }}</span>
              <span class="meta-dot">·</span>
              <span>{{ String(a.createTime || '').slice(0, 10) }}</span>
              <span v-if="!i && names[a.categoryId]" class="meta-cat">{{ names[a.categoryId] }}</span>
            </span>
          </span>
        </button>

        <div v-if="!i && slideCount > 1" class="paging">
          <span class="dots">
            <i v-for="j in slideCount" :key="j" :class="{ now: hero === j - 1 }"></i>
          </span>
          <button type="button" aria-label="上一张" @click="hero = (hero + slideCount - 1) % slideCount">
            <ChevronLeft :size="16" />
          </button>
          <button type="button" aria-label="下一张" @click="hero = (hero + 1) % slideCount">
            <ChevronRight :size="16" />
          </button>
        </div>

        <div class="feature-controls">
          <el-dropdown trigger="click" class="feature-more" placement="bottom-end">
            <button type="button" class="fab-pill" aria-label="精选操作">
              <Ellipsis :size="15" />
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item v-if="a.recommendationReason" disabled>
                  {{ a.recommendationReason }}
                </el-dropdown-item>
                <el-dropdown-item @click="enabled ? router.push(path(a, true)) : startReading(a)">
                  {{ enabled ? '与伙伴共读' : '开启伙伴并共读' }}
                </el-dropdown-item>
                <el-dropdown-item
                  v-if="
                    mode === 'recommend' &&
                    !categoryId &&
                    names[a.categoryId] &&
                    !reduced.includes(a.categoryId) &&
                    !uncertain
                  "
                  @click="confirmation = a.id"
                >
                  少推荐这类 · {{ names[a.categoryId] }}
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
          <button
            type="button"
            class="fab-pill save-btn"
            :class="{ saved: a.collected }"
            :disabled="busyActions.has(a.id)"
            :aria-label="a.collected ? '取消收藏' : '收藏文章'"
            @click="react(a, 2)"
          >
            <Bookmark :size="15" :fill="a.collected ? 'currentColor' : 'none'" />
          </button>
        </div>
      </article>
    </section>

    <!-- 今日语音简报与兴趣条 -->
    <section class="briefing-strip" aria-label="今日语音简报与偏好工具">
      <div class="strip-left">
        <button
          type="button"
          class="play-btn"
          :class="{ active: speaking }"
          :aria-label="speaking ? '停止朗读' : '播放今日语音简报'"
          :disabled="!digest"
          @click="speaking ? speech.stop() : replay(digest)"
        >
          <Square v-if="speaking" :size="12" fill="currentColor" />
          <Play v-else :size="13" fill="currentColor" />
        </button>
        <div class="strip-copy">
          <strong>{{ speaking ? '正在朗读今日简报' : '今日语音简报' }}</strong>
          <span class="strip-sub">精选摘要一键收听</span>
        </div>
      </div>

      <div class="wave" :class="{ playing: speaking }" aria-hidden="true">
        <i
          v-for="n in 68"
          :key="n"
          :style="{
            height: 4 + Math.abs(Math.sin(n * 2.13) * Math.cos(n * 0.27) * Math.sin(n * 0.08)) * 20 + 'px',
            animationDelay: -(n % 11) * 0.11 + 's',
          }"
        ></i>
      </div>

      <div class="strip-actions">
        <button v-if="!selectedShelf" type="button" class="strip-pill accent-pill" @click="picker.open()">
          <SlidersHorizontal :size="14" />
          <span>选兴趣</span>
        </button>
        <button
          type="button"
          class="strip-pill"
          :class="{ open: options }"
          :aria-expanded="options"
          @click="options = !options"
        >
          <span v-if="enabled" class="live-dot" aria-hidden="true"></span>
          <Headphones :size="14" />
          <span>简报与伙伴</span>
          <ChevronDown :size="14" class="caret" :class="{ rotated: options }" />
        </button>
      </div>
    </section>

    <div v-if="message" class="status-banner" role="status">{{ message }}</div>

    <!-- 展开态：伙伴开关 + 兴趣画像 + AI 简报 -->
    <section v-show="options" class="settings-box surface">
      <div class="prefs-row">
        <PartnerSwitch ref="partnerSwitch" @status="enabled = $event" />
        <button
          v-if="items.length"
          type="button"
          class="inline-link"
          @click="enabled ? router.push(path(items[0], true)) : startReading(items[0])"
        >
          与伙伴读第一篇
          <ArrowUpRight :size="14" />
        </button>
        <RouterLink to="/ask?brief=personal" class="inline-link">
          查看推荐理由简报
          <ArrowUpRight :size="14" />
        </RouterLink>
        <span v-if="sandbox" class="sandbox-tag">本机演示 · 独立示例库</span>
      </div>
      <InterestOverview @refreshed="reset()" />
      <AiBriefingCard
        v-if="options"
        :items="items"
        :category-names="names"
        :active-category="names[categoryId] || '全部'"
        variant="pure"
      />
    </section>

    <!-- 减少推荐反馈与一键撤销 -->
    <div v-if="notice || reduced.length || uncertain" class="prefs-banner" aria-live="polite">
      <span v-if="notice" class="prefs-notice">{{ notice }}</span>
      <button
        v-for="id in reduced"
        :key="id"
        type="button"
        class="undo-chip"
        :disabled="pending"
        @click="preferences(id, true)"
      >
        <RotateCcw :size="13" />
        撤销少推荐 · {{ names[id] || '频道 ' + id }}
      </button>
      <button v-if="uncertain" type="button" class="undo-chip" :disabled="pending" @click="preferences()">
        偏好未确认 · 重新读取
      </button>
    </div>

    <!-- 社区动态区标题与筛选 -->
    <section class="heading">
      <div class="heading-left">
        <h1>{{ mode === 'popular' ? '累计热度' : selectedShelf || names[categoryId] || '社区动态' }}</h1>
        <div v-if="!selectedShelf" class="segmented" role="group" aria-label="信息流排序">
          <button
            type="button"
            :aria-pressed="mode === 'recommend'"
            :class="{ chosen: mode === 'recommend' }"
            @click="select('recommend')"
          >
            为你推荐
          </button>
          <button
            type="button"
            :aria-pressed="mode === 'latest'"
            :class="{ chosen: mode === 'latest' }"
            @click="select('latest')"
          >
            最新发布
          </button>
        </div>
      </div>

      <div class="heading-right">
        <button v-if="categoryError" type="button" class="control-pill" @click="categories">
          重试频道
        </button>
        <label v-else class="control-pill select-pill">
          <SlidersHorizontal :size="14" />
          <span>{{ names[categoryId] || '全部频道' }}</span>
          <ChevronDown :size="13" />
          <select
            :value="categoryId || ''"
            aria-label="筛选频道"
            @change="select(mode, Number($event.target.value) || null)"
          >
            <option value="">全部频道</option>
            <option v-for="t in topics" :key="t.id" :value="t.id">{{ t.categoryName }}</option>
          </select>
        </label>
        <button
          type="button"
          class="view-toggle"
          :aria-label="list ? '网格显示' : '列表显示'"
          :title="list ? '切换为网格视图' : '切换为列表视图'"
          @click="list = !list"
        >
          <LayoutGrid v-if="list" :size="16" />
          <List v-else :size="16" />
        </button>
      </div>
    </section>

    <!-- 文章列表 -->
    <div class="cards" :class="{ list }">
      <article
        v-for="a in timeline"
        :key="stateKey + ':' + a.id"
        :ref="(el) => registerCard(a.id, el)"
        class="card"
        :class="{ plain: !a.cover }"
      >
        <RouterLink class="entry" :to="path(a)">
          <div v-if="a.cover" class="thumb">
            <img :src="a.cover" alt="" loading="lazy" @error="failedCovers.add(a.cover)" />
            <span v-if="names[a.categoryId]" class="card-cat-badge">{{ names[a.categoryId] }}</span>
          </div>

          <div class="copy">
            <div v-if="!a.cover || list" class="plain-kicker">
              <span class="kicker-pill">{{ names[a.categoryId] || '社区分享' }}</span>
              <span v-if="recSignal(a)" class="signal-badge" :class="'sig-' + recSignal(a).tone">
                {{ recSignal(a).label }}
              </span>
              <span v-if="mode === 'recommend' && a.recommendationReason" class="reason-pill">
                {{ a.recommendationReason }}
              </span>
            </div>

            <strong class="card-title" :title="title(a)">{{ title(a) }}</strong>

            <p v-if="(list || !a.cover) && a.summary" class="excerpt">{{ a.summary }}</p>
            <div
              v-else-if="!list && a.cover && mode === 'recommend' && (recSignal(a) || a.recommendationReason)"
              class="card-reason-row"
            >
              <span v-if="recSignal(a)" class="signal-badge" :class="'sig-' + recSignal(a).tone">
                {{ recSignal(a).label }}
              </span>
              <span v-if="a.recommendationReason" class="card-reason-text">
                {{ a.recommendationReason }}
              </span>
            </div>
          </div>
        </RouterLink>

        <button
          type="button"
          class="card-save"
          :class="{ saved: a.collected }"
          :aria-label="a.collected ? '取消收藏' : '收藏文章'"
          :disabled="busyActions.has(a.id)"
          @click="react(a, 2)"
        >
          <Bookmark :size="15" :fill="a.collected ? 'currentColor' : 'none'" />
        </button>

        <footer class="card-foot">
          <div class="foot-author">
            <UserAvatar :size="20" :src="a.sourceName ? undefined : a.authorAvatar">
              {{ source(a)[0] }}
            </UserAvatar>
            <span class="by">{{ source(a) }}</span>
            <span v-if="shortDate(a)" class="foot-date">{{ shortDate(a) }}</span>
          </div>

          <div class="foot-actions">
            <button
              type="button"
              class="foot-btn heart"
              :class="{ liked: a.liked }"
              :disabled="busyActions.has(a.id)"
              aria-label="点赞"
              @click="react(a, 1)"
            >
              <Heart :size="14" :fill="a.liked ? 'currentColor' : 'none'" />
              <span>{{ a.likeCount || 0 }}</span>
            </button>

            <div class="menu-wrap">
              <button
                type="button"
                class="foot-btn"
                aria-label="文章操作"
                @click="actionMenu = actionMenu === a.id ? null : a.id"
              >
                <Ellipsis :size="15" />
              </button>
              <div v-if="actionMenu === a.id" class="choices">
                <small v-if="a.recommendationReason" class="reason">{{ a.recommendationReason }}</small>
                <button type="button" @click="enabled ? router.push(path(a, true)) : startReading(a)">
                  {{ enabled ? '与伙伴共读' : '开启伙伴并共读' }}
                </button>
                <button
                  v-if="
                    mode === 'recommend' &&
                    !categoryId &&
                    names[a.categoryId] &&
                    !reduced.includes(a.categoryId) &&
                    !uncertain
                  "
                  type="button"
                  @click="confirmation = a.id; actionMenu = null"
                >
                  少推荐这类 · {{ names[a.categoryId] }}
                </button>
              </div>
            </div>
          </div>
        </footer>
      </article>
    </div>

    <div ref="sentinel" class="end">
      <button v-if="error" type="button" class="retry-feed" @click="loadMore">加载失败，点击重试</button>
      <span v-else-if="loading">正在加载更多内容…</span>
      <span v-else-if="!items.length">
        {{
          mode === 'following'
            ? '关注作者后，在这里看他们的新文章。'
            : mode === 'history'
              ? '还没有阅读记录'
              : mode === 'saved'
                ? '还没有收藏文章'
                : '该频道暂无文章'
        }}
      </span>
      <span v-else-if="finished">已浏览全部内容</span>
    </div>

    <el-dialog
      :model-value="!!confirmation"
      title="减少推荐"
      width="min(410px,92vw)"
      @close="confirmation = null"
    >
      降低整个「{{ names[proposal] }}」频道在推荐和简报中的顺序？
      <template #footer>
        <el-button @click="confirmation = null">取消</el-button>
        <el-button
          type="primary"
          :disabled="uncertain || pending || !proposal"
          @click="preferences(proposal)"
        >
          确认少推荐
        </el-button>
      </template>
    </el-dialog>

    <InterestPicker
      ref="picker"
      :token="token"
      :channels="topics"
      :reduced="reduced"
      @saved="reloadInterests"
    />
    <AiSettingsDialog />
  </div>
</template>

<style scoped>
.boom-home {
  min-width: 0;
}

/* 1+2 Showcase */
.showcase {
  display: grid;
  grid-template-columns: 1.72fr 1fr;
  grid-template-rows: 1fr 1fr;
  height: clamp(336px, 27vw, 404px);
  gap: 14px;
  margin-bottom: 16px;
}

.feature {
  position: relative;
  overflow: hidden;
  border-radius: 18px;
  background: #101829;
  border: 1px solid var(--border);
  box-shadow: var(--shadow-sm);
  isolation: isolate;
}

.feature.lead {
  grid-row: span 2;
}

.story {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: #ffffff;
  text-align: left;
  cursor: pointer;
}

.story::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(9, 14, 26, 0.14) 0%,
    rgba(9, 14, 26, 0.1) 38%,
    rgba(9, 14, 26, 0.84) 100%
  );
  transition: opacity 0.25s ease;
}

.lead .story::after {
  background: linear-gradient(
    180deg,
    rgba(9, 14, 26, 0.12) 0%,
    rgba(9, 14, 26, 0.08) 42%,
    rgba(9, 14, 26, 0.86) 100%
  );
}

.photo {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.55s cubic-bezier(0.22, 0.61, 0.36, 1);
}

.feature:hover .photo {
  transform: scale(1.035);
}

.tag {
  position: absolute;
  top: 14px;
  left: 16px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.54);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #f8fafc;
  font-size: 12px;
  font-weight: 600;
}

.lead .tag.lead-tag {
  top: 18px;
  left: 20px;
  background: rgba(37, 99, 235, 0.9);
  border-color: rgba(147, 197, 253, 0.4);
  padding: 5px 12px;
  font-size: 12.5px;
}

.caption {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: 15px;
  z-index: 2;
  display: block;
}

.lead .caption {
  left: 22px;
  right: 124px;
  bottom: 22px;
}

.caption strong {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 16.5px;
  font-weight: 700;
  line-height: 1.38;
  color: #ffffff;
  text-shadow: 0 1px 10px rgba(0, 0, 0, 0.36);
}

.lead .caption strong {
  font-size: clamp(22px, 2vw, 31px);
  line-height: 1.28;
  letter-spacing: -0.02em;
  -webkit-line-clamp: 3;
}

.caption .meta {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 8px;
  font-size: 12px;
  color: rgba(241, 245, 249, 0.88);
}

.lead .caption .meta {
  margin-top: 12px;
  font-size: 13px;
}

.meta-author {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 180px;
}

.meta-dot {
  opacity: 0.6;
}

.meta-cat {
  margin-left: 4px;
  padding: 1px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  font-size: 11.5px;
}

.paging {
  position: absolute;
  right: 18px;
  bottom: 20px;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 7px;
}

.dots {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-right: 4px;
}

.dots i {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.45);
  transition: width 0.2s ease, background 0.2s ease;
}

.dots i.now {
  width: 18px;
  background: #ffffff;
}

.paging button,
.fab-pill {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(15, 23, 42, 0.52);
  backdrop-filter: blur(10px);
  color: #ffffff;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background 0.15s ease, opacity 0.18s ease, transform 0.15s ease;
}

.paging button:hover,
.fab-pill:hover {
  background: rgba(15, 23, 42, 0.8);
}

.feature-controls {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 6px;
}

.feature .fab-pill:not(.saved) {
  opacity: 0;
}

.feature:hover .fab-pill,
.feature:focus-within .fab-pill {
  opacity: 1;
}

.fab-pill.saved {
  background: #2563eb;
  border-color: rgba(147, 197, 253, 0.5);
  opacity: 1;
}

/* Briefing Strip */
.briefing-strip {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 10px 16px;
  margin-bottom: 18px;
  border-radius: 14px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-xs);
}

.strip-left {
  display: flex;
  align-items: center;
  gap: 11px;
  flex-shrink: 0;
}

.play-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 0;
  background: #2563eb;
  color: #ffffff;
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
  box-shadow: 0 2px 8px rgba(37, 99, 235, 0.28);
  transition: background 0.15s ease, transform 0.15s ease;
}

.play-btn:hover:not(:disabled) {
  background: #1d4ed8;
  transform: scale(1.04);
}

.play-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.strip-copy {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}

.strip-copy strong {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}

.strip-sub {
  font-size: 11.5px;
  color: var(--muted);
}

.wave {
  flex: 1;
  min-width: 0;
  height: 26px;
  display: flex;
  align-items: center;
  gap: 3px;
  overflow: hidden;
  mask-image: linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent);
}

.wave i {
  flex: 1 0 2px;
  border-radius: 99px;
  background: var(--accent);
  opacity: 0.32;
  transition: opacity 0.2s ease;
}

.wave.playing i {
  opacity: 0.85;
  animation: pulse 0.56s alternate infinite;
}

@keyframes pulse {
  from {
    transform: scaleY(0.28);
  }
  to {
    transform: scaleY(1.12);
  }
}

.strip-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.strip-pill {
  height: 32px;
  padding: 0 12px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--surface-subtle);
  color: var(--sub);
  font-size: 13px;
  font-weight: 550;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.strip-pill:hover,
.strip-pill.open {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--accent-ring);
}

.strip-pill.accent-pill {
  color: var(--accent);
  background: var(--accent-soft);
  border-color: transparent;
}

.strip-pill.accent-pill:hover {
  border-color: var(--accent-ring);
}

.live-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--success);
}

.caret {
  transition: transform 0.18s ease;
}

.caret.rotated {
  transform: rotate(180deg);
}

.status-banner,
.prefs-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  margin-bottom: 14px;
  border-radius: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  font-size: 13px;
  color: var(--sub);
}

.prefs-notice {
  font-weight: 500;
  color: var(--ink);
}

.undo-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 11px;
  border-radius: 999px;
  border: 1px solid var(--accent-ring);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.undo-chip:hover:not(:disabled) {
  background: var(--accent);
  color: #ffffff;
}

/* Collapsible settings box */
.settings-box {
  padding: 16px 18px;
  margin-bottom: 18px;
}

.prefs-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  margin-bottom: 14px;
  font-size: 13px;
}

.prefs-row :deep(.partner-switch) {
  margin-inline-start: 0;
}

.inline-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 0;
  background: transparent;
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}

.inline-link:hover {
  text-decoration: underline;
}

.sandbox-tag {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--muted);
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--surface-subtle);
}

/* Feed Section Heading */
.heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin: 22px 0 16px;
  flex-wrap: wrap;
}

.heading-left,
.heading-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.heading h1 {
  margin: 0;
  font-size: 21px;
  font-weight: 750;
  letter-spacing: -0.02em;
  color: var(--ink);
}

.segmented {
  display: inline-flex;
  padding: 3px;
  border-radius: 10px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  gap: 2px;
}

.segmented button {
  height: 28px;
  padding: 0 12px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.segmented button:hover {
  color: var(--ink);
}

.segmented button.chosen {
  background: var(--surface);
  color: var(--accent);
  box-shadow: var(--shadow-xs);
}

.control-pill {
  position: relative;
  height: 34px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--sub);
  font-size: 13px;
  font-weight: 550;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.control-pill:hover {
  border-color: var(--line-strong);
  color: var(--ink);
}

.select-pill select {
  position: absolute;
  inset: 0;
  opacity: 0;
  width: 100%;
  cursor: pointer;
}

.view-toggle {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--sub);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.view-toggle:hover {
  background: var(--surface-subtle);
  color: var(--ink);
}

/* Article Cards Grid */
.cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
}

@media (min-width: 1680px) {
  .cards {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.card {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-radius: 16px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-xs);
  transition: transform 0.18s ease, box-shadow 0.2s ease, border-color 0.2s ease;
}

.card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
  border-color: var(--line-strong);
}

.entry {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  text-decoration: none;
  color: inherit;
}

.thumb {
  position: relative;
  aspect-ratio: 16 / 9.5;
  overflow: hidden;
  border-radius: 15px 15px 0 0;
  background: var(--surface-subtle);
}

.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.45s cubic-bezier(0.22, 0.61, 0.36, 1);
}

.card:hover .thumb img {
  transform: scale(1.04);
}

.card-cat-badge {
  position: absolute;
  left: 11px;
  top: 11px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.56);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.18);
  color: #f8fafc;
  font-size: 11.5px;
  font-weight: 600;
}

.card-save {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 2;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(15, 23, 42, 0.52);
  backdrop-filter: blur(8px);
  color: #ffffff;
  display: grid;
  place-items: center;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.16s ease, background 0.15s ease;
}

.card:hover .card-save,
.card:focus-within .card-save,
.card-save.saved {
  opacity: 1;
}

.card-save:hover {
  background: rgba(15, 23, 42, 0.78);
}

.card-save.saved {
  background: #2563eb;
  border-color: rgba(147, 197, 253, 0.5);
}

.card.plain .card-save {
  background: var(--surface-subtle);
  border-color: var(--border);
  color: var(--muted);
  opacity: 1;
}

.card.plain .card-save:hover {
  color: var(--accent);
}

.card.plain .card-save.saved {
  background: #2563eb;
  border-color: #2563eb;
  color: #ffffff;
}

.copy {
  display: flex;
  flex-direction: column;
  flex: 1;
  padding: 14px 16px 10px;
  min-width: 0;
}

.card.plain {
  border-top: 3px solid var(--accent);
}

.card.plain .copy {
  padding: 16px 16px 10px;
}

.plain-kicker {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 9px;
  padding-right: 34px;
  flex-wrap: wrap;
}

.kicker-pill {
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 650;
}

.reason-pill {
  font-size: 11.5px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 15.5px;
  font-weight: 680;
  line-height: 1.48;
  color: var(--ink);
  transition: color 0.15s ease;
}

.card:hover .card-title {
  color: var(--accent);
}

.excerpt {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--muted);
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}

.card-reason-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  min-width: 0;
}

.card-reason-text {
  font-size: 12px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.signal-badge {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  padding: 1.5px 7px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 650;
  line-height: 1.45;
  letter-spacing: 0.01em;
  border: 1px solid transparent;
}

.signal-badge.sig-interest,
.signal-badge.sig-profile {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: var(--accent-ring);
}

.signal-badge.sig-semantic {
  background: rgba(99, 102, 241, 0.11);
  color: #4f46e5;
  border-color: rgba(99, 102, 241, 0.22);
}

:global(.boom-dark) .signal-badge.sig-semantic {
  background: rgba(129, 140, 248, 0.16);
  color: #a5b4fc;
  border-color: rgba(129, 140, 248, 0.28);
}

.signal-badge.sig-popular {
  background: rgba(217, 119, 6, 0.11);
  color: #b45309;
  border-color: rgba(217, 119, 6, 0.22);
}

:global(.boom-dark) .signal-badge.sig-popular {
  background: rgba(251, 191, 36, 0.14);
  color: #fcd34d;
  border-color: rgba(251, 191, 36, 0.28);
}

.signal-badge.sig-original {
  background: rgba(5, 150, 105, 0.11);
  color: #047857;
  border-color: rgba(5, 150, 105, 0.22);
}

:global(.boom-dark) .signal-badge.sig-original {
  background: rgba(52, 211, 153, 0.14);
  color: #6ee7b7;
  border-color: rgba(52, 211, 153, 0.28);
}

.signal-badge.sig-explore,
.signal-badge.sig-muted {
  background: var(--surface-subtle);
  color: var(--sub);
  border-color: var(--border);
}

/* Card Footer — clean flex row, zero overlap */
.card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px 12px 16px;
  border-top: 1px solid var(--border);
  margin-top: auto;
}

.foot-author {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1;
}

.foot-author :deep(.el-avatar) {
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
}

.by {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--sub);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.foot-date {
  font-size: 11.5px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.foot-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.foot-btn {
  height: 28px;
  padding: 0 7px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
}

.foot-btn:hover {
  background: var(--surface-subtle);
  color: var(--ink);
}

.foot-btn.liked {
  color: var(--danger);
}

.menu-wrap {
  position: relative;
}

.choices {
  position: absolute;
  right: 0;
  bottom: calc(100% + 6px);
  z-index: 12;
  min-width: 176px;
  padding: 6px;
  border-radius: 12px;
  background: var(--surface);
  border: 1px solid var(--line-strong);
  box-shadow: var(--shadow-md);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.choices .reason {
  display: block;
  padding: 6px 10px 8px;
  margin-bottom: 2px;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
  line-height: 1.5;
  color: var(--muted);
}

.choices button {
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ink);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}

.choices button:hover {
  background: var(--surface-subtle);
  color: var(--accent);
}

/* List View Mode */
.cards.list {
  grid-template-columns: 1fr;
  gap: 14px;
}

.cards.list .card {
  flex-direction: column;
}

.cards.list .entry {
  flex-direction: row;
  align-items: stretch;
}

.cards.list .thumb {
  width: 240px;
  flex-shrink: 0;
  aspect-ratio: 16 / 10;
  border-radius: 15px 0 0 0;
}

.cards.list .card-cat-badge {
  display: none;
}

.cards.list .card-save {
  top: 12px;
  right: 12px;
  background: var(--surface-subtle);
  border-color: var(--border);
  color: var(--muted);
  opacity: 1;
}

.cards.list .card-save.saved {
  background: #2563eb;
  border-color: #2563eb;
  color: #ffffff;
}

.cards.list .copy {
  padding: 16px 48px 12px 18px;
}

.cards.list .excerpt {
  -webkit-line-clamp: 2;
}

/* Footer sentinel */
.end {
  text-align: center;
  padding: 28px 12px 12px;
  font-size: 13px;
  color: var(--muted);
}

.retry-feed {
  border: 1px solid var(--accent-ring);
  background: var(--accent-soft);
  color: var(--accent);
  padding: 7px 16px;
  border-radius: 10px;
  font-weight: 600;
  cursor: pointer;
}

@media (max-width: 1120px) {
  .cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .showcase {
    grid-template-columns: 1.5fr 1fr;
    height: 320px;
  }
}

@media (max-width: 780px) {
  .showcase {
    grid-template-columns: 1fr;
    grid-template-rows: auto;
    height: auto;
  }
  .feature.lead {
    grid-row: auto;
    aspect-ratio: 16 / 10;
  }
  .feature:not(.lead) {
    aspect-ratio: 16 / 8.5;
  }
  .briefing-strip {
    flex-wrap: wrap;
  }
  .wave {
    display: none;
  }
  .cards {
    grid-template-columns: 1fr;
  }
  .cards.list .entry {
    flex-direction: column;
  }
  .cards.list .thumb {
    width: 100%;
    border-radius: 15px 15px 0 0;
  }
}
</style>
