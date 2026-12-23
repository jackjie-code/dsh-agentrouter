// Anthropic Messages protocol adapter: request serialization + SSE parser.
// Emits strict DSH StreamChunk objects (no undefined fields).

import { extractSystemText } from './protocol-openai.js'

const EFFORT_BUDGETS = {
  low: 2_048,
  medium: 8_192,
  high: 16_384,
  xhigh: 32_768,
  max: 32_768,
}

function isToolResultMessage(m) {
  if (!m || typeof m !== 'object') return false
  if (m.role === 'tool') return true
  if (m.source?.kind === 'tool') return true
  return (
    Array.isArray(m.content) &&
    m.content.length > 0 &&
    m.content.every((b) => b && b.type === 'tool-result')
  )
}

function extractToolCallId(m, fallbackBlock) {
  if (typeof fallbackBlock?.toolCallId === 'string' && fallbackBlock.toolCallId) return fallbackBlock.toolCallId
  if (typeof fallbackBlock?.id === 'string' && fallbackBlock.id) return fallbackBlock.id
  if (typeof m?.toolCallId === 'string' && m.toolCallId) return m.toolCallId
  if (typeof m?.source?.callId === 'string' && m.source.callId) return m.source.callId
  return ''
}

function parseJsonObjectSafe(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw
  if (typeof raw === 'string' && raw.trim() !== '') {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {
      return { raw }
    }
  }
  return {}
}

function flattenTextContent(node) {
  const parts = []
  const walk = (x) => {
    if (!x) return
    if (typeof x === 'string') {
      parts.push(x)
      return
    }
    if (Array.isArray(x)) {
      for (const item of x) walk(item)
      return
    }
    if (typeof x === 'object') {
      if (x.type === 'text' && typeof x.text === 'string') parts.push(x.text)
      else if (x.type === 'tool-result') walk(x.content ?? x.result ?? x.output)
      else if (typeof x.content === 'string') parts.push(x.content)
      else if (Array.isArray(x.content)) walk(x.content)
    }
  }
  walk(node)
  return parts.join('\n')
}

async function resolveImageBlock(block, readImage) {
  if (typeof block?.data === 'string' && block.data) {
    const raw = block.data
    const match = /^data:([^;]+);base64,(.+)$/.exec(raw)
    if (match) {
      return {
        type: 'image',
        source: { type: 'base64', media_type: match[1], data: match[2] },
      }
    }
    return {
      type: 'image',
      source: { type: 'base64', media_type: block.mediaType || block.mimeType || 'image/png', data: raw },
    }
  }
  if (typeof block?.url === 'string' && /^https?:\/\//i.test(block.url)) {
    return {
      type: 'image',
      source: { type: 'url', url: block.url },
    }
  }
  const ref = block?.attachment && typeof block.attachment === 'object' ? block.attachment : block
  if (typeof readImage === 'function' && ref && typeof ref.attachmentId === 'string') {
    const bytes = await readImage(ref)
    if (bytes && bytes.byteLength > 0) {
      return {
        type: 'image',
        source: {
          type: 'base64',
          media_type: ref.mediaType || ref.mimeType || 'image/png',
          data: Buffer.from(bytes).toString('base64'),
        },
      }
    }
  }
  return null
}

function appendOrMerge(messages, role, blocks) {
  if (!blocks || blocks.length === 0) return
  const prev = messages[messages.length - 1]
  if (prev && prev.role === role) {
    prev.content.push(...blocks)
  } else {
    messages.push({ role, content: [...blocks] })
  }
}

