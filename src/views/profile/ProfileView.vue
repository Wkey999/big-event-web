<script setup>
import { computed, inject, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  Activity,
  Bookmark,
  Clock,
  Compass,
  Eye,
  Heart,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Users,
} from '@lucide/vue'
import { useUserStore } from '@/stores/user'
import { getProfileActivity, updatePassword, updateUserInfo, uploadImage } from '@/api/user'
import { listCategories } from '@/api/category'
import { channelsKey } from '@/composables/useGlass'
import request from '@/utils/request'
import { formatTime } from '@/utils/format'
import AppIcon from '@/components/AppIcon.vue'
import UserAvatar from '@/components/UserAvatar.vue'
import PresetAvatarDialog from '@/components/PresetAvatarDialog.vue'
import { avatarPresets, featuredAvatars } from '@/utils/avatars'

const router = useRouter()
const userStore = useUserStore()

const injectedChannels = inject(channelsKey, null)
const fallbackChannels = ref([])
const allChannels = computed(() =>
  injectedChannels ? injectedChannels.channels.value : fallbackChannels.value,
)
const channelNameMap = computed(() =>
  Object.fromEntries(allChannels.value.map((c) => [c.id, c.categoryName])),
)

const infoRef = ref()
const pwdRef = ref()
const savingInfo = ref(false)
const savingPwd = ref(false)
const avatarUploading = ref(false)
const activeSection = ref('insights')
const savedInfo = ref(null)
const galleryOpen = ref(false)
const busy = computed(() => savingInfo.value || savingPwd.value || avatarUploading.value)

// ---- P6: 兴趣画像 + 少推荐管理 + 互动足迹 ----
const activityLoading = ref(false)
const activityError = ref(false)
const refreshingProfile = ref(false)
const activity = ref({
  stats: { browseCount: 0, likeCount: 0, collectCount: 0, commentCount: 0, followingCount: 0 },
  sampleSize: 0,
  activeHours: '',
  interests: [],
  recentBrowses: [],
  recentInteractions: [],
})

const reducedIds = ref([])
const reducedBusy = ref(false)
const selectedReduceId = ref(null)

const availableToReduce = computed(() =>
  allChannels.value.filter((c) => !reducedIds.value.includes(c.id)),
)

const kpiCards = computed(() => [
  { key: 'browse', label: '已浏览文章', value: activity.value.stats?.browseCount ?? 0, icon: Eye },
  { key: 'like', label: '点赞文章', value: activity.value.stats?.likeCount ?? 0, icon: Heart },
  { key: 'collect', label: '收藏文章', value: activity.value.stats?.collectCount ?? 0, icon: Bookmark },
  { key: 'comment', label: '发表评论', value: activity.value.stats?.commentCount ?? 0, icon: MessageSquare },
  { key: 'following', label: '关注作者', value: activity.value.stats?.followingCount ?? 0, icon: Users },
])

function notifyRecommendationSync() {
  try {
    localStorage.setItem('boom:pref-sync', String(Date.now()))
  } catch {
    // ignore storage quota errors
  }
}

async function loadActivity() {
  activityLoading.value = true
  activityError.value = false
  try {
    const res = await getProfileActivity()
    if (res.data) {
      activity.value = {
        stats: res.data.stats || { browseCount: 0, likeCount: 0, collectCount: 0, commentCount: 0, followingCount: 0 },
        sampleSize: res.data.sampleSize || 0,
        activeHours: res.data.activeHours || '',
        interests: Array.isArray(res.data.interests) ? res.data.interests : [],
        recentBrowses: Array.isArray(res.data.recentBrowses) ? res.data.recentBrowses : [],
        recentInteractions: Array.isArray(res.data.recentInteractions) ? res.data.recentInteractions : [],
      }
    }
  } catch {
    activityError.value = true
  } finally {
    activityLoading.value = false
  }
}

async function loadReducedCategories() {
  try {
    const res = await request.get('/article/reduced-categories', { silent: true })
    reducedIds.value = Array.isArray(res.data) ? res.data : []
  } catch {
    // keep current list
  }
}

async function refreshInterestProfile() {
  if (refreshingProfile.value) return
  refreshingProfile.value = true
  try {
    await request.post('/profile/refresh', {}, { silent: true })
    await loadActivity()
    notifyRecommendationSync()
    ElMessage.success('兴趣画像已重算，首页推荐已同步更新')
  } catch {
    ElMessage.error('重算画像失败，请稍后重试')
  } finally {
    refreshingProfile.value = false
  }
}

async function addReducedChannel() {
  const id = Number(selectedReduceId.value)
  if (!id || reducedBusy.value) return
  reducedBusy.value = true
  try {
    const res = await request.put(`/article/reduced-categories/${id}`)
    reducedIds.value = Array.isArray(res.data) ? res.data : [...new Set([...reducedIds.value, id])]
    selectedReduceId.value = null
    notifyRecommendationSync()
    ElMessage.success(`已减少推荐「${channelNameMap.value[id] || `频道 ${id}`}」`)
  } catch {
    // interceptor handles error
  } finally {
    reducedBusy.value = false
  }
}

