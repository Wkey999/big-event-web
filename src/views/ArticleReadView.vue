<script setup>
import { headlineWords } from '@/utils/headline'
import { browseMode } from '@/utils/browseMode'
import { useCovers } from '@/composables/useCovers'
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { actOnArticle, getArticleDetail, reportBrowse } from '@/api/article'
import { listCategories } from '@/api/category'
import { sanitizeRichText } from '@/utils/sanitizeRichText'
import { markCitation } from '@/utils/citation'
import PartnerSwitch from '@/components/PartnerSwitch.vue'
import { formatTime } from '@/utils/format'
import AppIcon from '@/components/AppIcon.vue'
import UserAvatar from '@/components/UserAvatar.vue'
import ContentState from '@/components/ContentState.vue'
import SourceNotice from '@/components/SourceNotice.vue'
import { useUserStore } from '@/stores/user'

const route = useRoute()
import { night, channelsKey } from '@/composables/useGlass'
import request from '@/utils/request'
const user = useUserStore()
const article = ref(null)
const richBody = ref(null)
const followed = ref(null), changing = ref(false)
watch(article, async row => {
  followed.value=null
  if (!row || row.userId===user.userInfo?.id || !row.userId) return
  try {
    const result=await request.get('/user/'+row.userId+'/follow',{silent:true})
    if (article.value===row) followed.value=result.data.followed
  } catch { /* Follow is optional when the author is unavailable. */ }
})
async function follow() {
  const row=article.value
  changing.value=true
  try {
    const result=await request[followed.value?'delete':'post']('/follow/'+row.userId)
    if (article.value===row) followed.value=result.data.followed
  } finally {changing.value=false}
}
const citationStatus = ref('')
function locate(excerpt) {
  const root = richBody.value
  if (!root) return
  for (const mark of root.querySelectorAll('mark')) mark.replaceWith(...mark.childNodes)
  root.normalize()
  const mark = markCitation(root, excerpt)
  citationStatus.value = mark ? '已定位伙伴引用 · 黄色为原文摘录' : '无法唯一定位，请核对原文。'
  const target = mark || root
  target.tabIndex = -1
  target.focus({preventScroll:true})
  requestAnimationFrame(() => {
    if (!target.isConnected) return
    const marks = root.querySelectorAll('mark')
    const top = target.getBoundingClientRect().top
    const height = marks.length ? marks[marks.length-1].getBoundingClientRect().bottom - top : 0
    window.scrollBy({top:top - Math.max(125,(innerHeight-height)/2),behavior:'instant'})
  })
}
watch(richBody, (body) => {
  citationStatus.value = ''
  if (!body || route.query.mode !== 'ask') return
  const state = window.history.state
  const excerpt = state?.citedId === article.value?.id ? state.citation : null
  const mark = markCitation(body, excerpt)
  citationStatus.value = mark ? '已定位问答引用 · 黄色为原文摘录'
    : excerpt ? '正文可能已更新，无法唯一定位摘录，请核对原文。' : '没有可定位的摘录，以下为文章全文。'
  if (mark) requestAnimationFrame(() => mark.scrollIntoView({block:'center'}))
}, {flush:'post'})
const loading = ref(false)
const errorMessage = ref('')
const injectedChannels = inject(channelsKey, null)
const fallbackCategories = ref([])
const categories = computed(() =>
  injectedChannels ? injectedChannels.channels.value : fallbackCategories.value,
)
const busy = ref(false)
const comments = ref([])
const commentsTotal = ref(0)
const commentsLoading = ref(false)
const commentDraft = ref('')
const commentSubmitting = ref(false)

async function loadComments(id) {
  commentsLoading.value = true
  try {
    const res = await request.get(`/article/${id}/comments`, { params: { pageNum: 1, pageSize: 20 }, silent: true })
    comments.value = res.data?.items || []
    commentsTotal.value = res.data?.total || 0
  } catch {
    comments.value = []
    commentsTotal.value = 0
  } finally {
    commentsLoading.value = false
  }
}

