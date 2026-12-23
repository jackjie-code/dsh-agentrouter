// OpenAI Chat Completions protocol adapter: request serialization + SSE parser.
// Emits strict DSH StreamChunk objects (no undefined fields).

export function extractSystemText(system) {
  if (typeof system === 'string') return system
  if (Array.isArray(system)) {
    return system
      .map((part) => (typeof part === 'string' ? part : (part?.type === 'text' && typeof part.text === 'string' ? part.text : '')))
      .filter(Boolean)
      .join('\n')
  }
  return ''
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

function flattenToolResultText(blockOrMsg) {
  const parts = []
  const walk = (node) => {
    if (!node) return
    if (typeof node === 'string') {
      parts.push(node)
      return
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item)
      return
    }
    if (typeof node === 'object') {
      if (node.type === 'text' && typeof node.text === 'string') parts.push(node.text)
      else if (node.type === 'tool-result') walk(node.content ?? node.result ?? node.output)
      else if (typeof node.content === 'string') parts.push(node.content)
      else if (Array.isArray(node.content)) walk(node.content)
    }
  }
  walk(blockOrMsg)
  return parts.join('\n')
}

async function resolveImageDataUrl(block, readImage) {
  if (typeof block?.url === 'string' && block.url) return block.url
  if (typeof block?.data === 'string' && block.data) {
    const mediaType = block.mediaType || block.mimeType || 'image/png'
    return block.data.startsWith('data:') ? block.data : `data:${mediaType};base64,${block.data}`
  }
  const ref = block?.attachment && typeof block.attachment === 'object' ? block.attachment : block
  if (typeof readImage === 'function' && ref && typeof ref.attachmentId === 'string') {
    const bytes = await readImage(ref)
    if (bytes && bytes.byteLength > 0) {
      const mediaType = ref.mediaType || ref.mimeType || 'image/png'
      const b64 = Buffer.from(bytes).toString('base64')
      return `data:${mediaType};base64,${b64}`
    }
  }
  return null
}

export async function serializeOpenAIMessages(options, deps = {}) {
  const messages = []
  const sys = extractSystemText(options.system)
  if (sys) messages.push({ role: 'system', content: sys })

  for (const m of options.messages ?? []) {
    if (!m || typeof m !== 'object') continue

    if (m.role === 'system') {
      const t = extractSystemText(m.content)
      if (t) messages.push({ role: 'system', content: t })
      continue
    }

    if (isToolResultMessage(m)) {
      const blocks = Array.isArray(m.content) ? m.content : []
      const trBlocks = blocks.filter((b) => b && b.type === 'tool-result')
      if (trBlocks.length > 0) {
        for (const tr of trBlocks) {
          messages.push({
            role: 'tool',
            tool_call_id: extractToolCallId(m, tr) || 'call_unknown',
            content: flattenToolResultText(tr),
          })
        }
      } else {
        messages.push({
          role: 'tool',
          tool_call_id: extractToolCallId(m, null) || 'call_unknown',
          content: flattenToolResultText(m.content),
        })
      }
      continue
    }

    if (m.role === 'assistant') {
      const blocks = Array.isArray(m.content) ? m.content : []
      if (typeof m.content === 'string') {
        messages.push({ role: 'assistant', content: m.content })
        continue
      }
      const textParts = []
      const reasoningParts = []
      const toolCalls = []
      for (const b of blocks) {
        if (!b || typeof b !== 'object') continue
        if (b.type === 'text' && typeof b.text === 'string') {
          textParts.push(b.text)
        } else if ((b.type === 'reasoning' || b.type === 'thinking') && typeof b.text === 'string') {
          reasoningParts.push(b.text)
        } else if (b.type === 'tool-call') {
          const args = typeof b.arguments === 'string'
            ? b.arguments
            : JSON.stringify(b.arguments ?? b.input ?? {})
          toolCalls.push({
            id: String(b.id || `call_${toolCalls.length}`),
            type: 'function',
            function: {
              name: String(b.name || ''),
              arguments: args,
            },
          })
        }
      }
      const msg = {
        role: 'assistant',
        content: textParts.length > 0 ? textParts.join('') : (toolCalls.length > 0 ? null : ''),
      }
      if (toolCalls.length > 0) msg.tool_calls = toolCalls
      if (reasoningParts.length > 0 && deps.includeReasoningContent === true) {
        msg.reasoning_content = reasoningParts.join('')
      }
      messages.push(msg)
      continue
    }

    // user message (text + optional images)
    if (typeof m.content === 'string') {
      messages.push({ role: 'user', content: m.content })
      continue
    }
    const blocks = Array.isArray(m.content) ? m.content : []
    const parts = []
    let hasImage = false
    for (const b of blocks) {
      if (!b || typeof b !== 'object') continue
      if (b.type === 'text' && typeof b.text === 'string') {
        parts.push({ type: 'text', text: b.text })
      } else if (b.type === 'image') {
        const url = await resolveImageDataUrl(b, deps.readImage)
        if (url) {
          hasImage = true
          parts.push({ type: 'image_url', image_url: { url } })
        }
      }
    }
    if (!hasImage) {
      messages.push({
        role: 'user',
        content: parts.map((p) => p.text).join('\n'),
      })
    } else {
      messages.push({ role: 'user', content: parts })
    }
  }

  return messages
}