async function restoreReducedChannel(id) {
  if (!id || reducedBusy.value) return
  reducedBusy.value = true
  try {
    const res = await request.delete(`/article/reduced-categories/${id}`)
    reducedIds.value = Array.isArray(res.data) ? res.data : reducedIds.value.filter((x) => x !== id)
    notifyRecommendationSync()
    ElMessage.success(`已恢复推荐「${channelNameMap.value[id] || `频道 ${id}`}」`)
  } catch {
    // interceptor handles error
  } finally {
    reducedBusy.value = false
  }
}

function interactionBadge(actionType) {
  if (actionType === 'both') return '已赞·已藏'
  if (actionType === 'collect') return '收藏'
  return '点赞'
}

function formatActiveHours(raw) {
  if (!raw) return ''
  return raw
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean)
    .map((h) => `${h.padStart(2, '0')}:00`)
    .join(' / ')
}

onMounted(() => {
  if (!injectedChannels) {
    listCategories()
      .then((res) => {
        fallbackChannels.value = res.data || []
      })
      .catch(() => {})
  }
  loadActivity()
  loadReducedCategories()
})

// ---- 基本资料与安全设置（保留原有完整能力） ----
const infoForm = reactive({ nickname: '', email: '', avatar: '' })
const pwdForm = reactive({ old_pwd: '', new_pwd: '', re_pwd: '' })

const avatarText = computed(
  () => (infoForm.nickname || userStore.userInfo?.username || 'U').charAt(0).toUpperCase(),
)
const displayName = computed(() => infoForm.nickname || userStore.userInfo?.username || '社区成员')
const hasChanges = computed(
  () => savedInfo.value && Object.keys(infoForm).some((key) => infoForm[key] !== savedInfo.value[key]),
)
const currentAvatarName = computed(
  () =>
    avatarPresets.find((item) => item.src === infoForm.avatar)?.name ||
    (infoForm.avatar ? '自定义头像' : '默认头像'),
)
const additionalAvatarSelected = computed(
  () =>
    avatarPresets.some((item) => item.src === infoForm.avatar) &&
    !featuredAvatars.some((item) => item.src === infoForm.avatar),
)

let filled = false
watch(
  () => userStore.userInfo,
  (info) => {
    if (filled || !info) return
    filled = true
    Object.assign(infoForm, {
      nickname: info.nickname ?? '',
      email: info.email ?? '',
      avatar: info.avatar ?? '',
    })
    savedInfo.value = { ...infoForm }
  },
  { immediate: true },
)

const infoRules = {
  nickname: [
    { required: true, message: '请输入昵称', trigger: 'blur' },
    { pattern: /^\S{1,10}$/, message: '昵称必须是1-10位非空字符', trigger: 'blur' },
  ],
  email: [
    { required: true, message: '请输入邮箱', trigger: 'blur' },
    { type: 'email', message: '邮箱格式不正确', trigger: 'blur' },
  ],
}

function validateRePwd(rule, value, callback) {
  if (value !== pwdForm.new_pwd) {
    callback(new Error('两次输入的密码不一致'))
    return
  }
  callback()
}

function validateNewPwd(rule, value, callback) {
  if (pwdForm.re_pwd) {
    pwdRef.value?.validateField('re_pwd').catch(() => {})
  }
  callback()
}

const pwdRules = {
  old_pwd: [{ required: true, message: '请输入原密码', trigger: 'blur' }],
  new_pwd: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    { pattern: /^\S{6,20}$/, message: '新密码必须是6-20位非空字符', trigger: 'blur' },
    { validator: validateNewPwd, trigger: 'blur' },
  ],
  re_pwd: [
    { required: true, message: '请再次输入新密码', trigger: 'blur' },
    { validator: validateRePwd, trigger: 'blur' },
  ],
}

function beforeAvatarUpload(file) {
  if (busy.value) return false
  if (!/\.(jpe?g|png|gif|webp)$/i.test(file.name)) {
    ElMessage.error('只支持 jpg/png/gif/webp 格式的图片')
    return false
  }
  if (file.size > 2 * 1024 * 1024) {
    ElMessage.error('图片不能超过 2MB')
    return false
  }
  if (!file.size || !/^image\/(jpeg|png|gif|webp)$/i.test(file.type)) {
    ElMessage.error('请选择有效的 jpg/png/gif/webp 图片')
    return false
  }
  return true
}

async function customAvatarUpload({ file }) {
  avatarUploading.value = true
  try {
    const res = await uploadImage(file)
    infoForm.avatar = res.data
    ElMessage.success('头像上传成功，记得点保存')
  } catch {
    // handled by interceptor
  } finally {
    avatarUploading.value = false
  }
}

async function handleSaveInfo() {
  if (busy.value || !hasChanges.value) return
  const valid = await infoRef.value.validate().catch(() => false)
  if (!valid || busy.value) return
  savingInfo.value = true
  try {
    const snapshot = { ...infoForm }
    await updateUserInfo(snapshot)
    savedInfo.value = snapshot
    ElMessage.success('保存成功')
    await userStore.fetchUserInfo()
  } catch {
    // handled by interceptor
  } finally {
    savingInfo.value = false
  }
}

async function handleChangePwd() {
  if (busy.value) return
  const valid = await pwdRef.value.validate().catch(() => false)
  if (!valid || busy.value) return
  savingPwd.value = true
  try {
    await updatePassword({ old_pwd: pwdForm.old_pwd, new_pwd: pwdForm.new_pwd })
    userStore.logout()
    ElMessage.success('密码修改成功，请重新登录')
    router.push('/login')
  } catch {
    // handled by interceptor
  } finally {
    savingPwd.value = false
  }
}