async function submitComment() {
  const text = commentDraft.value.trim()
  if (!text || !article.value || commentSubmitting.value) return
  commentSubmitting.value = true
  try {
    await request.post(`/article/${article.value.id}/comment`, { content: text })
    commentDraft.value = ''
    await loadComments(article.value.id)
    if (article.value) article.value.commentCount = (article.value.commentCount || 0) + 1
  } finally {
    commentSubmitting.value = false
  }
}

async function toggleCommentLike(item) {
  if (!user.userInfo) return
  const wasLiked = !!item.liked
  try {
    if (wasLiked) await request.delete(`/comment/${item.id}/like`)
    else await request.post(`/comment/${item.id}/like`)
    item.liked = !wasLiked
    item.likeCount = Math.max(0, (item.likeCount || 0) + (wasLiked ? -1 : 1))
  } catch {
    /* interceptor handles feedback */
  }
}
const { cards, failedCovers } = useCovers(
  computed(() => article.value ? [article.value] : []),
  computed(() => Object.fromEntries(categories.value.map(c => [c.id,c.categoryName]))),
)
const cover = computed(() => cards.value[0]?.cover)
let version = 0
let tracking = null

const cleanContent = computed(() => sanitizeRichText(article.value?.content))
const categoryName = computed(
  () =>
    categories.value.find((item) => item.id === article.value?.categoryId)?.categoryName ||
    '社区分享',
)
const canEdit = computed(() => article.value?.userId === user.userInfo?.id)
const author = computed(() => article.value?.authorNickname || '社区作者')

function flushDwell() {
  if (!tracking) return
  if (tracking.startedAt) tracking.elapsed += Date.now() - tracking.startedAt
  const { id, mode, elapsed } = tracking
  tracking = null
  reportBrowse(id, Math.min(300000, Math.max(0, elapsed)), mode).catch(() => {})
}

function visibilityChanged() {
  if (!tracking) return
  if (document.hidden && tracking.startedAt) {
    tracking.elapsed += Date.now() - tracking.startedAt
    tracking.startedAt = 0
  } else if (!document.hidden && !tracking.startedAt) {
    tracking.startedAt = Date.now()
  }
}

async function loadArticle(id) {
  flushDwell()
  const current = ++version
  article.value = null
  loading.value = true
  errorMessage.value = ''
  failedCovers.value.clear()
  busy.value = false
  try {
    const response = await getArticleDetail(id)
    if (current !== version) return
    article.value = response.data
    loadComments(response.data.id)
    const mode = browseMode(route.query.mode)
    tracking = {
      id: response.data.id,
      mode,
      elapsed: 0,
      startedAt: document.hidden ? 0 : Date.now(),
    }
    reportBrowse(response.data.id, 0, mode).catch(() => {})
  } catch (error) {
    if (current === version) {
      errorMessage.value =
        error.response?.data?.message || error.message || '文章暂时无法打开'
    }
  } finally {
    if (current === version) loading.value = false
  }
}

async function toggleAction(type) {
  if (busy.value || !article.value) return
  const target = article.value
  const activeKey = type === 1 ? 'liked' : 'collected'
  const countKey = type === 1 ? 'likeCount' : 'collectCount'
  const wasActive = target[activeKey]
  busy.value = true
  try {
    await actOnArticle(target.id, type, wasActive ? 0 : 1)
    target[activeKey] = !wasActive
    target[countKey] = Math.max(0, (target[countKey] || 0) + (wasActive ? -1 : 1))
  } catch {
    /* request interceptor owns action feedback */
  } finally {
    if (article.value === target) busy.value = false
  }
}

watch(
  [() => route.params.id, () => route.query.mode],
  ([id]) => loadArticle(id),
  { immediate: true },
)

onMounted(() => {
  if (!injectedChannels) {
    listCategories()
      .then((response) => {
        fallbackCategories.value = response.data
      })
      .catch(() => {})
  }
  document.addEventListener('visibilitychange', visibilityChanged)
})