export function serializeOpenAITools(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined
  return tools
    .filter((t) => t && typeof t.name === 'string' && t.name.trim() !== '')
    .map((t) => {
      const schema = t.parameters ?? t.inputSchema ?? t.schema ?? { type: 'object', properties: {} }
      const fn = {
        name: t.name,
        parameters: schema,
      }
      if (typeof t.description === 'string' && t.description !== '') {
        fn.description = t.description
      }
      return { type: 'function', function: fn }
    })
}

export async function buildOpenAIRequestBody(options, modelInfo, deps = {}) {
  const messages = await serializeOpenAIMessages(options, deps)
  const body = {
    model: modelInfo.id,
    messages,
    stream: true,
    stream_options: { include_usage: true },
  }
  const maxTokens = options.maxTokens ?? modelInfo.defaultMaxTokens
  if (typeof maxTokens === 'number' && maxTokens > 0) {
    body.max_tokens = Math.trunc(maxTokens)
  }
  if (typeof options.temperature === 'number' && Number.isFinite(options.temperature)) {
    body.temperature = options.temperature
  }
  if (typeof options.topP === 'number' && Number.isFinite(options.topP)) {
    body.top_p = options.topP
  }
  if (Array.isArray(options.stop) && options.stop.length > 0) {
    body.stop = options.stop
  }
  const tools = serializeOpenAITools(options.tools)
  if (tools) body.tools = tools

  const effort = options.reasoningEffort ?? options.reasoning?.effort
  if (typeof effort === 'string' && effort.trim() !== '' && modelInfo.reasoning) {
    body.reasoning_effort = effort.trim()
  }
  return body
}

function buildUsage(u) {
  if (!u || typeof u !== 'object') return null
  const inputTokens = Number.isFinite(Number(u.prompt_tokens)) ? Math.max(0, Math.trunc(Number(u.prompt_tokens))) : 0
  const outputTokens = Number.isFinite(Number(u.completion_tokens)) ? Math.max(0, Math.trunc(Number(u.completion_tokens))) : 0
  const usage = { inputTokens, outputTokens }
  const cached = Number(u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens)
  if (Number.isFinite(cached) && cached > 0) {
    usage.cacheReadTokens = Math.trunc(cached)
  }
  return usage
}

function mapFinishReason(reason, sawToolCalls) {
  if (reason === 'tool_calls' || reason === 'function_call' || sawToolCalls) return { kind: 'tool-calls' }
  if (reason === 'length') return { kind: 'length' }
  return { kind: 'stop' }
}

/**
 * Parse an SSE ReadableStream/async iterable of Uint8Array from an OpenAI
 * Chat Completions response into DSH StreamChunks.
 */
