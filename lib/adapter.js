// AgentRouter LlmAdapter implementation + connection tester + remote model fetcher.
import {
  buildRequestHeaders,
  resolveApiKey,
  resolveChatUrl,
  resolveMessagesUrl,
  resolveModelsUrl,
} from './config.js'
import {
  PROVIDER_ID,
  normalizeModelEntry,
  parseModelsPayload,
  sanitizeCatalog,
  toDshModelInfo,
  toDshResolvedModel,
} from './models.js'
import { buildOpenAIRequestBody, parseOpenAIStream } from './protocol-openai.js'
import { buildAnthropicRequestBody, parseAnthropicStream } from './protocol-anthropic.js'

const MAX_LOG_ENTRIES = 40
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])

export class MetricsTracker {
  constructor() {
    this.reset()
  }

  reset() {
    this.totalRequests = 0
    this.successRequests = 0
    this.failedRequests = 0
    this.inputTokens = 0
    this.outputTokens = 0
    this.lastLatencyMs = null
    this.lastError = null
    this.lastSuccessAt = null
    this.logs = []
  }

  record(entry) {
    this.totalRequests++
    if (entry.ok) {
      this.successRequests++
      this.lastSuccessAt = entry.timestamp
    } else {
      this.failedRequests++
      this.lastError = entry.error || 'unknown error'
    }
    if (Number.isFinite(entry.inputTokens)) this.inputTokens += Math.max(0, Math.trunc(entry.inputTokens))
    if (Number.isFinite(entry.outputTokens)) this.outputTokens += Math.max(0, Math.trunc(entry.outputTokens))
    if (Number.isFinite(entry.latencyMs)) this.lastLatencyMs = Math.max(0, Math.trunc(entry.latencyMs))

    this.logs.unshift({
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: entry.timestamp,
      kind: entry.kind || 'chat',
      model: entry.model || '',
      protocol: entry.protocol || '',
      endpoint: entry.endpoint || '',
      status: entry.status ?? null,
      ok: Boolean(entry.ok),
      latencyMs: Number.isFinite(entry.latencyMs) ? Math.trunc(entry.latencyMs) : null,
      inputTokens: Number.isFinite(entry.inputTokens) ? Math.trunc(entry.inputTokens) : 0,
      outputTokens: Number.isFinite(entry.outputTokens) ? Math.trunc(entry.outputTokens) : 0,
      error: entry.error ? String(entry.error).slice(0, 320) : null,
      retries: entry.retries ?? 0,
    })
    if (this.logs.length > MAX_LOG_ENTRIES) {
      this.logs.length = MAX_LOG_ENTRIES
    }
  }

  clearLogs() {
    this.logs = []
  }

  snapshot() {
    return {
      totalRequests: this.totalRequests,
      successRequests: this.successRequests,
      failedRequests: this.failedRequests,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      lastLatencyMs: this.lastLatencyMs,
      lastError: this.lastError,
      lastSuccessAt: this.lastSuccessAt,
      logs: this.logs.slice(),
    }
  }
}

