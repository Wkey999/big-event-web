import { ref, watch } from 'vue'

const key = 'boom:theme'
export const night = ref(localStorage.getItem(key) !== 'light')
export const backdrop = ref('/editorial/mountain.jpg')
watch(night, value => {
  document.documentElement.classList.toggle('boom-dark', value)
  document.documentElement.classList.toggle('dark', value)
  localStorage.setItem(key, value ? 'dark' : 'light')
}, { immediate: true })
window.addEventListener('storage', event => {
  if (event.key === key) night.value = event.newValue === 'dark'
})

export const channelsKey = Symbol('channels')
export const channelImages = {
  旅行:'travel', 游戏:'game', 摄影:'camera', 数码:'headphones', 音乐:'live', 生活:'coffee', 汽车:'car', 自然:'field', 科学:'sky',
}
export const shelves = { popular: '热门', following: '关注', saved: '收藏', history: '历史' }
export const toHome = (mode, category) => ({
  name:'home', query:{ mode:mode === 'recommend' ? undefined : mode, category:category || undefined },
})