function resetInfo() {
  if (busy.value || !savedInfo.value) return
  Object.assign(infoForm, savedInfo.value)
  infoRef.value?.clearValidate()
}

function selectAvatar(src) {
  if (!busy.value) infoForm.avatar = src
}

function switchSection(section) {
  if (busy.value) return
  if (activeSection.value === 'security' && section !== 'security') {
    Object.assign(pwdForm, { old_pwd: '', new_pwd: '', re_pwd: '' })
  }
  activeSection.value = section
}
</script>

<template>
  <section class="profile-page">
    <header class="profile-page-heading">
      <div>
        <h1>个人中心</h1>
      </div>
      <RouterLink to="/" class="button button-secondary">
        回到社区
        <AppIcon name="arrow" :size="15" />
      </RouterLink>
    </header>

    <div class="settings-layout">
      <!-- 左侧身份卡片与导航 -->
      <aside class="identity-card surface">
        <div class="identity-cover" aria-hidden="true"></div>
        <div class="identity-summary">
          <UserAvatar :size="96" :src="infoForm.avatar || undefined" class="identity-avatar">
            {{ avatarText }}
          </UserAvatar>
          <h2>{{ displayName }}</h2>
          <p>@{{ userStore.userInfo?.username || '—' }}</p>
          <span class="identity-role">
            <span></span>
            {{ userStore.userInfo?.role === 1 ? '管理员' : '社区成员' }}
          </span>
        </div>

        <nav class="settings-nav" aria-label="个人中心导航">
          <button
            type="button"
            :class="{ active: activeSection === 'insights' }"
            :aria-current="activeSection === 'insights' ? 'page' : undefined"
            :disabled="busy"
            @click="switchSection('insights')"
          >
            <Compass :size="18" />
            <span>
              兴趣与足迹
              <small>兴趣权重、少推荐与阅读记录</small>
            </span>
            <AppIcon name="arrow" :size="14" />
          </button>
          <button
            type="button"
            :class="{ active: activeSection === 'profile' }"
            :aria-current="activeSection === 'profile' ? 'page' : undefined"
            :disabled="busy"
            @click="switchSection('profile')"
          >
            <AppIcon name="user" :size="18" />
            <span>
              基本资料
              <small>头像、昵称与邮箱</small>
            </span>
            <AppIcon name="arrow" :size="14" />
          </button>
          <button
            type="button"
            :class="{ active: activeSection === 'security' }"
            :aria-current="activeSection === 'security' ? 'page' : undefined"
            :disabled="busy"
            @click="switchSection('security')"
          >
            <AppIcon name="lock" :size="18" />
            <span>
              账号安全
              <small>管理你的登录密码</small>
            </span>
            <AppIcon name="arrow" :size="14" />
          </button>
        </nav>

        <RouterLink to="/creator" class="identity-creator">
          <AppIcon name="pen" :size="15" />
          去看看我的创作
          <AppIcon name="external" :size="14" />
        </RouterLink>
      </aside>

      <!-- 右侧：区块 1 & 区块 2（兴趣画像与推荐偏好 + 阅读与互动足迹） -->
      <div v-if="activeSection === 'insights'" class="insights-stack">
        <!-- 区块 1：我的兴趣画像与推荐偏好 -->
        <section class="settings-panel surface" aria-labelledby="interest-pref-title">
          <header class="settings-panel-heading">
            <div>
              <h2 id="interest-pref-title">我的兴趣画像与推荐偏好</h2>
              <p>
                近 7 天有效阅读与互动自动计算频道权重；可随时管理已减少推荐的频道，变更立即同步首页。
              </p>
            </div>
            <button
              type="button"
              class="panel-action-btn"
              :disabled="refreshingProfile || activityLoading"
              @click="refreshInterestProfile"
            >
              <RefreshCw :size="14" :class="{ spin: refreshingProfile }" />
              <span>{{ refreshingProfile ? '重算中…' : '重算并同步推荐' }}</span>
            </button>
          </header>

          <div class="insights-body" v-loading="activityLoading">
            <div v-if="activityError" class="inline-empty">
              <span>暂时无法读取兴趣画像与足迹数据。</span>
              <button type="button" class="text-action" @click="loadActivity">重试</button>
            </div>

            <template v-else>
              <div class="interest-meta-row">
                <span class="meta-pill">
                  <Activity :size="13" />
                  有效行为样本：{{ activity.sampleSize }} 次
                </span>
                <span v-if="formatActiveHours(activity.activeHours)" class="meta-pill">
                  <Clock :size="13" />
                  活跃时段：{{ formatActiveHours(activity.activeHours) }}
                </span>
              </div>

              <div v-if="activity.interests.length" class="interest-bars">
                <div
                  v-for="item in activity.interests"
                  :key="item.categoryId"
                  class="interest-bar-row"
                >
                  <span class="interest-name">{{ item.categoryName }}</span>
                  <div class="interest-track" aria-hidden="true">
                    <div
                      class="interest-fill"
                      :style="{ width: Math.min(100, Math.max(4, Number(item.weightPercent || 0))) + '%' }"
                    ></div>
                  </div>
                  <strong class="interest-pct">{{ Number(item.weightPercent || 0).toFixed(1) }}%</strong>
                  <small class="interest-detail">阅读 {{ item.pv }} · 互动 {{ item.actions }}</small>
                </div>
              </div>
              <p v-else class="inline-hint">
                近 7 天暂无足够的有效阅读（停留 ≥ 5 秒）或点赞/收藏记录，目前首页将按多频道探索为你推荐。
              </p>
            </template>

            <!-- 少推荐长期管理 -->
            <div class="reduced-manager">
              <div class="reduced-head">
                <div class="reduced-title">
                  <SlidersHorizontal :size="15" />
                  <h3>已减少推荐的频道</h3>
                  <span class="count-badge">{{ reducedIds.length }}</span>
                </div>
                <div class="reduced-add">
                  <el-select
                    v-model="selectedReduceId"
                    size="small"
                    placeholder="选择频道添加少推荐"
                    :disabled="reducedBusy || !availableToReduce.length"
                    class="reduced-select"
                  >
                    <el-option
                      v-for="ch in availableToReduce"
                      :key="ch.id"
                      :label="ch.categoryName"
                      :value="ch.id"
                    />
                  </el-select>
                  <button
                    type="button"
                    class="panel-action-btn compact"
                    :disabled="!selectedReduceId || reducedBusy"
                    @click="addReducedChannel"
                  >
                    添加少推荐
                  </button>
                </div>
              </div>

              <div v-if="reducedIds.length" class="reduced-chips">
                <div v-for="id in reducedIds" :key="id" class="reduced-chip">
                  <span>{{ channelNameMap[id] || `频道 #${id}` }}</span>
                  <button
                    type="button"
                    class="restore-btn"
                    :disabled="reducedBusy"
                    @click="restoreReducedChannel(id)"
                  >
                    <RotateCcw :size="12" />
                    恢复推荐
                  </button>
                </div>
              </div>
              <p v-else class="inline-hint compact">
                当前没有减少推荐的频道；如需屏蔽某类内容，可从右侧下拉框主动添加。
              </p>
            </div>
          </div>
        </section>

        <!-- 区块 2：我的阅读与互动足迹 -->
        <section class="settings-panel surface" aria-labelledby="activity-footprint-title">
          <header class="settings-panel-heading">
            <div>
              <h2 id="activity-footprint-title">我的阅读与互动足迹</h2>
              <p>汇总你在社区中的阅读与互动统计，点击近期记录可快速回到原文继续阅读。</p>
            </div>
          </header>

          <div class="insights-body">
            <div class="kpi-grid">
              <div v-for="kpi in kpiCards" :key="kpi.key" class="kpi-card">
                <div class="kpi-icon">
                  <component :is="kpi.icon" :size="16" />
                </div>
                <strong class="kpi-value">{{ kpi.value }}</strong>
                <span class="kpi-label">{{ kpi.label }}</span>
              </div>
            </div>

            <div class="footprint-columns">
              <div class="footprint-box">
                <div class="footprint-head">
                  <h3>近期浏览</h3>
                  <span>最近 {{ activity.recentBrowses.length }} 篇</span>
                </div>
                <div v-if="activity.recentBrowses.length" class="footprint-list">
                  <RouterLink
                    v-for="item in activity.recentBrowses"
                    :key="'b-' + item.id"
                    :to="`/read/${item.id}`"
                    class="footprint-item"
                  >
                    <span class="footprint-title">{{ item.title }}</span>
                    <span class="footprint-meta">
                      <span class="mini-channel">{{ item.channel || '综合' }}</span>
                      <span>{{ formatTime(item.time) }}</span>
                    </span>
                  </RouterLink>
                </div>
                <p v-else class="inline-hint compact">暂无已发布文章的浏览记录。</p>
              </div>

              <div class="footprint-box">
                <div class="footprint-head">
                  <h3>近期点赞与收藏</h3>
                  <span>最近 {{ activity.recentInteractions.length }} 篇</span>
                </div>
                <div v-if="activity.recentInteractions.length" class="footprint-list">
                  <RouterLink
                    v-for="item in activity.recentInteractions"
                    :key="'i-' + item.id"
                    :to="`/read/${item.id}`"
                    class="footprint-item"
                  >
                    <span class="footprint-title">{{ item.title }}</span>
                    <span class="footprint-meta">
                      <span class="mini-action" :class="item.actionType">
                        {{ interactionBadge(item.actionType) }}
                      </span>
                      <span class="mini-channel">{{ item.channel || '综合' }}</span>
                      <span>{{ formatTime(item.time) }}</span>
                    </span>
                  </RouterLink>
                </div>
                <p v-else class="inline-hint compact">暂无点赞或收藏记录。</p>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- 右侧：基本资料设置面板 -->
      <section
        v-else-if="activeSection === 'profile'"
        class="settings-panel surface"
        aria-labelledby="profile-section-title"
      >
        <header class="settings-panel-heading">
          <div>
            <h2 id="profile-section-title">基本资料</h2>
            <p>这些信息将组成你在社区里的个人名片。</p>
          </div>
          <span class="sync-status" :class="{ pending: hasChanges }">
            <span></span>
            {{ hasChanges ? '有未保存的修改' : '资料已同步' }}
          </span>
        </header>

        <el-form
          ref="infoRef"
          :model="infoForm"
          :rules="infoRules"
          label-position="top"
          :disabled="busy"
          @submit.prevent="handleSaveInfo"
        >
          <section class="avatar-studio" aria-labelledby="avatar-studio-title">
            <div class="avatar-preview">
              <div class="avatar-preview-content">
                <UserAvatar :size="112" :src="infoForm.avatar || undefined">
                  {{ avatarText }}
                </UserAvatar>
                <strong>{{ currentAvatarName }}</strong>
                <span>头像预览</span>
                <button
                  v-if="infoForm.avatar"
                  class="text-action"
                  type="button"
                  :disabled="busy"
                  @click="selectAvatar('')"
                >
                  恢复默认
                </button>
              </div>
            </div>

            <div class="avatar-choices">
              <div class="avatar-studio-heading">
                <h3 id="avatar-studio-title">选个新形象</h3>
                <p>喜欢哪一个？也可以上传自己的照片。</p>
              </div>
              <div class="avatar-preset-list">
                <button
                  v-for="preset in featuredAvatars"
                  :key="preset.src"
                  type="button"
                  class="avatar-preset"
                  :class="{ selected: infoForm.avatar === preset.src }"
                  :aria-label="`选择${preset.name}头像`"
                  :aria-pressed="infoForm.avatar === preset.src"
                  :disabled="busy"
                  @click="selectAvatar(preset.src)"
                >
                  <span class="preset-art">
                    <img :src="preset.src" :alt="preset.name" width="104" height="104" />
                    <span v-if="infoForm.avatar === preset.src" class="preset-check">
                      <AppIcon name="check" :size="12" />
                    </span>
                  </span>
                  <span>{{ preset.name }}</span>
                </button>

                <button
                  class="avatar-preset avatar-more"
                  type="button"
                  :class="{ selected: additionalAvatarSelected }"
                  aria-haspopup="dialog"
                  :aria-expanded="galleryOpen"
                  :aria-label="`查看更多预设头像，共 ${avatarPresets.length} 款`"
                  :disabled="busy"
                  @click="galleryOpen = true"
                >
                  <span class="more-tile-art">
                    <AppIcon name="grid" :size="24" />
                    <span>查看更多</span>
                    <span v-if="additionalAvatarSelected" class="preset-check">
                      <AppIcon name="check" :size="12" />
                    </span>
                  </span>
                  <span>
                    {{ additionalAvatarSelected ? currentAvatarName : `${avatarPresets.length} 款预设` }}
                  </span>
                </button>

                <el-upload
                  class="avatar-upload"
                  :show-file-list="false"
                  :before-upload="beforeAvatarUpload"
                  :http-request="customAvatarUpload"
                  :disabled="busy"
                  accept=".jpg,.jpeg,.png,.gif,.webp"
                >
                  <span class="upload-tile" :aria-busy="avatarUploading">
                    <span class="upload-tile-art">
                      <AppIcon :name="avatarUploading ? 'refresh' : 'upload'" :size="24" />
                      <span>{{ avatarUploading ? '上传中…' : '上传图片' }}</span>
                    </span>
                    <span>不超过 2 MB</span>
                  </span>
                </el-upload>
              </div>
            </div>
          </section>

          <div class="profile-fields">
            <div class="account-detail">
              <span>登录账号</span>
              <strong>{{ userStore.userInfo?.username }}</strong>
              <span class="account-readonly">
                <AppIcon name="lock" :size="12" />
                注册后不可修改
              </span>
            </div>

            <div class="profile-field-grid">
              <el-form-item label="社区昵称" prop="nickname">
                <el-input
                  v-model="infoForm.nickname"
                  aria-label="社区昵称"
                  maxlength="10"
                  show-word-limit
                  placeholder="想让大家怎么称呼你？"
                  autocomplete="nickname"
                />
                <span class="field-note">1–10 个字符，不含空格</span>
              </el-form-item>

              <el-form-item label="联系邮箱" prop="email">
                <el-input
                  v-model="infoForm.email"
                  aria-label="联系邮箱"
                  type="email"
                  placeholder="填写你的邮箱"
                  autocomplete="email"
                />
              </el-form-item>
            </div>
          </div>

          <footer class="settings-savebar">
            <span>
              <AppIcon name="shield" :size="15" />
              选择或上传后，保存才会生效
            </span>
            <div>
              <button
                class="button button-secondary"
                type="button"
                :disabled="busy || !hasChanges"
                @click="resetInfo"
              >
                撤销修改
              </button>
              <el-button
                type="primary"
                native-type="submit"
                :loading="savingInfo"
                :disabled="avatarUploading || !hasChanges"
              >
                保存修改
                <AppIcon name="arrow" :size="15" />
              </el-button>
            </div>
          </footer>
        </el-form>
      </section>

      <!-- 账号安全设置面板 -->
      <section
        v-else
        class="settings-panel security-panel surface"
        aria-labelledby="security-section-title"
      >
        <header class="settings-panel-heading">
          <div>
            <h2 id="security-section-title">账号安全</h2>
            <p>定期更新密码，让你的创作和账号更安心。</p>
          </div>
          <span class="security-symbol">
            <AppIcon name="shield" :size="22" />
          </span>
        </header>

        <div class="security-content">
          <div class="security-notice">
            <AppIcon name="lock" :size="20" />
            <div>
              <strong>更新登录密码</strong>
              <p>修改成功后，需要使用新密码重新登录。</p>
            </div>
          </div>

          <el-form
            ref="pwdRef"
            :model="pwdForm"
            :rules="pwdRules"
            label-position="top"
            :disabled="savingPwd"
            @submit.prevent="handleChangePwd"
          >
            <el-form-item label="当前密码" prop="old_pwd">
              <el-input
                v-model="pwdForm.old_pwd"
                aria-label="当前密码"
                type="password"
                show-password
                placeholder="输入当前登录密码"
                autocomplete="current-password"
              />
            </el-form-item>

            <div class="password-field-grid">
              <el-form-item label="新密码" prop="new_pwd">
                <el-input
                  v-model="pwdForm.new_pwd"
                  aria-label="新密码"
                  type="password"
                  show-password
                  placeholder="6–20 位，不含空格"
                  autocomplete="new-password"
                />
              </el-form-item>

              <el-form-item label="确认新密码" prop="re_pwd">
                <el-input
                  v-model="pwdForm.re_pwd"
                  aria-label="确认新密码"
                  type="password"
                  show-password
                  placeholder="再次输入新密码"
                  autocomplete="new-password"
                />
              </el-form-item>
            </div>

            <div class="password-guidance">
              <span></span>
              建议使用字母、数字和符号的组合。
            </div>

            <footer class="security-savebar">
              <el-button type="primary" native-type="submit" :loading="savingPwd">
                更新密码
                <AppIcon name="arrow" :size="15" />
              </el-button>
            </footer>
          </el-form>
        </div>
      </section>
    </div>
  </section>

  <PresetAvatarDialog
    v-model="galleryOpen"
    :current="infoForm.avatar"
    :busy="busy"
    @select="selectAvatar"
  />
