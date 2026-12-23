// Persistent configuration store for dsh-agentrouter.
// Stores settings at $DSH_HOME/dsh-agentrouter/config.json with mode 0600 and
// atomic temp-file rename. Raw API keys are never returned to the client UI.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { DEFAULT_MODELS, sanitizeCatalog } from './models.js'

export const ENDPOINT_PRESETS = {
  cn: {
    id: 'cn',
    label: '官方文档主站 (agentrouter.org)',
    anthropicBaseUrl: 'https://agentrouter.org',
    openaiBaseUrl: 'https://agentrouter.org/v1',
  },
  intl: {
    id: 'intl',
    label: 'co.agentrouter.org（其他网关）',
    anthropicBaseUrl: 'https://co.agentrouter.org',
    openaiBaseUrl: 'https://co.agentrouter.org/v1',
  },
  custom: {
    id: 'custom',
    label: '自定义地址',
    anthropicBaseUrl: '',
    openaiBaseUrl: '',
  },
}

export const HEADER_PRESETS = {
  default: {
    id: 'default',
    label: '标准请求头',
    headers: {},
  },
  custom: {
    id: 'custom',
    label: '自定义请求头',
    headers: {},
  },
}

export const PROTOCOLS = new Set(['anthropic-messages', 'openai-chat'])

export function dshHome() {
  const env = process.env.DSH_HOME
  if (typeof env === 'string' && env.trim() !== '') return env.trim()
  return join(homedir(), '.dsh')
}

export function defaultConfigPath() {
  return join(dshHome(), 'dsh-agentrouter', 'config.json')
}

export function defaultConfig() {
  return {
    enabled: true,
    endpoint: 'cn',
    baseUrl: '',
    protocol: 'openai-chat',
    apiKey: '',
    apiKeyEnv: 'AGENTROUTER_API_KEY',
    authMode: 'auto', // auto | bearer | x-api-key | both
    headerPreset: 'default',
    customHeaders: {},
    silentRetry: true,
    maxRetries: 2,
    timeoutMs: 120_000,
    contextWindowDefault: 200_000,
    maxTokensDefault: 8_192,
    defaultModel: 'deepseek-v4-flash',
    models: DEFAULT_MODELS.map((m) => ({
      ...m,
      efforts: [...m.efforts],
      protocols: [...(m.protocols ?? ['openai-chat', 'anthropic-messages'])],
    })),
  }
}

function parseBool(v, fallback) {
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') {
    const lower = v.trim().toLowerCase()
    if (lower === 'true' || lower === '1' || lower === 'yes') return true
    if (lower === 'false' || lower === '0' || lower === 'no') return false
  }
  return fallback
}

function clampInt(v, min, max, fallback) {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

export function sanitizeHeaders(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [k, v] of Object.entries(raw)) {
    const name = String(k ?? '').trim()
    if (!name || !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) continue
    const val = String(v ?? '').trim()
    if (!val || /[\r\n\0]/.test(val)) continue
    // Never allow overriding Host/Content-Length via custom headers.
    const lower = name.toLowerCase()
    if (lower === 'host' || lower === 'content-length') continue
    out[name] = val
  }
  return out
}

