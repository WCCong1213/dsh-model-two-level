/**
 * Host half of dsh-model-two-level.
 *
 * The client module owns the dropdown; this half exists so the two-level seat
 * can be verified without browser control:
 *
 *   GET  /dsh-model-two-level/status — version plus what the browser half reported
 *   POST /dsh-model-two-level/alive  — the browser half's mount / registration ping
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const inject = ['webServer']

const VERSION = '0.2.0'
const ROUTE_ROOT = '/dsh-model-two-level'
const DESKTOP_ORIGIN = 'dsh-app://app'
const BODY_MAX_BYTES = 16 * 1024
const BALANCE_TTL_MS = 60 * 1000
const DEEPSEEK_BALANCE_URL = 'https://api.deepseek.com/user/balance'

let balanceCache = null // { at, value }

/** 从环境变量或 ~/.dsh/.credentials.yaml 的 refs 段读 DeepSeek API key。 */
function readDeepseekKey() {
  const fromEnv = process.env.DEEPSEEK_API_KEY
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') return fromEnv.trim()
  try {
    const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const text = fs.readFileSync(path.join(home, '.credentials.yaml'), 'utf8').replace(/^\uFEFF/, '')
    const match = /^\s*DEEPSEEK_API_KEY:\s*([^\s#]+)/m.exec(text)
    if (match) return match[1].trim().replace(/^['"]|['"]$/g, '')
  } catch { /* 没有凭据文件就当作未配置 */ }
  return ''
}

/**
 * DeepSeek 官方 API 余额（/user/balance）。
 * 只回传脱敏后的数字，绝不回传 API key；结果缓存 60 秒。
 */
async function readDeepseekBalance() {
  const now = Date.now()
  if (balanceCache !== null && now - balanceCache.at < BALANCE_TTL_MS) return balanceCache.value
  const key = readDeepseekKey()
  if (key === '') {
    balanceCache = { at: now, value: { ok: false, code: 'no-api-key' } }
    return balanceCache.value
  }
  try {
    const response = await fetch(DEEPSEEK_BALANCE_URL, {
      headers: { authorization: 'Bearer ' + key, accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      balanceCache = { at: now, value: { ok: false, code: 'http-' + response.status } }
      return balanceCache.value
    }
    const info = Array.isArray(body.balance_infos) ? body.balance_infos[0] : undefined
    const value = info === undefined
      ? { ok: false, code: 'no-balance-info' }
      : {
        ok: true,
        balance: {
          available: body.is_available === true,
          currency: typeof info.currency === 'string' ? info.currency : '',
          total: String(info.total_balance ?? ''),
          granted: String(info.granted_balance ?? ''),
          toppedUp: String(info.topped_up_balance ?? ''),
        },
      }
    balanceCache = { at: now, value }
    return value
  } catch (error) {
    balanceCache = { at: now, value: { ok: false, code: 'network', detail: String(error?.message ?? error).slice(0, 200) } }
    return balanceCache.value
  }
}

const state = {
  alive: { lastPing: 0, count: 0, version: '', slotRegistered: null, priority: null, error: null },
}

function json(res, status, payload, origin) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  if (origin !== undefined) {
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('vary', 'origin')
  }
  res.end(JSON.stringify(payload))
}

function header(headers, name) {
  const value = headers[name]
  return Array.isArray(value) ? value[0] : value
}

function readBody(req) {
  return new Promise(resolve => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size <= BODY_MAX_BYTES) chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', () => resolve(''))
  })
}

export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_ROOT,
    handler: async (req, res) => {
      const origin = header(req.headers, 'origin')
      const allowedOrigin = origin === DESKTOP_ORIGIN || origin === undefined ? origin : undefined
      if (origin !== undefined && allowedOrigin === undefined) {
        json(res, 403, { ok: false, code: 'forbidden' }, undefined)
        return
      }
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
        res.setHeader('access-control-allow-headers', 'content-type')
        if (allowedOrigin !== undefined) res.setHeader('access-control-allow-origin', allowedOrigin)
        res.end()
        return
      }
      const path = (req.url ?? '/').split('?')[0]
      const action = path.slice(ROUTE_ROOT.length).replace(/\/+$/, '')

      if (action === '/status' && req.method === 'GET') {
        json(res, 200, { ok: true, version: VERSION, client: state.alive }, allowedOrigin)
        return
      }

      if (action === '/balance' && req.method === 'GET') {
        const value = await readDeepseekBalance()
        json(res, 200, value, allowedOrigin)
        return
      }

      if (action === '/alive' && req.method === 'POST') {
        const text = await readBody(req)
        let body = {}
        try {
          body = text === '' ? {} : JSON.parse(text)
        } catch {
          json(res, 400, { ok: false, code: 'bad-json' }, allowedOrigin)
          return
        }
        state.alive = {
          lastPing: Date.now(),
          count: state.alive.count + 1,
          version: typeof body.version === 'string' ? body.version : '',
          slotRegistered: body.slotRegistered === true,
          priority: typeof body.priority === 'number' ? body.priority : null,
          error: typeof body.error === 'string' ? body.error.slice(0, 400) : null,
        }
        json(res, 200, { ok: true }, allowedOrigin)
        return
      }

      json(res, 404, { ok: false, code: 'not-found' }, allowedOrigin)
    },
  }))
}