export async function serializeAnthropicMessages(options, deps = {}) {
  const systemParts = []
  const topSys = extractSystemText(options.system)
  if (topSys) systemParts.push(topSys)

  const messages = []

  for (const m of options.messages ?? []) {
    if (!m || typeof m !== 'object') continue

    if (m.role === 'system') {
      const t = extractSystemText(m.content)
      if (t) systemParts.push(t)
      continue
    }

    if (isToolResultMessage(m)) {
      const blocks = Array.isArray(m.content) ? m.content : []
      const trBlocks = blocks.filter((b) => b && b.type === 'tool-result')
      const out = []
      if (trBlocks.length > 0) {
        for (const tr of trBlocks) {
          const item = {
            type: 'tool_result',
            tool_use_id: extractToolCallId(m, tr) || 'call_unknown',
            content: flattenTextContent(tr),
          }
          if (tr.isError === true || tr.is_error === true) item.is_error = true
          out.push(item)
        }
      } else {
        out.push({
          type: 'tool_result',
          tool_use_id: extractToolCallId(m, null) || 'call_unknown',
          content: flattenTextContent(m.content),
        })
      }
      // Anthropic requires tool_result blocks to be sent with role: 'user'.
      appendOrMerge(messages, 'user', out)
      continue
    }

    if (m.role === 'assistant') {
      if (typeof m.content === 'string') {
        if (m.content) appendOrMerge(messages, 'assistant', [{ type: 'text', text: m.content }])
        continue
      }
      const blocks = Array.isArray(m.content) ? m.content : []
      const out = []
      for (const b of blocks) {
        if (!b || typeof b !== 'object') continue
        if (b.type === 'text' && typeof b.text === 'string' && b.text !== '') {
          out.push({ type: 'text', text: b.text })
        } else if (b.type === 'tool-call') {
          out.push({
            type: 'tool_use',
            id: String(b.id || `toolu_${out.length}`),
            name: String(b.name || ''),
            input: parseJsonObjectSafe(b.arguments ?? b.input),
          })
        }
        // Historical thinking blocks without signatures are skipped to avoid
        // Anthropic API signature validation rejections on multi-turn replay.
      }
      appendOrMerge(messages, 'assistant', out)
      continue
    }

    // user message
    if (typeof m.content === 'string') {
      if (m.content !== '') appendOrMerge(messages, 'user', [{ type: 'text', text: m.content }])
      continue
    }
    const blocks = Array.isArray(m.content) ? m.content : []
    const out = []
    for (const b of blocks) {
      if (!b || typeof b !== 'object') continue
      if (b.type === 'text' && typeof b.text === 'string' && b.text !== '') {
        out.push({ type: 'text', text: b.text })
      } else if (b.type === 'image') {
        const img = await resolveImageBlock(b, deps.readImage)
        if (img) out.push(img)
      }
    }
    appendOrMerge(messages, 'user', out)
  }

  return { system: systemParts.join('\n\n'), messages }
}

export function serializeAnthropicTools(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined
  return tools
    .filter((t) => t && typeof t.name === 'string' && t.name.trim() !== '')
    .map((t) => {
      const schema = t.parameters ?? t.inputSchema ?? t.schema ?? { type: 'object', properties: {} }
      const item = {
        name: t.name,
        input_schema: schema,
      }
      if (typeof t.description === 'string' && t.description !== '') {
        item.description = t.description
      }
      return item
    })
}

export async function buildAnthropicRequestBody(options, modelInfo, deps = {}) {
  const { system, messages } = await serializeAnthropicMessages(options, deps)
  const maxTokens = Math.trunc(options.maxTokens ?? modelInfo.defaultMaxTokens ?? 8_192)
  const body = {
    model: modelInfo.id,
    max_tokens: Math.max(1, maxTokens),
    messages,
    stream: true,
  }
  if (system) body.system = system

  const effortRaw = options.reasoningEffort ?? options.reasoning?.effort
  const effort = typeof effortRaw === 'string' ? effortRaw.trim().toLowerCase() : ''
  const useThinking = Boolean(effort && EFFORT_BUDGETS[effort] && modelInfo.reasoning && /claude/i.test(modelInfo.id))

  if (useThinking) {
    const requested = EFFORT_BUDGETS[effort]
    // Anthropic requires max_tokens > budget_tokens.
    if (body.max_tokens <= requested) {
      body.max_tokens = requested + 4_096
    }
    body.thinking = {
      type: 'enabled',
      budget_tokens: requested,
    }
  } else if (typeof options.temperature === 'number' && Number.isFinite(options.temperature)) {
    body.temperature = options.temperature
  }

  if (typeof options.topP === 'number' && Number.isFinite(options.topP) && !useThinking) {
    body.top_p = options.topP
  }
  if (Array.isArray(options.stop) && options.stop.length > 0) {
    body.stop_sequences = options.stop
  }

  const tools = serializeAnthropicTools(options.tools)
  if (tools) body.tools = tools

  return body
}