export function extractErrorMessage(status, text) {
  let detail = ''
  let errType = ''
  if (typeof text === 'string' && text.trim() !== '') {
    try {
      const parsed = JSON.parse(text)
      errType = String(parsed?.type || parsed?.error?.type || '')
      detail = parsed?.error?.message || parsed?.message || parsed?.msg || parsed?.error || ''
      if (typeof detail !== 'string') detail = JSON.stringify(detail)
    } catch {
      detail = text.trim().slice(0, 300)
    }
  }
  const base = detail ? `HTTP ${status}: ${detail}` : `HTTP ${status}`
  if (errType === 'unauthorized_client_error' || /unauthorized client detected/i.test(detail)) {
    return `${base}（AgentRouter 服务端限制了客户端类型，仅放行其官方支持列表内的客户端，当前 DeepSeek Harness 直连会被拒绝；请查阅文档 https://agentrouter.org/docs/ 或联系其支持渠道 https://discord.gg/HgekCyHJqB）`
  }
  if (status === 403 && /无权访问模型|无权访问|model.*not allowed|not authorized for model/i.test(detail)) {
    return `${base}（API Key 已通过鉴权，但该令牌无权访问此模型或模型名不匹配；请到 https://ps.air-outer.com/console/token 检查令牌的可用模型/分组设置，或在插件「模型目录」点击「同步远程 /models」后，在对话框模型选择器中重新选择可用模型）`
  }
  if (status === 401 || status === 403) {
    return `${base}（请检查 API Key 是否有效；令牌获取地址：https://ps.air-outer.com/console/token）`
  }
  if (status === 404) {
    return `${base}（请检查节点预设、Base URL 与协议是否匹配；OpenAI 用 https://agentrouter.org/v1，Anthropic 用 https://agentrouter.org）`
  }
  if (status === 503 && /无可用渠道|no available channel/i.test(detail)) {
    return `${base}（模型名可能与当前可用列表不一致或已下线，请核对 https://ps.air-outer.com/console/personal 与 https://ps.air-outer.com/pricing）`
  }
  return base
}

export function parseRetryAfterMs(headerVal) {
  if (!headerVal || typeof headerVal !== 'string') return null
  const trimmed = headerVal.trim()
  const sec = Number(trimmed)
  if (Number.isFinite(sec) && sec >= 0) return Math.min(30_000, Math.trunc(sec * 1000))
  const dateMs = Date.parse(trimmed)
  if (Number.isFinite(dateMs)) {
    const diff = dateMs - Date.now()
    if (diff > 0) return Math.min(30_000, Math.trunc(diff))
  }
  return null
}

function isAbortError(err) {
  return err?.name === 'AbortError' || /aborted/i.test(String(err?.message || ''))
}

function isTransientNetworkError(err) {
  if (isAbortError(err)) return false
  const msg = String(err?.message || err || '')
  return /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|EPIPE|UND_ERR_SOCKET|network|socket hang up/i.test(msg)
}

function combineSignals(userSignal, timeoutMs) {
  const controller = new AbortController()
  let timedOut = false
  const onUserAbort = () => {
    controller.abort(userSignal?.reason ?? new Error('aborted'))
  }
  if (userSignal) {
    if (userSignal.aborted) {
      controller.abort(userSignal.reason ?? new Error('aborted'))
    } else {
      userSignal.addEventListener('abort', onUserAbort, { once: true })
    }
  }
  const timer = timeoutMs > 0
    ? setTimeout(() => {
        timedOut = true
        controller.abort(new Error(`请求超时 (${Math.round(timeoutMs / 1000)}s)`))
      }, timeoutMs)
    : null
  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer) clearTimeout(timer)
      if (userSignal) userSignal.removeEventListener('abort', onUserAbort)
    },
  }
}

async function sleepWithAbort(ms, signal) {
  if (ms <= 0) return
  await new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('aborted'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason ?? new Error('aborted'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function* bodyToAsyncIterable(resBody) {
  if (!resBody) return
  if (typeof resBody[Symbol.asyncIterator] === 'function') {
    for await (const chunk of resBody) yield chunk
    return
  }
  if (typeof resBody.getReader === 'function') {
    const reader = resBody.getReader()
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value !== undefined) yield value
      }
    } finally {
      reader.releaseLock?.()
    }
  }
}