onBeforeUnmount(() => {
  version++
  flushDwell()
  document.removeEventListener('visibilitychange', visibilityChanged)
})
</script>

<template>
  <section class="reading-page" :class="{ night }">
    <div class="reading-topbar">
      <RouterLink to="/" class="reading-back">
        <AppIcon name="back" :size="15" />
        返回首页
      </RouterLink>
      <PartnerSwitch
        v-if="article && user.userInfo && String(article.id) === String(route.params.id)"
        :key="user.userInfo.id + ':' + article.id"
        :article="article"
        @locate="locate"
      />
    </div>

    <el-skeleton v-if="loading" :rows="10" animated class="reading-skeleton surface" />
    <ContentState
      v-else-if="errorMessage"
      error
      title="这篇内容暂时无法打开"
      :description="errorMessage"
      @retry="loadArticle(route.params.id)"
    />
    <div v-else-if="article" class="reading-layout">
      <article class="reading-article surface">
        <header class="article-head">
          <div class="head-badges">
            <span class="cat-tag">{{ categoryName }}</span>
            <span v-if="article.state === 0" class="draft-tag">草稿 · 仅授权用户可见</span>
          </div>
          <h1>
            <span
              v-for="(word, index) in headlineWords(article.sourceTranslatedTitle || article.sourceTitle || article.title || '')"
              :key="index"
              class="headline-word"
            >{{ word }}</span>
          </h1>
          <div class="reading-byline">
            <UserAvatar :size="28" :src="article.authorAvatar || undefined">
              {{ author.slice(0, 1) }}
            </UserAvatar>
            <strong>{{ article.sourceUrl ? '收录人 · ' + author : author }}</strong>
            <button v-if="followed !== null" type="button" class="follow-pill" :class="{ active: followed }" :disabled="changing" @click="follow">
              {{ followed ? '已关注' : '+ 关注' }}
            </button>
            <span class="byline-sep">·</span>
            <span>{{ formatTime(article.createTime) }}</span>
            <span class="byline-sep">·</span>
            <span class="byline-views">
              <AppIcon name="eye" :size="14" />
              {{ article.viewCount || 0 }} 阅读
            </span>
          </div>
          <p v-if="article.summary && !article.sourceUrl" class="reading-lede">{{ article.summary }}</p>
        </header>

        <img
          v-if="cover"
          class="reading-cover"
          :src="cover"
          :alt="article.title"
          @error="failedCovers.add(cover)"
        />

        <SourceNotice v-if="article.sourceUrl" :article="{ ...article, coverImg: cover }" :category-name="categoryName" />
        <template v-else>
          <p v-if="citationStatus" class="citation-status" role="status">{{ citationStatus }}</p>
          <div ref="richBody" class="rich-article" v-html="cleanContent"></div>
        </template>

        <div class="reading-bottom">
          <span class="bottom-cat">频道 · {{ categoryName }}</span>
          <div class="bottom-action-group">
            <button type="button" class="bottom-like-btn" :class="{ active: article.liked }" :disabled="busy" @click="toggleAction(1)">
              <AppIcon name="heart" :size="16" />
              {{ article.liked ? '已点赞' : '点赞' }}
              <span v-if="article.likeCount">{{ article.likeCount }}</span>
            </button>
            <button type="button" class="bottom-like-btn" :class="{ active: article.collected }" :disabled="busy" @click="toggleAction(2)">
              <AppIcon name="bookmark" :size="16" />
              {{ article.collected ? '已收藏' : '收藏' }}
              <span v-if="article.collectCount">{{ article.collectCount }}</span>
            </button>
          </div>
        </div>

        <section class="reading-comments" aria-label="社区评论区">
          <div class="comments-head">
            <h2>社区讨论</h2>
            <span class="comments-count">{{ article.commentCount || commentsTotal }} 条评论</span>
          </div>

          <form v-if="user.userInfo" class="comment-composer" @submit.prevent="submitComment">
            <textarea
              v-model="commentDraft"
              rows="2"
              maxlength="500"
              placeholder="结合本文细节，写下你的实操心得或补充观点…"
              :disabled="commentSubmitting"
            ></textarea>
            <div class="composer-bar">
              <span class="composer-hint">{{ commentDraft.trim().length }} / 500</span>
              <button type="submit" class="composer-btn" :disabled="commentSubmitting || !commentDraft.trim()">
                {{ commentSubmitting ? '发送中…' : '发表评论' }}
              </button>
            </div>
          </form>

          <p v-if="commentsLoading" class="comments-empty">正在加载社区讨论…</p>
          <p v-else-if="!comments.length" class="comments-empty">还没有讨论，欢迎写下第一条有价值的评论。</p>
          <ul v-else class="comment-list">
            <li v-for="item in comments" :key="item.id" class="comment-item">
              <UserAvatar :size="34" :src="item.avatar || undefined">
                {{ (item.nickname || '读').slice(0, 1) }}
              </UserAvatar>
              <div class="comment-body">
                <div class="comment-meta">
                  <strong>{{ item.nickname || '社区读者' }}</strong>
                  <span>{{ formatTime(item.createTime) }}</span>
                </div>
                <p class="comment-text">{{ item.content }}</p>
                <div class="comment-actions">
                  <button type="button" class="comment-like" :class="{ active: item.liked }" @click="toggleCommentLike(item)">
                    <AppIcon name="heart" :size="13" />
                    <span>{{ item.likeCount || 0 }}</span>
                  </button>
                </div>
                <ul v-if="item.replies && item.replies.length" class="reply-list">
                  <li v-for="rep in item.replies" :key="rep.id" class="reply-item">
                    <div class="reply-meta">
                      <strong>{{ rep.nickname || '社区作者' }}</strong>
                      <span>{{ formatTime(rep.createTime) }}</span>
                    </div>
                    <p class="reply-text">{{ rep.content }}</p>
                  </li>
                </ul>
              </div>
            </li>
          </ul>
        </section>
      </article>

      <aside class="reading-aside">
        <section class="author-card surface" :class="{ 'can-edit': canEdit }">
          <span class="aside-label">{{ article.sourceUrl ? '内容来源' : '作者' }}</span>
          <div class="author-row">
            <UserAvatar :size="44" :src="article.authorAvatar || undefined">
              {{ author.slice(0, 1) }}
            </UserAvatar>
            <div class="author-meta">
              <h2>{{ article.sourceName || author }}</h2>
              <p>{{ article.sourceUrl ? '外部收录 · ' + categoryName : categoryName + ' 创作者' }}</p>
            </div>
          </div>
          <RouterLink
            v-if="canEdit"
            :to="{ name: 'creator', query: { edit: article.id } }"
            class="aside-link"
          >
            <AppIcon name="pen" :size="14" />
            编辑这篇内容
          </RouterLink>
        </section>

        <div class="reading-actions surface">
          <button
            type="button"
            :class="{ active: article.liked }"
            :aria-pressed="!!article.liked"
            :disabled="busy"
            @click="toggleAction(1)"
          >
            <AppIcon name="heart" :size="18" />
            <span>{{ article.liked ? '已点赞' : '点赞' }}</span>
            <strong>{{ article.likeCount || 0 }}</strong>
          </button>
          <div class="action-divider"></div>
          <button
            type="button"
            :class="{ active: article.collected }"
            :aria-pressed="!!article.collected"
            :disabled="busy"
            @click="toggleAction(2)"
          >
            <AppIcon name="bookmark" :size="18" />
            <span>{{ article.collected ? '已收藏' : '收藏' }}</span>
            <strong>{{ article.collectCount || 0 }}</strong>
          </button>
        </div>

        <section class="reading-ai surface">
          <div class="ai-head">
            <AppIcon name="spark" :size="16" />
            <h3>全站延伸检索</h3>
          </div>
          <p>跨文章检索同一主题的社区讨论与参考资料；针对本篇问答请点击右下角「站内伙伴」。</p>
          <RouterLink
            :to="{ name: 'ask', query: { q: '找找与「' + article.title + '」相关的社区文章' } }"
            class="aside-link"
          >
            前往全站 AI 检索
            <AppIcon name="external" :size="14" />
          </RouterLink>
        </section>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.reading-page {
  max-width: 1080px;
  margin: 0 auto;
}