</template>

<style scoped>
.profile-page {
  max-width: 1180px;
  margin: auto;
}

.profile-page-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 20px;
}

.profile-page-heading h1 {
  font-size: 26px;
  letter-spacing: -0.02em;
  font-weight: 800;
  margin: 4px 0;
  line-height: 1.3;
  color: var(--ink);
}

.settings-layout {
  display: grid;
  grid-template-columns: 264px minmax(0, 1fr);
  gap: 22px;
  align-items: start;
}

.identity-card {
  overflow: hidden;
  border-radius: 18px;
}

.identity-cover {
  height: 84px;
  background: radial-gradient(ellipse at 80% 10%, #74d0ff88, transparent 55%),
    linear-gradient(120deg, #122a57, #1b64dc 65%, #328eff);
  position: relative;
  overflow: hidden;
}

.identity-summary {
  text-align: center;
  padding: 0 20px 20px;
  position: relative;
}

.identity-avatar {
  border: 4px solid var(--surface);
  box-sizing: content-box;
  margin-top: -42px;
  box-shadow: var(--shadow-sm);
}

.identity-summary h2 {
  font-size: 19px;
  font-weight: 800;
  margin: 10px 0 3px;
  overflow-wrap: anywhere;
  line-height: 1.35;
  color: var(--ink);
}

.identity-summary > p {
  font-size: 12px;
  color: var(--muted);
  margin: 0 0 12px;
}

.identity-role {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 700;
  color: var(--accent);
  background: var(--accent-soft);
  border: 1px solid var(--accent-ring);
  padding: 4px 12px;
  border-radius: 999px;
}

.identity-role > span {
  width: 6px;
  height: 6px;
  background: var(--accent);
  border-radius: 50%;
}

.settings-nav {
  display: grid;
  gap: 6px;
  padding: 14px 12px;
  border-top: 1px solid var(--border);
}

.settings-nav > button {
  display: flex;
  align-items: center;
  gap: 11px;
  text-align: left;
  padding: 11px 13px;
  border: 1px solid transparent;
  border-radius: 12px;
  background: transparent;
  color: var(--sub);
  width: 100%;
  cursor: pointer;
  transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease;
}

.settings-nav > button:hover {
  background: var(--surface-subtle);
  color: var(--ink);
}

.settings-nav > button.active {
  color: var(--accent);
  background: var(--accent-soft);
  border-color: var(--accent-ring);
}

.settings-nav > button.active small {
  color: var(--sub);
}

.settings-nav > button > span {
  flex: 1;
  font-size: 13.5px;
  font-weight: 700;
}

.settings-nav small {
  display: block;
  font-size: 11px;
  font-weight: 400;
  color: var(--muted);
  margin-top: 2px;
}

.identity-creator {
  display: flex;
  align-items: center;
  gap: 8px;
  text-decoration: none;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--sub);
  padding: 14px 20px;
  border-top: 1px solid var(--border);
  transition: color 0.16s ease, background 0.16s ease;
}

.identity-creator > svg:last-child {
  margin-left: auto;
}

.identity-creator:hover {
  color: var(--accent);
  background: var(--surface-subtle);
}

/* 右侧工作区 */
.insights-stack {
  display: grid;
  gap: 18px;
  min-width: 0;
}

.settings-panel {
  border-radius: 18px;
  overflow: hidden;
  min-width: 0;
}

.settings-panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 18px 24px;
  border-bottom: 1px solid var(--border);
}

