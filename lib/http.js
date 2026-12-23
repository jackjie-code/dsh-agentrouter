// HTTP API surface for the AgentRouter left-sidebar console.
// Routes live under /plugins/agentrouter/* with loopback & origin validation.
import { DEFAULT_MODELS, PROVIDER_ID, mergeFetchedModels } from './models.js'
import { normalizeConfig, validateBaseUrlOrThrow } from './config.js'
import { fetchRemoteModels, testConnection } from './adapter.js'

const MAX_BODY_BYTES = 1024 * 1024 // 1 MB
const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

function headerOf(req, name) {
  const headers = req?.headers
  if (!headers || typeof headers !== 'object') return ''
  const target = name.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '')
    }
  }
  return ''
}

export function isAllowedRequest(req) {
  // Reject non-loopback remote socket addresses if exposed by the server.
  const remote = req?.socket?.remoteAddress || req?.connection?.remoteAddress || ''
  if (remote && !LOOPBACK_IPS.has(remote)) {
    return { ok: false, reason: '仅允许本机回环请求访问 AgentRouter 管理接口' }
  }

  // If browser sent an Origin header, enforce desktop app or loopback/same-host origin.
  const origin = headerOf(req, 'origin').trim()
  if (origin && origin !== 'null') {
    if (origin.startsWith('dsh-app://')) return { ok: true }
    try {
      const u = new URL(origin)
      const hostHeader = headerOf(req, 'host').trim().toLowerCase()
      if (LOOPBACK_HOSTS.has(u.hostname.toLowerCase())) return { ok: true }
      if (hostHeader && u.host.toLowerCase() === hostHeader) return { ok: true }
      return { ok: false, reason: '已拒绝跨站来源请求' }
    } catch {
      return { ok: false, reason: 'Origin 请求头无效' }
    }
  }

  return { ok: true }
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

function methodOf(req) {
  return typeof req?.method === 'string' ? req.method.toUpperCase() : 'GET'
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    let done = false
    const finish = (fn, val) => {
      if (done) return
      done = true
      fn(val)
    }
    req?.on?.('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buf.length
      if (total > MAX_BODY_BYTES) {
        finish(reject, new Error('请求体过大（超过 1MB）'))
        return
      }
      chunks.push(buf)
    })
    req?.on?.('error', (err) => finish(reject, err))
    req?.on?.('end', () => {
      if (chunks.length === 0) {
        finish(resolve, {})
        return
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        if (!text) {
          finish(resolve, {})
          return
        }
        const parsed = JSON.parse(text)
        finish(resolve, parsed && typeof parsed === 'object' ? parsed : {})
      } catch {
        finish(reject, new Error('请求体不是合法 JSON'))
      }
    })
  })
}

function mergeDraftConfig(cur, draft) {
  if (!draft || typeof draft !== 'object') return cur
  const merged = { ...cur }
  if (typeof draft.endpoint === 'string' && draft.endpoint.trim()) merged.endpoint = draft.endpoint.trim()
  if (draft.baseUrl !== undefined) merged.baseUrl = validateBaseUrlOrThrow(draft.baseUrl)
  if (typeof draft.protocol === 'string' && draft.protocol.trim()) merged.protocol = draft.protocol.trim()
  if (typeof draft.apiKey === 'string' && draft.apiKey.trim() && !draft.apiKey.includes('••••')) {
    merged.apiKey = draft.apiKey.trim()
  }
  if (typeof draft.apiKeyEnv === 'string' && draft.apiKeyEnv.trim()) merged.apiKeyEnv = draft.apiKeyEnv.trim()
  if (typeof draft.authMode === 'string' && draft.authMode.trim()) merged.authMode = draft.authMode.trim()
  if (typeof draft.headerPreset === 'string' && draft.headerPreset.trim()) merged.headerPreset = draft.headerPreset.trim()
  if (draft.customHeaders && typeof draft.customHeaders === 'object') merged.customHeaders = draft.customHeaders
  if (typeof draft.defaultModel === 'string' && draft.defaultModel.trim()) merged.defaultModel = draft.defaultModel.trim()
  return normalizeConfig(merged, {})
}