.reading-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}

.reading-back {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 13px;
  border-radius: 10px;
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--sub);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.reading-back:hover {
  background: var(--surface-subtle);
  color: var(--accent);
  border-color: var(--line-strong);
}

.reading-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 252px;
  gap: 24px;
  align-items: start;
}

.reading-article {
  min-width: 0;
  padding: 36px 44px 40px;
  border-radius: 18px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-xs);
}

.head-badges {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.cat-tag {
  display: inline-flex;
  align-items: center;
  padding: 3px 11px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 12.5px;
  font-weight: 650;
}

.draft-tag {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--surface-subtle);
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
}

.reading-article h1 {
  font-size: clamp(26px, 2.2vw, 34px);
  letter-spacing: -0.025em;
  line-height: 1.35;
  font-weight: 780;
  margin: 14px 0 18px;
  color: var(--ink);
  text-wrap: balance;
  overflow-wrap: anywhere;
}

.headline-word {
  white-space: pre-wrap;
}

.reading-byline {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
  color: var(--muted);
  font-size: 13px;
}

.reading-byline strong {
  font-weight: 650;
  color: var(--ink);
}

.byline-sep {
  opacity: 0.45;
}

.follow-pill {
  height: 25px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--accent-ring);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.follow-pill.active {
  background: var(--surface-subtle);
  border-color: var(--border);
  color: var(--muted);
}