export async function fetchRemoteModels(cfg, deps = {}) {
  const fetchFn = deps.fetch ?? globalThis.fetch
  const env = deps.env ?? process.env
  const url = resolveModelsUrl(cfg)
  if (!url) throw new Error('未配置有效的 Base URL')
  const { key } = resolveApiKey(cfg, env)
  if (!key) throw new Error(`未配置 API Key（请填写密钥或设置环境变量 ${cfg.apiKeyEnv || 'AGENTROUTER_API_KEY'}）`)

  const headers = buildRequestHeaders(cfg, cfg.protocol, key)
  // Models endpoint is GET, omit Content-Type.
  delete headers['Content-Type']

  const startedAt = Date.now()
  const { signal, didTimeout, cleanup } = combineSignals(deps.signal, Math.min(cfg.timeoutMs || 30_000, 30_000))
  try {
    const res = await fetchFn(url, { method: 'GET', headers, signal })
    const latencyMs = Date.now() - startedAt
    const text = await res.text()
    if (!res.ok) {
      throw new Error(extractErrorMessage(res.status, text))
    }
    let payload
    try {
      payload = JSON.parse(text)
    } catch {
      throw new Error('模型列表返回了非 JSON 响应')
    }
    const models = parseModelsPayload(payload)
    return { url, status: res.status, latencyMs, models }
  } catch (err) {
    if (didTimeout()) throw new Error('拉取模型列表超时（30s）')
    throw err
  } finally {
    cleanup()
  }
}

export async function testConnection(cfg, deps = {}) {
  const fetchFn = deps.fetch ?? globalThis.fetch
  const env = deps.env ?? process.env
  const { key, source } = resolveApiKey(cfg, env)
  if (!key) {
    return {
      ok: false,
      status: null,
      latencyMs: 0,
      method: 'none',
      url: resolveModelsUrl(cfg) || '',
      error: `未配置 API Key（请在输入框填写或设置环境变量 ${cfg.apiKeyEnv || 'AGENTROUTER_API_KEY'}）`,
    }
  }

  // First try GET /models (free & fast). If server returns 404/405, fallback to a minimal 1-token chat ping.
  const modelsUrl = resolveModelsUrl(cfg)
  const startedAt = Date.now()
  const { signal, didTimeout, cleanup } = combineSignals(deps.signal, 20_000)
  try {
    const headers = buildRequestHeaders(cfg, cfg.protocol, key)
    delete headers['Content-Type']
    const res = await fetchFn(modelsUrl, { method: 'GET', headers, signal })
    const latencyMs = Date.now() - startedAt
    const text = await res.text()
    if (res.ok) {
      let modelCount = 0
      try {
        modelCount = parseModelsPayload(JSON.parse(text)).length
      } catch {}
      return {
        ok: true,
        status: res.status,
        latencyMs,
        method: 'GET /models',
        url: modelsUrl,
        apiKeySource: source,
        modelCount,
      }
    }
    if (res.status !== 404 && res.status !== 405) {
      return {
        ok: false,
        status: res.status,
        latencyMs,
        method: 'GET /models',
        url: modelsUrl,
        apiKeySource: source,
        error: extractErrorMessage(res.status, text),
      }
    }
  } catch (err) {
    if (didTimeout()) {
      return {
        ok: false,
        status: null,
        latencyMs: Date.now() - startedAt,
        method: 'GET /models',
        url: modelsUrl,
        error: '连接超时（20s），请检查网络或代理设置',
      }
    }
    return {
      ok: false,
      status: null,
      latencyMs: Date.now() - startedAt,
      method: 'GET /models',
      url: modelsUrl,
      error: String(err?.message || err),
    }
  } finally {
    cleanup()
  }

  // Fallback minimal non-stream probe (mirrors workbuddy.html step 4: "只回复 OK").
  const probeModel = cfg.defaultModel || cfg.models?.[0]?.id || 'deepseek-v4-flash'
  const probeEntry = cfg.models?.find((m) => m.id === probeModel)
  const probeProtocol = (
    Array.isArray(probeEntry?.protocols) &&
    probeEntry.protocols.length > 0 &&
    !probeEntry.protocols.includes(cfg.protocol)
  )
    ? probeEntry.protocols[0]
    : cfg.protocol
  const targetUrl = probeProtocol === 'anthropic-messages' ? resolveMessagesUrl(cfg) : resolveChatUrl(cfg)
  const probeStart = Date.now()
  const probeGuard = combineSignals(deps.signal, 25_000)
  try {
    const headers = buildRequestHeaders(cfg, probeProtocol, key)
    const body = { model: probeModel, max_tokens: 8, messages: [{ role: 'user', content: '只回复 OK' }] }
    const res = await fetchFn(targetUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: probeGuard.signal,
    })
    const latencyMs = Date.now() - probeStart
    const text = await res.text()
    if (res.ok) {
      return {
        ok: true,
        status: res.status,
        latencyMs,
        method: 'POST probe',
        url: targetUrl,
        apiKeySource: source,
        model: probeModel,
      }
    }
    return {
      ok: false,
      status: res.status,
      latencyMs,
      method: 'POST probe',
      url: targetUrl,
      apiKeySource: source,
      error: extractErrorMessage(res.status, text),
    }
  } catch (err) {
    return {
      ok: false,
      status: null,
      latencyMs: Date.now() - probeStart,
      method: 'POST probe',
      url: targetUrl,
      error: probeGuard.didTimeout() ? '探测请求超时（25s）' : String(err?.message || err),
    }
  } finally {
    probeGuard.cleanup()
  }
}