.settings-panel-heading h2 {
  font-size: 17px;
  font-weight: 750;
  margin: 0 0 4px;
  letter-spacing: -0.01em;
  color: var(--ink);
}

.settings-panel-heading p {
  font-size: 12.5px;
  color: var(--muted);
  margin: 0;
}

.panel-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 13px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-subtle);
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.panel-action-btn:hover:not(:disabled) {
  border-color: var(--accent-ring);
  background: var(--accent-soft);
  color: var(--accent);
}

.panel-action-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.panel-action-btn.compact {
  height: 32px;
  padding: 0 12px;
  font-size: 12px;
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.insights-body {
  padding: 20px 24px 22px;
  display: grid;
  gap: 18px;
}

.interest-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.meta-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  color: var(--sub);
  font-size: 12px;
  font-weight: 550;
}

.interest-bars {
  display: grid;
  gap: 11px;
}

.interest-bar-row {
  display: grid;
  grid-template-columns: 92px minmax(0, 1fr) 54px 118px;
  align-items: center;
  gap: 12px;
  font-size: 13px;
}

.interest-name {
  font-weight: 650;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.interest-track {
  height: 8px;
  border-radius: 999px;
  background: var(--surface-subtle);
  overflow: hidden;
  border: 1px solid var(--border);
}

.interest-fill {
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--accent) 72%, #60a5fa));
  transition: width 0.25s ease;
}