.byline-views {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-variant-numeric: tabular-nums;
}

.reading-lede {
  font-size: 15.5px;
  line-height: 1.8;
  color: var(--sub);
  background: var(--surface-subtle);
  border-left: 3px solid var(--accent);
  border-radius: 0 12px 12px 0;
  padding: 14px 18px;
  margin: 22px 0 24px;
}

.reading-cover {
  display: block;
  width: 100%;
  max-height: 400px;
  object-fit: cover;
  border-radius: 14px;
  margin: 22px 0 28px;
  border: 1px solid var(--border);
}

.citation-status {
  padding: 9px 14px;
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
  margin: 0 0 18px;
}

.rich-article {
  font-size: 16.5px;
  line-height: 1.92;
  color: var(--text);
  overflow-wrap: anywhere;
  margin-top: 22px;
  min-height: 120px;
}

.rich-article :deep(mark) {
  background: #fde68a;
  color: #382d0e;
  border-radius: 3px;
  padding: 1px 3px;
  scroll-margin-top: 96px;
}

.rich-article :deep(mark:focus) {
  outline: 2px solid #d97706;
  outline-offset: 2px;
}

.rich-article :deep(img) {
  max-width: 100%;
  height: auto;
  border-radius: 12px;
}

.rich-article :deep(h1),
.rich-article :deep(h2),
.rich-article :deep(h3) {
  color: var(--ink);
  font-weight: 750;
  letter-spacing: -0.015em;
  line-height: 1.4;
  margin: 30px 0 12px;
}

.rich-article :deep(h2) {
  font-size: 21px;
}

.rich-article :deep(p) {
  margin: 14px 0;
}

.rich-article :deep(a) {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.rich-article :deep(pre) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: #0f172a;
  color: #e2e8f0;
  padding: 16px 18px;
  border-radius: 12px;
  font-size: 13.5px;
  line-height: 1.65;
  border: 1px solid rgba(148, 163, 184, 0.16);
}

.rich-article :deep(blockquote) {
  margin: 20px 0;
  padding: 12px 18px;
  border-left: 3px solid var(--accent);
  background: var(--surface-subtle);
  border-radius: 0 10px 10px 0;
  color: var(--sub);
}

