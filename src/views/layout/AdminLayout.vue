<script setup>
import { useUserStore } from '@/stores/user'
import { useRoute, useRouter } from 'vue-router'
import { night } from '@/composables/useGlass'
import { Sun, Moon } from '@lucide/vue'
import BrandMark from '@/components/BrandMark.vue'
import AppIcon from '@/components/AppIcon.vue'
const route = useRoute()
const user = useUserStore()
const router = useRouter()
async function signOut() {
  try {
    await user.logoutRemotely()
    router.replace('/login')
  } catch { /* Request interceptor displays revocation errors. */ }
}
</script>
<template><div class="admin-app"><aside class="admin-sidebar glass"><BrandMark /><span class="section-label">管理工作台</span><RouterLink to="/admin/articles?compose=1" active-class="compose-link" exact-active-class="compose-link"><AppIcon name="pen" :size="18" />写文章</RouterLink><RouterLink to="/admin/articles" :class="{ active: route.name === 'admin-articles' }"><AppIcon name="grid" :size="18" />内容管理</RouterLink><RouterLink to="/admin/categories" :class="{ active: route.name === 'admin-categories' }"><AppIcon name="grid" :size="18" />频道管理</RouterLink><RouterLink to="/admin/feeds" :class="{ active: route.name === 'admin-feeds' }"><AppIcon name="refresh" :size="18" />资讯采编</RouterLink><RouterLink to="/admin/lab" :class="{ active: route.name === 'admin-lab' }"><AppIcon name="chart" :size="18" />实验中心与检索分析</RouterLink><RouterLink to="/admin/settings" :class="{ active: route.name === 'admin-settings' }"><AppIcon name="shield" :size="18" />功能开关</RouterLink><RouterLink to="/" class="admin-return"><AppIcon name="back" :size="18" />返回社区</RouterLink></aside><main class="admin-main"><header class="admin-heading glass"><span class="admin-role"><AppIcon name="shield" :size="15" />{{ user.userInfo?.nickname || user.userInfo?.username }}</span><button type="button" class="admin-theme" @click="night=!night" :aria-label="night?'日间模式':'夜间模式'"><Sun v-if="night" :size="18"/><Moon v-else :size="18"/></button><button type="button" class="button button-secondary" @click="signOut">退出后台账号</button></header><RouterView :key="route.name" /></main></div></template>