function mapStopReason(reason, sawToolCalls) {
  if (reason === 'tool_use' || sawToolCalls) return { kind: 'tool-calls' }
  if (reason === 'max_tokens') return { kind: 'length' }
  return { kind: 'stop' }
}

function mergeUsage(acc, raw) {
  if (!raw || typeof raw !== 'object') return acc
  const next = { ...(acc ?? { inputTokens: 0, outputTokens: 0 }) }
  if (Number.isFinite(Number(raw.input_tokens))) {
    next.inputTokens = Math.max(0, Math.trunc(Number(raw.input_tokens)))
  }
  if (Number.isFinite(Number(raw.output_tokens))) {
    next.outputTokens = Math.max(0, Math.trunc(Number(raw.output_tokens)))
  }
  if (Number.isFinite(Number(raw.cache_read_input_tokens)) && Number(raw.cache_read_input_tokens) > 0) {
    next.cacheReadTokens = Math.trunc(Number(raw.cache_read_input_tokens))
  }
  if (Number.isFinite(Number(raw.cache_creation_input_tokens)) && Number(raw.cache_creation_input_tokens) > 0) {
    next.cacheWriteTokens = Math.trunc(Number(raw.cache_creation_input_tokens))
  }
  return next
}

/**
 * Parse an SSE ReadableStream/async iterable of Uint8Array from an Anthropic
 * Messages API response into DSH StreamChunks.
 */