.rich-article :deep(table) {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}

.rich-article :deep(td),
.rich-article :deep(th) {
  padding: 10px 12px;
  border: 1px solid var(--border);
}

.reading-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  border-top: 1px solid var(--border);
  padding-top: 22px;
  margin-top: 36px;
}

.bottom-cat {
  font-size: 13px;
  color: var(--muted);
}

.bottom-action-group {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.bottom-like-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface-subtle);
  color: var(--sub);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}

.bottom-like-btn:hover,
.bottom-like-btn.active {
  background: var(--accent-soft);
  border-color: var(--accent-ring);
  color: var(--accent);
}

/* Right Sticky Rail */
.reading-aside {
  position: sticky;
  top: 84px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.author-card,
.reading-ai {
  padding: 18px;
}

.aside-label {
  display: block;
  font-size: 11.5px;
  font-weight: 650;
  color: var(--muted);
  margin-bottom: 12px;
  letter-spacing: 0.03em;
}

.author-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.author-meta {
  min-width: 0;
}

.author-meta h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.author-meta p {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--muted);
}

.aside-link {
  margin-top: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  height: 34px;
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  transition: background 0.15s ease;
}

.aside-link:hover {
  background: var(--accent);
  color: #ffffff;
}

.reading-actions {
  display: flex;
  align-items: center;
  padding: 10px 8px;
}

.reading-actions button {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 8px 6px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.reading-actions button:hover:not(:disabled) {
  background: var(--surface-subtle);
  color: var(--ink);
}

.reading-actions button.active {
  color: var(--accent);
}

.reading-actions button strong {
  font-size: 13.5px;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
}

.action-divider {
  width: 1px;
  height: 36px;
  background: var(--border);
}

.ai-head {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--accent);
}

.ai-head h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}

.reading-ai p {
  margin: 8px 0 0;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--muted);
}

.reading-skeleton {
  max-width: 820px;
  padding: 36px;
}

.reading-comments {
  margin-top: 32px;
  padding-top: 26px;
  border-top: 1px solid var(--border);
}

.comments-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}

.comments-head h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
  color: var(--ink);
}

.comments-count {
  font-size: 13px;
  color: var(--muted);
}

.comment-composer {
  margin-bottom: 20px;
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
}

.comment-composer textarea {
  width: 100%;
  resize: vertical;
  border: none;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: 14px;
  line-height: 1.6;
  outline: none;
}

.composer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
}

.composer-hint {
  font-size: 12px;
  color: var(--muted);
}

.composer-btn {
  height: 32px;
  padding: 0 15px;
  border-radius: 999px;
  border: none;
  background: var(--accent);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.composer-btn:disabled {
  opacity: 0.48;
  cursor: default;
}

.comments-empty {
  margin: 12px 0 0;
  font-size: 13.5px;
  color: var(--muted);
}

.comment-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.comment-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}

.comment-item:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.comment-body {
  flex: 1;
  min-width: 0;
}

.comment-meta,
.reply-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
  color: var(--muted);
}

.comment-meta strong,
.reply-meta strong {
  color: var(--ink);
  font-size: 13.5px;
  font-weight: 650;
}

.comment-text,
.reply-text {
  margin: 6px 0 0;
  font-size: 14px;
  line-height: 1.72;
  color: var(--sub);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.comment-actions {
  margin-top: 8px;
}

.comment-like {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  cursor: pointer;
}

.comment-like.active {
  border-color: var(--accent-ring);
  background: var(--accent-soft);
  color: var(--accent);
}

.reply-list {
  list-style: none;
  margin: 12px 0 0;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--surface-subtle);
  border-left: 2px solid var(--accent);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

@media (max-width: 1120px) {
  .reading-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .reading-aside {
    position: static;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 780px) {
  .reading-article {
    padding: 22px 18px;
  }
  .reading-aside {
    grid-template-columns: 1fr;
  }
}
</style>