.interest-pct {
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  color: var(--ink);
}

.interest-detail {
  text-align: right;
  font-size: 11.5px;
  color: var(--muted);
  white-space: nowrap;
}

.inline-hint {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--muted);
}

.inline-hint.compact {
  font-size: 12.5px;
}

.inline-empty {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--muted);
}

/* 少推荐长期管理 */
.reduced-manager {
  padding-top: 16px;
  border-top: 1px solid var(--border);
  display: grid;
  gap: 12px;
}

.reduced-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}

.reduced-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--ink);
}

.reduced-title h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}

.count-badge {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  color: var(--muted);
  font-size: 11px;
  font-weight: 700;
}

.reduced-add {
  display: flex;
  align-items: center;
  gap: 8px;
}

.reduced-select {
  width: 176px;
}

.reduced-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.reduced-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px 5px 12px;
  border-radius: 999px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink);
}

.restore-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--accent-ring);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 650;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.restore-btn:hover:not(:disabled) {
  background: var(--accent);
  color: #ffffff;
}

/* KPI 与足迹列表 */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
}

.kpi-card {
  padding: 14px 12px;
  border-radius: 13px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.kpi-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--accent);
  display: grid;
  place-items: center;
}

.kpi-value {
  font-size: 22px;
  font-weight: 800;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

.kpi-label {
  font-size: 11.5px;
  color: var(--muted);
  font-weight: 550;
}

.footprint-columns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.footprint-box {
  padding: 14px 16px;
  border-radius: 14px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  display: grid;
  align-content: start;
  gap: 10px;
  min-width: 0;
}

.footprint-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}

