<script setup>
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AuthShell from '@/components/AuthShell.vue'
import { ElMessage } from 'element-plus'
import { useUserStore } from '@/stores/user'

const router = useRouter()
const route = useRoute()
const userStore = useUserStore()
const sandbox = import.meta.env.VITE_BOOM_SANDBOX === 'true'

const formRef = ref()
const loading = ref(false)
const form = reactive({
  username: sandbox ? 'boomstudent' : '',
  password: sandbox ? 'BoomLocal2026' : '',
})
const student = { ...form }
const adminMode = ref(false)
function chooseLogin(admin) {
  adminMode.value = admin
  Object.assign(form, admin ? { username: 'boomadmin', password: '' } : student)
  formRef.value?.clearValidate()
}
if (sandbox && /^\/admin(\/|$)/.test(String(route.query.redirect || ''))) chooseLogin(true)
const rules = {
  username: [{ required: true, message: '请输入用户名', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
}

async function handleLogin() {
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return
  loading.value = true
  try {
    await userStore.login(form.username, form.password)
    ElMessage.success('登录成功')
    const target = route.query.redirect
    const adminTarget = typeof target === 'string' && /^\/admin(\/|$)/.test(target)
    let redirect = target
    if (sandbox && adminMode.value && !adminTarget) redirect = '/admin/articles'
    if (sandbox && !adminMode.value && adminTarget) redirect = '/'
    router.replace(typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//') && !/^\/(login|register)(?:[/?#]|$)/.test(redirect) ? redirect : '/')
  } catch {
    // 业务错误提示已由 axios 响应拦截器统一弹出
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <AuthShell>
      <span class="eyebrow">WELCOME BACK</span>
      <h2 class="login-title">欢迎登录 BOOM</h2>
      <div v-if="sandbox" class="entry-picker">
        <button type="button" :aria-pressed="!adminMode" :disabled="loading" @click="chooseLogin(false)">社区体验</button>
        <button type="button" :aria-pressed="adminMode" :disabled="loading" @click="chooseLogin(true)">管理后台</button>
      </div>
      <p v-if="sandbox" class="auth-description">{{ adminMode ? '请输入本机管理员密码。' : '已填入本机演示账号，可直接登录。' }}</p>
      <p v-else class="auth-description">登录后返回目标页面，伙伴由你主动开启。</p>
      <el-form ref="formRef" :model="form" :rules="rules" @submit.prevent>
        <el-form-item prop="username">
          <el-input v-model="form.username" aria-label="用户名" autocomplete="username" placeholder="用户名" size="large" />
        </el-form-item>
        <el-form-item prop="password">
          <el-input
            v-model="form.password"
            type="password"
            aria-label="密码"
            autocomplete="current-password"
            placeholder="密码"
            size="large"
            show-password
            @keyup.enter="handleLogin"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" size="large" class="login-btn" :loading="loading" @click="handleLogin">
            登录
          </el-button>
        </el-form-item>
      </el-form>
      <div class="login-footer">
        还没有账号？
        <router-link to="/register">立即注册</router-link>
      </div>
  </AuthShell>
</template>

<style scoped>
.entry-picker {display:flex;gap:4px;padding:4px;margin:18px 0 10px;background:var(--line);border-radius:15px}
.entry-picker button {flex:1;border:0;border-radius:12px;cursor:pointer;padding:10px;background:transparent;color:var(--ink);font:inherit}
.entry-picker button[aria-pressed=true] {background:#1563dc;color:white}
.login-btn,.register-btn{width:100%}.login-footer,.register-footer{text-align:center;color:var(--muted)}.login-footer a,.register-footer a{color:var(--brand);text-decoration:none}.login-footer a:hover,.register-footer a:hover{text-decoration:underline}</style>
