import request from '@/utils/request'

export const listDigests = (params = { periodType: 'all', limit: 20 }) =>
  request.get('/digest/list', { params })

export const getDigestDetail = (id) => request.get(`/digest/${id}`)

export const getLatestDigest = (params = { periodType: 'all' }) =>
  request.get('/digest/latest', { params })

export const generateDigest = (data) =>
  request.post('/admin/digest/generate', data, { timeout: 35000 })