export async function* parseAnthropicStream(body, options = {}) {
  const toToolCallId = options.toToolCallId ?? ((id) => id)
  const decoder = new TextDecoder()
  let buffer = ''
  let nextIdx = 0
  const blocks = new Map() // anthropic content_block index -> { dshIdx, type, text, id, name, argsJson, closed }
  let stopReason = null
  let usage = { inputTokens: 0, outputTokens: 0 }
  let sawToolUse = false
  let emittedFinish = false

  const closeBlock = function* (entry) {
    if (!entry || entry.closed) return
    entry.closed = true
    if (entry.type === 'text') {
      yield { type: 'block-end', index: entry.dshIdx, block: { type: 'text', text: entry.text } }
    } else if (entry.type === 'reasoning') {
      yield { type: 'block-end', index: entry.dshIdx, block: { type: 'reasoning', text: entry.text } }
    } else if (entry.type === 'tool-call') {
      const argsStr = entry.argsJson !== '' ? entry.argsJson : JSON.stringify(entry.initialInput ?? {})
      yield {
        type: 'block-end',
        index: entry.dshIdx,
        block: {
          type: 'tool-call',
          id: toToolCallId(entry.id || `toolu_${entry.dshIdx}`),
          name: entry.name || 'unknown_tool',
          arguments: argsStr,
        },
      }
    }
  }

  const processFrame = function* (eventName, rawData) {
    const trimmed = rawData.trim()
    if (!trimmed) return
    let payload
    try {
      payload = JSON.parse(trimmed)
    } catch {
      return
    }
    const type = payload.type || eventName

    if (type === 'error') {
      const errObj = payload.error ?? payload
      const message = typeof errObj === 'string'
        ? errObj
        : (errObj.message || JSON.stringify(errObj))
      const code = String(errObj.type || errObj.code || 'PROVIDER_ERROR')
      for (const b of blocks.values()) yield* closeBlock(b)
      yield { type: 'usage', usage }
      yield { type: 'finish', reason: { kind: 'error', failure: { message, code } } }
      emittedFinish = true
      return
    }

    if (type === 'message_start') {
      if (payload.message?.usage) {
        usage = mergeUsage(usage, payload.message.usage)
      }
      return
    }

    if (type === 'content_block_start') {
      const apiIdx = Number.isFinite(Number(payload.index)) ? Math.trunc(Number(payload.index)) : blocks.size
      const cb = payload.content_block ?? {}
      const dshIdx = nextIdx++
      if (cb.type === 'thinking') {
        const entry = { dshIdx, type: 'reasoning', text: typeof cb.thinking === 'string' ? cb.thinking : '', closed: false }
        blocks.set(apiIdx, entry)
        yield { type: 'block-start', index: dshIdx, blockType: 'reasoning' }
        if (entry.text !== '') yield { type: 'reasoning-delta', index: dshIdx, text: entry.text }
      } else if (cb.type === 'tool_use') {
        sawToolUse = true
        const entry = {
          dshIdx,
          type: 'tool-call',
          id: String(cb.id || `toolu_${dshIdx}`),
          name: String(cb.name || ''),
          initialInput: cb.input && typeof cb.input === 'object' ? cb.input : {},
          argsJson: '',
          closed: false,
        }
        blocks.set(apiIdx, entry)
        yield { type: 'block-start', index: dshIdx, blockType: 'tool-call' }
      } else {
        const entry = { dshIdx, type: 'text', text: typeof cb.text === 'string' ? cb.text : '', closed: false }
        blocks.set(apiIdx, entry)
        yield { type: 'block-start', index: dshIdx, blockType: 'text' }
        if (entry.text !== '') yield { type: 'text-delta', index: dshIdx, text: entry.text }
      }
      return
    }

    if (type === 'content_block_delta') {
      const apiIdx = Number.isFinite(Number(payload.index)) ? Math.trunc(Number(payload.index)) : 0
      const entry = blocks.get(apiIdx)
      const delta = payload.delta ?? {}
      if (!entry) return
      if (delta.type === 'text_delta' && typeof delta.text === 'string' && delta.text !== '') {
        entry.text += delta.text
        yield { type: 'text-delta', index: entry.dshIdx, text: delta.text }
      } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string' && delta.thinking !== '') {
        entry.text += delta.thinking
        yield { type: 'reasoning-delta', index: entry.dshIdx, text: delta.thinking }
      } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
        entry.argsJson += delta.partial_json
      }
      return
    }

    if (type === 'content_block_stop') {
      const apiIdx = Number.isFinite(Number(payload.index)) ? Math.trunc(Number(payload.index)) : 0
      const entry = blocks.get(apiIdx)
      if (entry) yield* closeBlock(entry)
      return
    }

    if (type === 'message_delta') {
      if (typeof payload.delta?.stop_reason === 'string' && payload.delta.stop_reason !== '') {
        stopReason = payload.delta.stop_reason
      }
      if (payload.usage) {
        usage = mergeUsage(usage, payload.usage)
      }
    }
  }

  for await (const chunk of body) {
    if (emittedFinish) return
    buffer += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true })
    buffer = buffer.replace(/\r\n/g, '\n')
    let sep
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, sep)
      buffer = buffer.slice(sep + 2)
      let eventName = ''
      const dataLines = []
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim()
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
      }
      if (dataLines.length > 0) {
        yield* processFrame(eventName, dataLines.join('\n'))
        if (emittedFinish) return
      }
    }
  }

  if (!emittedFinish && buffer.trim()) {
    let eventName = ''
    const dataLines = []
    for (const line of buffer.replace(/\r\n/g, '\n').split('\n')) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
    if (dataLines.length > 0) {
      yield* processFrame(eventName, dataLines.join('\n'))
    }
  }

  if (emittedFinish) return
  for (const b of blocks.values()) yield* closeBlock(b)
  yield { type: 'usage', usage }
  yield { type: 'finish', reason: mapStopReason(stopReason, sawToolUse) }
}