export function registerAgentRouterRoutes(webServer, deps) {
  const { configStore, metrics, env = process.env, fetchFn } = deps
  const disposers = []

  const buildStatus = () => ({
    plugin: 'dsh-agentrouter',
    providerId: PROVIDER_ID,
    config: configStore.getPublic(),
    metrics: metrics.snapshot(),
  })

  const reg = (path, expectedMethod, handler) => {
    const dispose = webServer.register({
      kind: 'exact',
      path,
      handler: (req, res) => {
        void (async () => {
          const allowed = isAllowedRequest(req)
          if (!allowed.ok) {
            sendJson(res, 403, { error: allowed.reason })
            return
          }
          if (methodOf(req) !== expectedMethod) {
            sendJson(res, 405, { error: `${expectedMethod} only` })
            return
          }
          try {
            await handler(req, res)
          } catch (err) {
            sendJson(res, 400, { error: String(err?.message || err) })
          }
        })()
      },
    })
    if (typeof dispose === 'function') disposers.push(dispose)
  }

  reg('/plugins/agentrouter/status', 'GET', async (_req, res) => {
    sendJson(res, 200, buildStatus())
  })

  reg('/plugins/agentrouter/config', 'POST', async (req, res) => {
    const body = await readJsonBody(req)
    configStore.update(body)
    sendJson(res, 200, buildStatus())
  })

  reg('/plugins/agentrouter/test', 'POST', async (req, res) => {
    const body = await readJsonBody(req)
    const cfg = mergeDraftConfig(configStore.get(), body)
    const result = await testConnection(cfg, { fetch: fetchFn, env })
    metrics.record({
      timestamp: new Date().toISOString(),
      kind: 'test',
      model: result.model || cfg.defaultModel || '',
      protocol: cfg.protocol,
      endpoint: cfg.endpoint,
      status: result.status,
      ok: result.ok,
      latencyMs: result.latencyMs,
      error: result.error || null,
    })
    sendJson(res, 200, { result, metrics: metrics.snapshot() })
  })

  reg('/plugins/agentrouter/fetch-models', 'POST', async (req, res) => {
    const body = await readJsonBody(req)
    const cur = configStore.get()
    const cfg = mergeDraftConfig(cur, body)
    const fetched = await fetchRemoteModels(cfg, { fetch: fetchFn, env })
    const merged = mergeFetchedModels(cur.models, fetched.models, cfg)
    const save = body.save !== false
    if (save) {
      configStore.update({ models: merged })
    }
    metrics.record({
      timestamp: new Date().toISOString(),
      kind: 'models',
      model: `${fetched.models.length} models`,
      protocol: cfg.protocol,
      endpoint: cfg.endpoint,
      status: fetched.status,
      ok: true,
      latencyMs: fetched.latencyMs,
    })
    sendJson(res, 200, {
      ok: true,
      count: fetched.models.length,
      latencyMs: fetched.latencyMs,
      url: fetched.url,
      models: merged,
      config: configStore.getPublic(),
      metrics: metrics.snapshot(),
    })
  })

  reg('/plugins/agentrouter/models/reset', 'POST', async (_req, res) => {
    configStore.update({ models: DEFAULT_MODELS.map((m) => ({ ...m, efforts: [...m.efforts] })) })
    sendJson(res, 200, buildStatus())
  })

  reg('/plugins/agentrouter/logs/clear', 'POST', async (_req, res) => {
    metrics.clearLogs()
    sendJson(res, 200, { ok: true, metrics: metrics.snapshot() })
  })

  return () => {
    for (const d of disposers) {
      try {
        d()
      } catch {}
    }
  }
}
