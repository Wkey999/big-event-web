import request from '@/utils/request'
export const updateSourceSummary = (id, previous, summary) =>
  request.put(`/admin/article/${id}/source-summary`, { previous, summary })
export const listAdminArticles = (params) => request.get('/admin/article/list', { params })
export const getAdminArticle = (id) => request.get(`/admin/article/${id}`)
export const updateAdminArticle = (id, data) => request.put(`/admin/article/${id}`, data)
export const deleteAdminArticle = (id) => request.delete(`/admin/article/${id}`)

// 功能开关：enabled=true/false 显式覆盖，null 表示恢复“跟随配置文件”
export const getDocumentAssistantSetting = () => request.get('/admin/settings/document-assistant')
export const updateDocumentAssistantSetting = (enabled) =>
  request.put('/admin/settings/document-assistant', { enabled })

// 实验中心与检索日志分析
export const getAdminSearchStats = (days = 7) =>
  request.get('/admin/stats/search', { params: { days } })
export const getAdminLabBenchmarks = () =>
  request.get('/admin/lab/benchmarks', { timeout: 15000 })