export async function* parseOpenAIStream(body, options = {}) {
  const toToolCallId = options.toToolCallId ?? ((id) => id)
  const decoder = new TextDecoder()
  let buffer = ''
  let nextIdx = 0
  let openBlock = null // { type: 'text'|'reasoning', index, text }
  const toolCalls = new Map() // delta index -> { id, name, arguments }
  let finishReason = null
  let lastUsage = null
  let emittedFinish = false

  const closeOpen = function* () {
    if (!openBlock) return
    const blk = openBlock.type === 'text'
      ? { type: 'text', text: openBlock.text }
      : { type: 'reasoning', text: openBlock.text }
    yield { type: 'block-end', index: openBlock.index, block: blk }
    openBlock = null
  }

  const ensureOpen = function* (type) {
    if (openBlock && openBlock.type === type) return
    yield* closeOpen()
    const index = nextIdx++
    openBlock = { type, index, text: '' }
    yield { type: 'block-start', index, blockType: type }
  }

  const processEventData = function* (raw) {
    const trimmed = raw.trim()
    if (!trimmed) return
    if (trimmed === '[DONE]') return
    let payload
    try {
      payload = JSON.parse(trimmed)
    } catch {
      return
    }
    if (payload.error) {
      const msg = typeof payload.error === 'string'
        ? payload.error
        : (payload.error.message || JSON.stringify(payload.error))
      const code = String(payload.error.code || payload.error.type || 'PROVIDER_ERROR')
      yield* closeOpen()
      if (lastUsage) yield { type: 'usage', usage: lastUsage }
      yield { type: 'finish', reason: { kind: 'error', failure: { message: msg, code } } }
      emittedFinish = true
      return
    }
    if (payload.usage) {
      const u = buildUsage(payload.usage)
      if (u) lastUsage = u
    }
    const choices = Array.isArray(payload.choices) ? payload.choices : []
    for (const ch of choices) {
      const delta = ch?.delta
      if (delta && typeof delta === 'object') {
        const reasoningText = typeof delta.reasoning_content === 'string'
          ? delta.reasoning_content
          : (typeof delta.reasoning === 'string' ? delta.reasoning : '')
        if (reasoningText !== '') {
          yield* ensureOpen('reasoning')
          openBlock.text += reasoningText
          yield { type: 'reasoning-delta', index: openBlock.index, text: reasoningText }
        }

        if (typeof delta.content === 'string' && delta.content !== '') {
          yield* ensureOpen('text')
          openBlock.text += delta.content
          yield { type: 'text-delta', index: openBlock.index, text: delta.content }
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = Number.isFinite(Number(tc?.index)) ? Math.trunc(Number(tc.index)) : 0
            let acc = toolCalls.get(idx)
            if (!acc) {
              acc = { id: '', name: '', arguments: '' }
              toolCalls.set(idx, acc)
            }
            if (typeof tc?.id === 'string' && tc.id !== '') acc.id = tc.id
            if (typeof tc?.function?.name === 'string' && tc.function.name !== '') acc.name += tc.function.name
            if (typeof tc?.function?.arguments === 'string' && tc.function.arguments !== '') acc.arguments += tc.function.arguments
          }
        }
      }
      if (typeof ch?.finish_reason === 'string' && ch.finish_reason !== '') {
        finishReason = ch.finish_reason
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
      const dataLines = []
      for (const line of frame.split('\n')) {
        if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart())
        }
      }
      if (dataLines.length > 0) {
        yield* processEventData(dataLines.join('\n'))
        if (emittedFinish) return
      }
    }
  }

  // Flush trailing frame if stream ended without blank line.
  if (!emittedFinish && buffer.trim()) {
    const dataLines = []
    for (const line of buffer.replace(/\r\n/g, '\n').split('\n')) {
      if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
    if (dataLines.length > 0) {
      yield* processEventData(dataLines.join('\n'))
    }
  }

  if (emittedFinish) return
  yield* closeOpen()

  // Emit accumulated tool calls in index order.
  const orderedCalls = Array.from(toolCalls.entries()).sort((a, b) => a[0] - b[0])
  for (const [tcIdx, acc] of orderedCalls) {
    const index = nextIdx++
    const id = acc.id || `call_${tcIdx}`
    yield { type: 'block-start', index, blockType: 'tool-call' }
    yield {
      type: 'block-end',
      index,
      block: {
        type: 'tool-call',
        id: toToolCallId(id),
        name: acc.name || 'unknown_tool',
        arguments: acc.arguments || '{}',
      },
    }
  }

  yield { type: 'usage', usage: lastUsage ?? { inputTokens: 0, outputTokens: 0 } }
  yield { type: 'finish', reason: mapFinishReason(finishReason, orderedCalls.length > 0) }
}
