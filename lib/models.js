// Model catalog normalization, defaults, deduplication, and remote /models fetching.

export const PROVIDER_ID = 'agentrouter'

// Official AgentRouter model catalog (per https://agentrouter.org/docs/workbuddy.html).
// Models change dynamically; always verify against https://ps.air-outer.com/console/personal
export const DEFAULT_MODELS = [
  {
    id: 'claude-opus-5',
    name: 'Claude Opus 5',
    enabled: true,
    custom: false,
    protocols: ['anthropic-messages', 'openai-chat'],
    contextWindow: 200_000,
    maxTokens: 16_384,
    vision: true,
    reasoning: true,
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'high',
  },
  {
    id: 'claude-opus-4-8',
    name: 'Claude Opus 4.8',
    enabled: true,
    custom: false,
    protocols: ['anthropic-messages', 'openai-chat'],
    contextWindow: 200_000,
    maxTokens: 16_384,
    vision: true,
    reasoning: true,
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'high',
  },
  {
    id: 'deepseek-v4-flash',
    name: 'DeepSeek V4 Flash',
    enabled: true,
    custom: false,
    protocols: ['openai-chat', 'anthropic-messages'],
    contextWindow: 128_000,
    maxTokens: 8_192,
    vision: false,
    reasoning: true,
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'medium',
  },
  {
    id: 'glm-5.3',
    name: 'GLM 5.3',
    enabled: true,
    custom: false,
    protocols: ['openai-chat', 'anthropic-messages'],
    contextWindow: 128_000,
    maxTokens: 8_192,
    vision: false,
    reasoning: false,
    efforts: [],
    defaultEffort: '',
  },
  {
    id: 'gpt-5.6-sol',
    name: 'GPT-5.6 Sol',
    enabled: true,
    custom: false,
    protocols: ['openai-chat'],
    contextWindow: 200_000,
    maxTokens: 16_384,
    vision: true,
    reasoning: true,
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'medium',
  },
  {
    id: 'gpt-6-astra',
    name: 'GPT-6 Astra',
    enabled: true,
    custom: false,
    protocols: ['openai-chat'],
    contextWindow: 200_000,
    maxTokens: 16_384,
    vision: true,
    reasoning: true,
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'high',
  },
]

const VALID_EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max'])

function toPositiveInt(val, fallback) {
  const n = Number(val)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.trunc(n)
}

export function sanitizeModelId(raw) {
  if (typeof raw !== 'string') return ''
  return raw.trim()
}

export function normalizeModelEntry(raw, defaults = {}) {
  if (!raw || typeof raw !== 'object') return null
  const id = sanitizeModelId(raw.id)
  if (!id || id.length > 200 || /[\r\n\0]/.test(id)) return null

  const defaultContext = toPositiveInt(defaults.contextWindowDefault, 200_000)
  const defaultMax = toPositiveInt(defaults.maxTokensDefault, 8_192)

  const nameRaw = typeof raw.name === 'string' && raw.name.trim() !== ''
    ? raw.name.trim()
    : (typeof raw.display_name === 'string' && raw.display_name.trim() !== '' ? raw.display_name.trim() : id)

  const reasoning = typeof raw.reasoning === 'boolean'
    ? raw.reasoning
    : inferReasoning(id)
  const vision = typeof raw.vision === 'boolean'
    ? raw.vision
    : inferVision(id)

  const rawEfforts = Array.isArray(raw.efforts)
    ? raw.efforts
    : (reasoning ? ['low', 'medium', 'high'] : [])
  const efforts = Array.from(
    new Set(
      rawEfforts
        .map((e) => (typeof e === 'string' ? e.trim().toLowerCase() : ''))
        .filter((e) => VALID_EFFORTS.has(e)),
    ),
  )

  const reqDefault = typeof raw.defaultEffort === 'string' ? raw.defaultEffort.trim().toLowerCase() : ''
  const defaultEffort = reqDefault && efforts.includes(reqDefault)
    ? reqDefault
    : (efforts[0] ?? '')

  const validProtocols = new Set(['openai-chat', 'anthropic-messages'])
  const protocols = Array.isArray(raw.protocols)
    ? Array.from(new Set(raw.protocols.filter((p) => validProtocols.has(p))))
    : inferProtocols(id)

  return {
    id,
    name: nameRaw,
    enabled: raw.enabled !== false,
    custom: raw.custom === true,
    protocols: protocols.length > 0 ? protocols : ['openai-chat', 'anthropic-messages'],
    contextWindow: toPositiveInt(raw.contextWindow ?? raw.context_window, defaultContext),
    maxTokens: toPositiveInt(raw.maxTokens ?? raw.max_tokens, defaultMax),
    vision,
    reasoning,
    efforts,
    defaultEffort,
  }
}