export function createAgentRouterAdapter(BaseLlmAdapter, LlmErrorClass, deps) {
  const {
    getConfig,
    metrics = new MetricsTracker(),
    fetchFn = (...args) => globalThis.fetch(...args),
    readImage,
    toToolCallId = (id) => id,
    env = process.env,
    log = () => {},
  } = deps

  class AgentRouterAdapter extends BaseLlmAdapter {
    providerInfo() {
      return { id: PROVIDER_ID, name: 'AgentRouter' }
    }

    providerRetryPolicy() {
      const cfg = getConfig()
      return {
        maxRetries: cfg.silentRetry ? (cfg.maxRetries ?? 2) : 0,
        initialDelayMs: 800,
        maxDelayMs: 12_000,
        jitterRatio: 0.15,
      }
    }

    async listModels() {
      const cfg = getConfig()
      if (!cfg.enabled) return []
      const { entries } = sanitizeCatalog(cfg.models, cfg)
      return entries.filter((m) => m.enabled).map(toDshModelInfo)
    }

    async resolveModel(_provider, model) {
      const cfg = getConfig()
      const cleanId = typeof model === 'string' && model.trim() !== ''
        ? model.trim()
        : (cfg.defaultModel || cfg.models?.[0]?.id || 'deepseek-v4-flash')
      const { entries } = sanitizeCatalog(cfg.models, cfg)
      const found = entries.find((m) => m.id === cleanId)
      const entry = found ?? normalizeModelEntry({ id: cleanId, name: cleanId }, cfg)
      return toDshResolvedModel(entry, cfg)
    }

    async prepareCall(provider, model, signal) {
      if (signal?.aborted) {
        throw signal.reason ?? new LlmErrorClass('aborted', 'ABORTED')
      }
      const modelInfo = await this.resolveModel(provider, model, signal)
      return {
        model: modelInfo,
        stream: (options) => this.stream({ ...options, model: modelInfo.id, signal: options.signal ?? signal }),
      }
    }

    async *stream(options) {
      const cfg = getConfig()
      if (!cfg.enabled) {
        throw new LlmErrorClass('AgentRouter 插件当前已禁用，请在左侧栏 AgentRouter 面板中启用', 'PROVIDER_DISABLED')
      }
      const { key } = resolveApiKey(cfg, env)
      if (!key) {
        throw new LlmErrorClass(
          `未配置 AgentRouter API Key，请在左侧栏 AgentRouter 面板填写密钥或设置环境变量 ${cfg.apiKeyEnv || 'AGENTROUTER_API_KEY'}`,
          'AUTH_REQUIRED',
        )
      }

      const modelId = typeof options.model === 'string' && options.model.trim() !== ''
        ? options.model.trim()
        : (cfg.defaultModel || 'deepseek-v4-flash')
      const { entries } = sanitizeCatalog(cfg.models, cfg)
      const entry = entries.find((m) => m.id === modelId) ?? normalizeModelEntry({ id: modelId, name: modelId }, cfg)

      // Auto-select the model's supported protocol if global protocol isn't supported
      // (e.g., gpt-5.6-sol / gpt-6-astra only support openai-chat on AgentRouter).
      let protocol = cfg.protocol === 'anthropic-messages' ? 'anthropic-messages' : 'openai-chat'
      if (Array.isArray(entry.protocols) && entry.protocols.length > 0 && !entry.protocols.includes(protocol)) {
        protocol = entry.protocols[0]
      }
      const targetUrl = protocol === 'anthropic-messages' ? resolveMessagesUrl(cfg) : resolveChatUrl(cfg)
      if (!targetUrl) {
        throw new LlmErrorClass('未配置有效的 AgentRouter Base URL', 'INVALID_CONFIG')
      }

      const reqBody = protocol === 'anthropic-messages'
        ? await buildAnthropicRequestBody(options, { ...entry, defaultMaxTokens: entry.maxTokens }, { readImage })
        : await buildOpenAIRequestBody(options, { ...entry, defaultMaxTokens: entry.maxTokens }, { readImage })

      const headers = buildRequestHeaders(cfg, protocol, key)
      const bodyStr = JSON.stringify(reqBody)
      const maxAttempts = cfg.silentRetry ? (1 + (cfg.maxRetries ?? 2)) : 1
      const startedAt = Date.now()
      const guard = combineSignals(options.signal, cfg.timeoutMs || 120_000)

      let lastStatus = null
      let lastError = null
      let response = null
      let attempt = 0

      try {
        for (; attempt < maxAttempts; attempt++) {
          if (guard.signal.aborted) {
            const msg = guard.didTimeout() ? `请求超时 (${Math.round((cfg.timeoutMs || 120_000) / 1000)}s)` : '请求已取消'
            const kind = guard.didTimeout() ? 'error' : 'aborted'
            metrics.record({
              timestamp: new Date().toISOString(),
              model: modelId,
              protocol,
              endpoint: cfg.endpoint,
              status: lastStatus,
              ok: false,
              latencyMs: Date.now() - startedAt,
              error: msg,
              retries: attempt,
            })
            yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0 } }
            yield { type: 'finish', reason: { kind, failure: { message: msg, code: guard.didTimeout() ? 'TIMEOUT' : 'ABORTED' } } }
            return
          }

          try {
            const res = await fetchFn(targetUrl, {
              method: 'POST',
              headers,
              body: bodyStr,
              signal: guard.signal,
            })
            lastStatus = res.status
            if (res.ok) {
              response = res
              break
            }
            const errText = await res.text().catch(() => '')
            lastError = extractErrorMessage(res.status, errText)
            const retryAfter = parseRetryAfterMs(res.headers?.get?.('retry-after'))
            if (RETRYABLE_STATUS.has(res.status) && attempt < maxAttempts - 1) {
              const delay = retryAfter ?? Math.min(8_000, 600 * Math.pow(2, attempt))
              log(`transient HTTP ${res.status} for ${modelId}, retrying in ${delay}ms (attempt ${attempt + 1}/${maxAttempts - 1})`)
              await sleepWithAbort(delay, guard.signal)
              continue
            }
            metrics.record({
              timestamp: new Date().toISOString(),
              model: modelId,
              protocol,
              endpoint: cfg.endpoint,
              status: res.status,
              ok: false,
              latencyMs: Date.now() - startedAt,
              error: lastError,
              retries: attempt,
            })
            yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0 } }
            yield {
              type: 'finish',
              reason: {
                kind: 'error',
                failure: {
                  message: lastError,
                  code: `HTTP_${res.status}`,
                  ...(retryAfter ? { providerRetryAfterMs: retryAfter } : {}),
                },
              },
            }
            return
          } catch (err) {
            if (guard.signal.aborted || isAbortError(err)) {
              const msg = guard.didTimeout() ? `请求超时 (${Math.round((cfg.timeoutMs || 120_000) / 1000)}s)` : '请求已取消'
              const kind = guard.didTimeout() ? 'error' : 'aborted'
              metrics.record({
                timestamp: new Date().toISOString(),
                model: modelId,
                protocol,
                endpoint: cfg.endpoint,
                status: lastStatus,
                ok: false,
                latencyMs: Date.now() - startedAt,
                error: msg,
                retries: attempt,
              })
              yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0 } }
              yield { type: 'finish', reason: { kind, failure: { message: msg, code: guard.didTimeout() ? 'TIMEOUT' : 'ABORTED' } } }
              return
            }
            lastError = String(err?.message || err)
            if (isTransientNetworkError(err) && attempt < maxAttempts - 1) {
              const delay = Math.min(8_000, 600 * Math.pow(2, attempt))
              log(`network error for ${modelId}: ${lastError}, retrying in ${delay}ms`)
              await sleepWithAbort(delay, guard.signal)
              continue
            }
            metrics.record({
              timestamp: new Date().toISOString(),
              model: modelId,
              protocol,
              endpoint: cfg.endpoint,
              status: lastStatus,
              ok: false,
              latencyMs: Date.now() - startedAt,
              error: lastError,
              retries: attempt,
            })
            yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0 } }
            yield { type: 'finish', reason: { kind: 'error', failure: { message: lastError, code: 'NETWORK_ERROR' } } }
            return
          }
        }

        if (!response) {
          const msg = lastError || '未知请求错误'
          metrics.record({
            timestamp: new Date().toISOString(),
            model: modelId,
            protocol,
            endpoint: cfg.endpoint,
            status: lastStatus,
            ok: false,
            latencyMs: Date.now() - startedAt,
            error: msg,
            retries: Math.max(0, attempt - 1),
          })
          yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0 } }
          yield { type: 'finish', reason: { kind: 'error', failure: { message: msg, code: 'REQUEST_FAILED' } } }
          return
        }

        const parser = protocol === 'anthropic-messages'
          ? parseAnthropicStream(bodyToAsyncIterable(response.body), { toToolCallId })
          : parseOpenAIStream(bodyToAsyncIterable(response.body), { toToolCallId })

        let inputTokens = 0
        let outputTokens = 0
        let streamError = null
        let sawFinish = false

        for await (const chunk of parser) {
          if (chunk.type === 'usage' && chunk.usage) {
            inputTokens = chunk.usage.inputTokens ?? inputTokens
            outputTokens = chunk.usage.outputTokens ?? outputTokens
          }
          if (chunk.type === 'finish') {
            sawFinish = true
            if (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted') {
              streamError = chunk.reason.failure?.message || chunk.reason.kind
            }
          }
          yield chunk
        }

        if (!sawFinish) {
          yield { type: 'usage', usage: { inputTokens, outputTokens } }
          yield { type: 'finish', reason: { kind: 'stop' } }
        }

        metrics.record({
          timestamp: new Date().toISOString(),
          model: modelId,
          protocol,
          endpoint: cfg.endpoint,
          status: response.status,
          ok: streamError === null,
          latencyMs: Date.now() - startedAt,
          inputTokens,
          outputTokens,
          error: streamError,
          retries: attempt,
        })
      } catch (err) {
        const isAbort = guard.signal.aborted || isAbortError(err)
        const msg = guard.didTimeout()
          ? `流式读取超时 (${Math.round((cfg.timeoutMs || 120_000) / 1000)}s)`
          : (isAbort ? '请求已取消' : String(err?.message || err))
        metrics.record({
          timestamp: new Date().toISOString(),
          model: modelId,
          protocol,
          endpoint: cfg.endpoint,
          status: lastStatus,
          ok: false,
          latencyMs: Date.now() - startedAt,
          error: msg,
          retries: attempt,
        })
        yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0 } }
        yield {
          type: 'finish',
          reason: {
            kind: guard.didTimeout() ? 'error' : (isAbort ? 'aborted' : 'error'),
            failure: { message: msg, code: guard.didTimeout() ? 'TIMEOUT' : (isAbort ? 'ABORTED' : 'STREAM_ERROR') },
          },
        }
      } finally {
        guard.cleanup()
      }
    }
  }

  return new AgentRouterAdapter()
}