.footprint-head h3 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}

.footprint-head span {
  font-size: 11.5px;
  color: var(--muted);
}

.footprint-list {
  display: grid;
  gap: 6px;
}

.footprint-item {
  display: grid;
  gap: 4px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--surface);
  border: 1px solid var(--border);
  text-decoration: none;
  color: inherit;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.footprint-item:hover {
  border-color: var(--accent-ring);
  background: var(--surface-hover);
}

.footprint-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.footprint-item:hover .footprint-title {
  color: var(--accent);
}

.footprint-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--muted);
}

.mini-channel {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--surface-subtle);
  border: 1px solid var(--border);
  color: var(--sub);
  font-weight: 600;
}

.mini-action {
  padding: 1px 7px;
  border-radius: 999px;
  font-weight: 650;
  background: var(--accent-soft);
  color: var(--accent);
}

.mini-action.collect {
  background: rgba(217, 119, 6, 0.12);
  color: #b45309;
}

:global(.boom-dark) .mini-action.collect {
  background: rgba(251, 191, 36, 0.16);
  color: #fcd34d;
}

.mini-action.both {
  background: rgba(5, 150, 105, 0.12);
  color: #047857;
}

:global(.boom-dark) .mini-action.both {
  background: rgba(52, 211, 153, 0.16);
  color: #6ee7b7;
}

/* 原有基本资料与安全面板（统一日夜主题令牌） */
.sync-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  font-size: 11px;
  font-weight: 600;
  padding: 5px 11px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.12);
  color: var(--success);
}

.sync-status > span {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--success);
}

.sync-status.pending {
  background: rgba(245, 158, 11, 0.14);
  color: #d97706;
}

.sync-status.pending > span {
  background: #f59e0b;
}

.avatar-studio {
  display: flex;
  gap: 26px;
  padding: 20px 24px;
  background: var(--surface-subtle);
}

.avatar-preview {
  flex: 0 0 156px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-right: 1px solid var(--border);
  padding-right: 24px;
}