export function inferProtocols(id) {
  const s = String(id || '')
  // Per AgentRouter docs, OpenAI models (gpt-*) only support the OpenAI endpoint.
  if (/^gpt-/i.test(s) || /^o[134]/i.test(s)) return ['openai-chat']
  return ['openai-chat', 'anthropic-messages']
}

export function inferVision(id) {
  return /claude|gpt-4o|gpt-5|gemini|vision|vl\b|qwen.*vl|pixtral/i.test(String(id || ''))
}

export function inferReasoning(id) {
  return /claude|deepseek-r|deepseek-v|o1|o3|o4|gpt-5|thinking|reason/i.test(String(id || ''))
}

/**
 * Deduplicate and sanitize model list so DSH llm.listModels never rejects the
 * whole provider group with INVALID_CATALOG.
 */
export function sanitizeCatalog(list, defaults = {}) {
  const seen = new Set()
  const entries = []
  const dropped = []
  if (!Array.isArray(list)) return { entries, dropped }
  for (const raw of list) {
    const entry = normalizeModelEntry(raw, defaults)
    if (!entry) {
      dropped.push(String(raw?.id ?? raw ?? '<invalid>'))
      continue
    }
    if (seen.has(entry.id)) {
      dropped.push(entry.id)
      continue
    }
    seen.add(entry.id)
    entries.push(entry)
  }
  return { entries, dropped }
}

/**
 * Merge freshly fetched remote models with existing local catalog while
 * preserving user-configured enabled flags, custom entries, and metadata.
 */
export function mergeFetchedModels(existing, remoteList, defaults = {}) {
  const existingMap = new Map()
  for (const item of existing ?? []) {
    const norm = normalizeModelEntry(item, defaults)
    if (norm) existingMap.set(norm.id, norm)
  }

  const merged = []
  const seen = new Set()

  for (const raw of remoteList ?? []) {
    const id = sanitizeModelId(typeof raw === 'string' ? raw : raw?.id)
    if (!id || seen.has(id)) continue
    seen.add(id)
    const prev = existingMap.get(id)
    if (prev) {
      merged.push(prev)
    } else {
      const displayName = typeof raw === 'object' && raw !== null
        ? (raw.display_name || raw.name || id)
        : id
      const norm = normalizeModelEntry({
        id,
        name: displayName,
        enabled: true,
        custom: false,
        contextWindow: typeof raw === 'object' ? (raw?.context_window ?? raw?.contextWindow) : undefined,
        maxTokens: typeof raw === 'object' ? (raw?.max_output_tokens ?? raw?.max_tokens ?? raw?.maxTokens) : undefined,
      }, defaults)
      if (norm) merged.push(norm)
    }
  }

  // Keep user-defined custom models even if remote /models omits them.
  for (const prev of existingMap.values()) {
    if (prev.custom && !seen.has(prev.id)) {
      seen.add(prev.id)
      merged.push(prev)
    }
  }

  return sanitizeCatalog(merged, defaults).entries
}

/**
 * Parse OpenAI or Anthropic /models JSON payload into normalized id/name objects.
 */
export function parseModelsPayload(payload) {
  if (!payload || typeof payload !== 'object') return []
  const rawList = Array.isArray(payload.data)
    ? payload.data
    : (Array.isArray(payload.models) ? payload.models : (Array.isArray(payload) ? payload : []))
  const out = []
  const seen = new Set()
  for (const item of rawList) {
    const id = sanitizeModelId(typeof item === 'string' ? item : item?.id)
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(typeof item === 'object' && item !== null ? item : { id })
  }
  return out
}

export function toDshModelInfo(entry) {
  return {
    provider: PROVIDER_ID,
    id: entry.id,
    name: entry.name || entry.id,
    inputModalities: entry.vision ? ['text', 'image'] : ['text'],
  }
}

export function toDshResolvedModel(entry, defaults = {}) {
  const id = entry.id
  const contextWindow = toPositiveInt(entry.contextWindow, toPositiveInt(defaults.contextWindowDefault, 200_000))
  const defaultMaxTokens = toPositiveInt(entry.maxTokens, toPositiveInt(defaults.maxTokensDefault, 8_192))
  const resolved = {
    provider: PROVIDER_ID,
    id,
    name: entry.name || id,
    inputModalities: entry.vision ? ['text', 'image'] : ['text'],
    context: { contextWindow },
    defaultMaxTokens,
  }
  if (entry.reasoning && Array.isArray(entry.efforts) && entry.efforts.length > 0) {
    const efforts = entry.efforts.map((e) => ({ id: e, name: e }))
    const defaultEffort = entry.defaultEffort && entry.efforts.includes(entry.defaultEffort)
      ? entry.defaultEffort
      : entry.efforts[0]
    resolved.reasoning = {
      efforts,
      defaultEffort,
    }
  }
  return resolved
}