export function normalizeBaseUrl(raw) {
  if (typeof raw !== 'string') return ''
  let s = raw.trim()
  if (!s) return ''
  if (!/^https?:\/\//i.test(s)) return ''
  try {
    const u = new URL(s)
    // Strip trailing slashes only; keep path prefixes like /aggregate/openai/v1.
    u.hash = ''
    u.search = ''
    return u.toString().replace(/\/+$/, '')
  } catch {
    return ''
  }
}

export function validateBaseUrlOrThrow(raw) {
  if (raw === '' || raw === undefined || raw === null) return ''
  if (typeof raw !== 'string') throw new Error('Base URL 必须是字符串')
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const norm = normalizeBaseUrl(trimmed)
  if (!norm) {
    throw new Error('Base URL 无效，必须是以 http:// 或 https:// 开头的合法地址')
  }
  return norm
}

export function normalizeConfig(raw, entryOverrides = {}) {
  const base = defaultConfig()
  const merged = { ...base, ...(raw && typeof raw === 'object' ? raw : {}) }

  // Entry overrides from cordis.patch.yml only fill values when explicitly non-empty.
  if (entryOverrides && typeof entryOverrides === 'object') {
    if (entryOverrides.enabled !== undefined && entryOverrides.enabled !== '') {
      merged.enabled = parseBool(entryOverrides.enabled, merged.enabled)
    }
    if (typeof entryOverrides.endpoint === 'string' && entryOverrides.endpoint.trim() !== '' && !(raw && raw.endpoint)) {
      merged.endpoint = entryOverrides.endpoint.trim()
    }
    if (typeof entryOverrides.baseUrl === 'string' && entryOverrides.baseUrl.trim() !== '' && !(raw && raw.baseUrl)) {
      merged.baseUrl = entryOverrides.baseUrl.trim()
    }
    if (typeof entryOverrides.protocol === 'string' && entryOverrides.protocol.trim() !== '' && !(raw && raw.protocol)) {
      merged.protocol = entryOverrides.protocol.trim()
    }
    if (typeof entryOverrides.apiKeyEnv === 'string' && entryOverrides.apiKeyEnv.trim() !== '' && !(raw && raw.apiKeyEnv)) {
      merged.apiKeyEnv = entryOverrides.apiKeyEnv.trim()
    }
    if (entryOverrides.silentRetry !== undefined && !(raw && typeof raw.silentRetry === 'boolean')) {
      merged.silentRetry = parseBool(entryOverrides.silentRetry, merged.silentRetry)
    }
  }

  const endpoint = ENDPOINT_PRESETS[merged.endpoint] ? merged.endpoint : 'cn'
  const protocol = PROTOCOLS.has(merged.protocol) ? merged.protocol : 'openai-chat'
  const headerPreset = HEADER_PRESETS[merged.headerPreset] ? merged.headerPreset : 'default'
  const authMode = ['auto', 'bearer', 'x-api-key', 'both'].includes(merged.authMode) ? merged.authMode : 'auto'
  const contextWindowDefault = clampInt(merged.contextWindowDefault, 1024, 10_000_000, 200_000)
  const maxTokensDefault = clampInt(merged.maxTokensDefault, 64, 512_000, 8_192)
  const baseUrl = normalizeBaseUrl(merged.baseUrl)
  const apiKey = typeof merged.apiKey === 'string' ? merged.apiKey.trim() : ''
  const apiKeyEnv = typeof merged.apiKeyEnv === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(merged.apiKeyEnv.trim())
    ? merged.apiKeyEnv.trim()
    : 'AGENTROUTER_API_KEY'

  const modelsRaw = Array.isArray(merged.models) && merged.models.length > 0 ? merged.models : DEFAULT_MODELS
  const { entries: models } = sanitizeCatalog(modelsRaw, { contextWindowDefault, maxTokensDefault })
  const enabledModels = models.filter((m) => m.enabled)
  const defaultModelCandidate = typeof merged.defaultModel === 'string' ? merged.defaultModel.trim() : ''
  const defaultModel = defaultModelCandidate && models.some((m) => m.id === defaultModelCandidate)
    ? defaultModelCandidate
    : (enabledModels[0]?.id ?? models[0]?.id ?? 'deepseek-v4-flash')

  return {
    enabled: parseBool(merged.enabled, true),
    endpoint,
    baseUrl,
    protocol,
    apiKey,
    apiKeyEnv,
    authMode,
    headerPreset,
    customHeaders: sanitizeHeaders(merged.customHeaders),
    silentRetry: parseBool(merged.silentRetry, true),
    maxRetries: clampInt(merged.maxRetries, 0, 5, 2),
    timeoutMs: clampInt(merged.timeoutMs, 5_000, 600_000, 120_000),
    contextWindowDefault,
    maxTokensDefault,
    defaultModel,
    models,
  }
}

export function resolveEffectiveBaseUrl(cfg, protocolOverride) {
  const proto = protocolOverride || cfg.protocol
  if (cfg.endpoint === 'custom' && cfg.baseUrl) return cfg.baseUrl
  const preset = ENDPOINT_PRESETS[cfg.endpoint] ?? ENDPOINT_PRESETS.cn
  if (proto === 'openai-chat') return preset.openaiBaseUrl || cfg.baseUrl
  return preset.anthropicBaseUrl || cfg.baseUrl
}

function stripTrailingV1(url) {
  return url.replace(/\/v1\/?$/i, '')
}

export function resolveMessagesUrl(cfg) {
  const base = resolveEffectiveBaseUrl(cfg, 'anthropic-messages')
  if (!base) return ''
  const clean = base.replace(/\/+$/, '')
  if (/\/messages$/i.test(clean)) return clean
  return `${stripTrailingV1(clean)}/v1/messages`
}

export function resolveChatUrl(cfg) {
  const base = resolveEffectiveBaseUrl(cfg, 'openai-chat')
  if (!base) return ''
  const clean = base.replace(/\/+$/, '')
  if (/\/chat\/completions$/i.test(clean)) return clean
  if (/\/v1$/i.test(clean)) return `${clean}/chat/completions`
  return `${clean}/v1/chat/completions`
}

export function resolveModelsUrl(cfg) {
  const base = resolveEffectiveBaseUrl(cfg, 'openai-chat')
  if (!base) return ''
  const clean = base.replace(/\/+$/, '')
  if (/\/models$/i.test(clean)) return clean
  if (/\/v1$/i.test(clean)) return `${clean}/models`
  return `${stripTrailingV1(clean)}/v1/models`
}

export function resolveApiKey(cfg, env = process.env) {
  if (cfg.apiKey && cfg.apiKey.trim() !== '') {
    return { key: cfg.apiKey.trim(), source: 'config' }
  }
  const envName = cfg.apiKeyEnv || 'AGENTROUTER_API_KEY'
  const envVal = env?.[envName]
  if (typeof envVal === 'string' && envVal.trim() !== '') {
    return { key: envVal.trim(), source: 'env', envName }
  }
  return { key: '', source: 'none', envName }
}

export function maskApiKey(key) {
  if (!key || typeof key !== 'string') return ''
  const k = key.trim()
  if (k.length <= 8) return '••••••••'
  return `${k.slice(0, 6)}••••${k.slice(-4)}`
}

export function buildRequestHeaders(cfg, protocol, apiKey) {
  const presetHeaders = HEADER_PRESETS[cfg.headerPreset]?.headers ?? {}
  const headers = {
    'Content-Type': 'application/json',
    ...presetHeaders,
    ...sanitizeHeaders(cfg.customHeaders),
  }

  if (protocol === 'anthropic-messages') {
    if (!Object.keys(headers).some((k) => k.toLowerCase() === 'anthropic-version')) {
      headers['anthropic-version'] = '2023-06-01'
    }
    if (apiKey) {
      const mode = cfg.authMode || 'auto'
      if (mode === 'bearer') {
        headers.Authorization = `Bearer ${apiKey}`
      } else if (mode === 'both') {
        headers['x-api-key'] = apiKey
        headers.Authorization = `Bearer ${apiKey}`
      } else {
        // auto & x-api-key
        headers['x-api-key'] = apiKey
      }
    }
  } else {
    if (apiKey) {
      const mode = cfg.authMode || 'auto'
      if (mode === 'x-api-key') {
        headers['x-api-key'] = apiKey
      } else if (mode === 'both') {
        headers.Authorization = `Bearer ${apiKey}`
        headers['x-api-key'] = apiKey
      } else {
        headers.Authorization = `Bearer ${apiKey}`
      }
    }
  }
  return headers
}

export function toPublicConfig(cfg, configPath, env = process.env) {
  const resolvedKey = resolveApiKey(cfg, env)
  return {
    enabled: cfg.enabled,
    endpoint: cfg.endpoint,
    baseUrl: cfg.baseUrl,
    effectiveBaseUrl: resolveEffectiveBaseUrl(cfg),
    messagesUrl: resolveMessagesUrl(cfg),
    chatUrl: resolveChatUrl(cfg),
    modelsUrl: resolveModelsUrl(cfg),
    protocol: cfg.protocol,
    hasApiKey: resolvedKey.source !== 'none',
    apiKeyMasked: maskApiKey(resolvedKey.key),
    apiKeySource: resolvedKey.source,
    apiKeyEnv: cfg.apiKeyEnv,
    authMode: cfg.authMode,
    headerPreset: cfg.headerPreset,
    customHeaders: { ...cfg.customHeaders },
    silentRetry: cfg.silentRetry,
    maxRetries: cfg.maxRetries,
    timeoutMs: cfg.timeoutMs,
    contextWindowDefault: cfg.contextWindowDefault,
    maxTokensDefault: cfg.maxTokensDefault,
    defaultModel: cfg.defaultModel,
    models: cfg.models.map((m) => ({
      ...m,
      efforts: [...(m.efforts ?? [])],
      protocols: [...(m.protocols ?? ['openai-chat', 'anthropic-messages'])],
    })),
    configPath,
    presets: {
      endpoints: Object.values(ENDPOINT_PRESETS),
      headers: Object.values(HEADER_PRESETS).map((p) => ({ id: p.id, label: p.label, headers: p.headers })),
    },
  }
}

export function writeFileAtomic(filePath, content, mode = 0o600) {
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmp = `${filePath}.${process.pid}.${Date.now().toString(36)}.tmp`
  try {
    writeFileSync(tmp, content, { encoding: 'utf8', mode })
    renameSync(tmp, filePath)
    try {
      chmodSync(filePath, mode)
    } catch {
      // Best-effort on filesystems that ignore chmod.
    }
  } catch (err) {
    try {
      if (existsSync(tmp)) unlinkSync(tmp)
    } catch {}
    throw err
  }
}

export class ConfigStore {
  constructor(options = {}) {
    this.configPath = options.configPath || defaultConfigPath()
    this.entryOverrides = options.entryOverrides || {}
    this.env = options.env || process.env
    this._cfg = this._load()
  }

  _load() {
    try {
      if (!existsSync(this.configPath)) {
        return normalizeConfig(null, this.entryOverrides)
      }
      const text = readFileSync(this.configPath, 'utf8')
      const parsed = JSON.parse(text)
      return normalizeConfig(parsed, this.entryOverrides)
    } catch {
      return normalizeConfig(null, this.entryOverrides)
    }
  }

  get() {
    return this._cfg
  }

  getPublic() {
    return toPublicConfig(this._cfg, this.configPath, this.env)
  }

  update(patch) {
    if (!patch || typeof patch !== 'object') {
      throw new Error('配置补丁无效')
    }
    const cur = this._cfg
    const next = { ...cur }

    if (patch.enabled !== undefined) next.enabled = parseBool(patch.enabled, cur.enabled)
    if (patch.endpoint !== undefined) {
      if (!ENDPOINT_PRESETS[patch.endpoint]) {
        throw new Error(`未知节点预设: ${String(patch.endpoint)}`)
      }
      next.endpoint = patch.endpoint
    }
    if (patch.baseUrl !== undefined) {
      next.baseUrl = validateBaseUrlOrThrow(patch.baseUrl)
    }
    if (patch.protocol !== undefined) {
      if (!PROTOCOLS.has(patch.protocol)) {
        throw new Error(`未知协议: ${String(patch.protocol)}`)
      }
      next.protocol = patch.protocol
    }
    if (patch.clearApiKey === true) {
      next.apiKey = ''
    } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim() !== '') {
      // Ignore masked placeholder echoes if the UI sends them back unchanged.
      const trimmed = patch.apiKey.trim()
      if (!trimmed.includes('••••')) {
        next.apiKey = trimmed
      }
    }
    if (typeof patch.apiKeyEnv === 'string' && patch.apiKeyEnv.trim() !== '') {
      const envName = patch.apiKeyEnv.trim()
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(envName)) {
        throw new Error('环境变量名不合法（仅允许字母、数字和下划线，且不能以数字开头）')
      }
      next.apiKeyEnv = envName
    }
    if (patch.authMode !== undefined) {
      if (!['auto', 'bearer', 'x-api-key', 'both'].includes(patch.authMode)) {
        throw new Error(`未知鉴权模式: ${String(patch.authMode)}`)
      }
      next.authMode = patch.authMode
    }
    if (patch.headerPreset !== undefined) {
      if (!HEADER_PRESETS[patch.headerPreset]) {
        throw new Error(`未知请求头预设: ${String(patch.headerPreset)}`)
      }
      next.headerPreset = patch.headerPreset
    }
    if (patch.customHeaders !== undefined) {
      next.customHeaders = sanitizeHeaders(patch.customHeaders)
    }
    if (patch.silentRetry !== undefined) next.silentRetry = parseBool(patch.silentRetry, cur.silentRetry)
    if (patch.maxRetries !== undefined) next.maxRetries = clampInt(patch.maxRetries, 0, 5, cur.maxRetries)
    if (patch.timeoutMs !== undefined) next.timeoutMs = clampInt(patch.timeoutMs, 5_000, 600_000, cur.timeoutMs)
    if (patch.contextWindowDefault !== undefined) {
      next.contextWindowDefault = clampInt(patch.contextWindowDefault, 1024, 10_000_000, cur.contextWindowDefault)
    }
    if (patch.maxTokensDefault !== undefined) {
      next.maxTokensDefault = clampInt(patch.maxTokensDefault, 64, 512_000, cur.maxTokensDefault)
    }
    if (patch.models !== undefined) {
      if (!Array.isArray(patch.models)) throw new Error('models 必须是数组')
      const { entries } = sanitizeCatalog(patch.models, {
        contextWindowDefault: next.contextWindowDefault,
        maxTokensDefault: next.maxTokensDefault,
      })
      next.models = entries
    }
    if (typeof patch.defaultModel === 'string' && patch.defaultModel.trim() !== '') {
      next.defaultModel = patch.defaultModel.trim()
    }

    const normalized = normalizeConfig(next, {})
    this._cfg = normalized
    writeFileAtomic(this.configPath, JSON.stringify(normalized, null, 2) + '\n', 0o600)
    return this._cfg
  }
}