.avatar-preview-content {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.avatar-preview-content > .el-avatar {
  box-shadow: 0 0 0 4px var(--surface), var(--shadow-sm);
  font-size: 30px;
}

.avatar-preview-content > strong {
  font-weight: 700;
  font-size: 12px;
  margin-top: 12px;
  color: var(--ink);
}

.avatar-preview-content > span:not(.el-avatar) {
  font-size: 10.5px;
  color: var(--muted);
  margin-top: 2px;
}

.avatar-preview-content > .text-action {
  font-size: 11px;
  margin-top: 7px;
}

.avatar-choices {
  flex: 1;
  min-width: 0;
}

.avatar-studio-heading h3 {
  font-size: 14px;
  font-weight: 700;
  margin: 0 0 3px;
  color: var(--ink);
}

.avatar-studio-heading p {
  font-size: 12px;
  color: var(--muted);
  margin: 0 0 14px;
}

.avatar-preset-list {
  display: flex;
  gap: 16px;
  align-items: flex-start;
  flex-wrap: wrap;
}

.avatar-preset {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  border: 0;
  padding: 0;
  background: transparent;
  font-size: 11px;
  font-weight: 500;
  color: var(--muted);
  cursor: pointer;
}

.preset-art {
  display: block;
  width: 96px;
  height: 96px;
  position: relative;
  border-radius: 16px;
  box-shadow: 0 0 0 1px var(--border);
  transition: box-shadow 0.18s ease, transform 0.18s ease;
}

.preset-art > img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 16px;
  object-fit: cover;
}

.avatar-preset:hover .preset-art {
  transform: translateY(-2px);
  box-shadow: 0 0 0 2px var(--accent);
}

.avatar-preset.selected {
  color: var(--accent);
  font-weight: 700;
}

.avatar-preset.selected .preset-art {
  box-shadow: 0 0 0 3px var(--surface), 0 0 0 5px var(--accent);
}

.preset-check {
  position: absolute;
  right: -5px;
  bottom: -5px;
  background: var(--accent);
  color: #ffffff;
  border: 2px solid var(--surface);
  border-radius: 50%;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
}

.more-tile-art {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 7px;
  width: 96px;
  height: 96px;
  position: relative;
  border: 1px solid var(--accent-ring);
  border-radius: 16px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11px;
  font-weight: 600;
  transition: all 0.18s ease;
}

.upload-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  background: none;
  border: 0;
  padding: 0;
  font-size: 11px;
  color: var(--muted);
}

.upload-tile-art {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 6px;
  width: 96px;
  height: 96px;
  border: 1.5px dashed var(--line-strong);
  background: var(--surface);
  border-radius: 16px;
  color: var(--sub);
  font-size: 11px;
  font-weight: 600;
  transition: all 0.18s ease;
}

.upload-tile:hover .upload-tile-art {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}

.profile-fields {
  padding: 0 24px 10px;
}

.account-detail {
  display: flex;
  align-items: center;
  gap: 13px;
  padding: 14px 0;
  border-top: 1px solid var(--border);
  font-size: 12px;
  color: var(--muted);
}

.account-detail > strong {
  font-weight: 700;
  color: var(--ink);
}

.account-readonly {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: auto;
  font-size: 11px;
}

.profile-field-grid,
.password-field-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
}

.settings-panel :deep(.el-form-item__label) {
  font-size: 12.5px;
  font-weight: 700;
  padding-bottom: 6px;
  line-height: 1.6;
  margin: 0;
  color: var(--ink);
}

.settings-panel :deep(.el-input__wrapper) {
  min-height: 42px;
  background: var(--surface);
  border-radius: 10px;
  box-shadow: 0 0 0 1px var(--line-strong) inset;
  padding: 0 14px;
}

.settings-panel :deep(.el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 1.5px var(--accent) inset, 0 0 0 3px var(--accent-soft);
}

.settings-panel :deep(.el-input__inner) {
  font-size: 13px;
  color: var(--ink);
}

.field-note {
  font-size: 11px;
  color: var(--muted);
  line-height: 1.8;
  margin-top: 6px;
}

.settings-savebar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 15px;
  border-top: 1px solid var(--border);
  padding: 14px 24px;
  background: var(--surface-subtle);
}

.settings-savebar > span {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--muted);
}

.settings-savebar > div {
  display: flex;
  align-items: center;
  gap: 10px;
}

.security-symbol {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  background: var(--accent-soft);
  border-radius: 12px;
  color: var(--accent);
}

.security-content {
  padding: 22px 24px 24px;
}

.security-notice {
  display: flex;
  gap: 12px;
  align-items: center;
  background: var(--accent-soft);
  border: 1px solid var(--accent-ring);
  border-radius: 12px;
  padding: 14px 16px;
  margin-bottom: 22px;
  color: var(--accent);
}

.security-notice strong {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
}

.security-notice p {
  font-size: 12px;
  color: var(--muted);
  margin: 3px 0 0;
}

.password-guidance {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--muted);
  margin-top: 4px;
}

.password-guidance > span {
  width: 5px;
  height: 5px;
  background: var(--accent);
  border-radius: 50%;
}

.security-savebar {
  display: flex;
  justify-content: flex-end;
  border-top: 1px solid var(--border);
  padding-top: 18px;
  margin-top: 22px;
}

@media (max-width: 1020px) {
  .settings-layout {
    grid-template-columns: 1fr;
  }
  .kpi-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .footprint-columns {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .interest-bar-row {
    grid-template-columns: 76px minmax(0, 1fr) 48px;
  }
  .interest-detail {
    grid-column: 1 / -1;
    text-align: left;
  }
  .kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .profile-field-grid,
  .password-field-grid {
    grid-template-columns: 1fr;
  }
}
</style>
