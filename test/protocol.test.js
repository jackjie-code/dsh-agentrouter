import test from 'node:test'
import assert from 'node:assert/strict'
import { buildOpenAIRequestBody, parseOpenAIStream } from '../lib/protocol-openai.js'
import { buildAnthropicRequestBody, parseAnthropicStream } from '../lib/protocol-anthropic.js'

async function* chunked(text, size = 13) {
  const enc = new TextEncoder()
  for (let i = 0; i < text.length; i += size) {
    yield enc.encode(text.slice(i, i + size))
  }
}

async function collect(iter) {
  const out = []
  for await (const item of iter) out.push(item)
  return out
}

test('OpenAI serializer handles system, legacy & v0.1.7 tool results, and tool schemas', async () => {
  const body = await buildOpenAIRequestBody(
    {
      system: 'You are helpful.',
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'check weather' }] },
        {
          role: 'assistant',
          content: [{ type: 'tool-call', id: 'call_1', name: 'get_weather', arguments: '{"city":"HZ"}' }],
        },
        // DSH 0.1.7+ style
        { role: 'tool', toolCallId: 'call_1', content: [{ type: 'text', text: 'Sunny 24C' }] },
        // DSH 0.1.x style
        {
          role: 'user',
          source: { kind: 'tool', callId: 'call_2' },
          content: [{ type: 'tool-result', toolCallId: 'call_2', content: [{ type: 'text', text: 'Done' }] }],
        },
      ],
      tools: [{ name: 'get_weather', description: 'Lookup weather', inputSchema: { type: 'object', properties: {} } }],
      reasoningEffort: 'high',
    },
    { id: 'deepseek-v3.2', defaultMaxTokens: 4096, reasoning: true },
  )

  assert.equal(body.model, 'deepseek-v3.2')
  assert.equal(body.reasoning_effort, 'high')
  assert.equal(body.messages[0].role, 'system')
  assert.equal(body.messages[2].tool_calls[0].id, 'call_1')
  assert.equal(body.messages[3].role, 'tool')
  assert.equal(body.messages[3].content, 'Sunny 24C')
  assert.equal(body.messages[4].role, 'tool')
  assert.equal(body.messages[4].tool_call_id, 'call_2')
  assert.equal(body.tools[0].function.name, 'get_weather')
})

test('OpenAI SSE parser streams reasoning, text, split tool_calls, and lossless usage', async () => {
  const sse = [
    'data: {"choices":[{"delta":{"reasoning_content":"Think "}}]}',
    'data: {"choices":[{"delta":{"reasoning_content":"deep."}}]}',
    'data: {"choices":[{"delta":{"content":"Hi "}}]}',
    'data: {"choices":[{"delta":{"content":"there"}}]}',
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"p\\":"}}]}}]}',
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"a.js\\"}"}}]}}]}',
    'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
    'data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":25,"prompt_tokens_details":{"cached_tokens":40}}}',
    'data: [DONE]',
    '',
  ].join('\n\n')

  const chunks = await collect(parseOpenAIStream(chunked(sse, 17)))
  assert.deepEqual(chunks[0], { type: 'block-start', index: 0, blockType: 'reasoning' })
  assert.equal(chunks[1].text, 'Think ')
  assert.equal(chunks[2].text, 'deep.')
  assert.deepEqual(chunks[3], { type: 'block-end', index: 0, block: { type: 'reasoning', text: 'Think deep.' } })
  assert.deepEqual(chunks[4], { type: 'block-start', index: 1, blockType: 'text' })
  assert.deepEqual(chunks[7], { type: 'block-end', index: 1, block: { type: 'text', text: 'Hi there' } })
  assert.deepEqual(chunks[8], { type: 'block-start', index: 2, blockType: 'tool-call' })
  assert.deepEqual(chunks[9], {
    type: 'block-end',
    index: 2,
    block: { type: 'tool-call', id: 'c1', name: 'read', arguments: '{"p":"a.js"}' },
  })
  assert.deepEqual(chunks[10], { type: 'usage', usage: { inputTokens: 100, outputTokens: 25, cacheReadTokens: 40 } })
  assert.deepEqual(chunks[11], { type: 'finish', reason: { kind: 'tool-calls' } })
  // Ensure no undefined values appear anywhere.
  assert.equal(JSON.stringify(chunks).includes('undefined'), false)
})

test('Anthropic serializer merges tool_result as user and enables thinking safely', async () => {
  const body = await buildAnthropicRequestBody(
    {
      system: 'Be concise.',
      maxTokens: 1024, // smaller than budget -> should auto-bump
      reasoningEffort: 'medium',
      messages: [
        { role: 'user', content: 'run tool' },
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'unsigned old thinking' },
            { type: 'tool-call', id: 'tu_1', name: 'ping', arguments: '{"host":"1.1.1.1"}' },
          ],
        },
        { role: 'tool', toolCallId: 'tu_1', content: [{ type: 'text', text: 'pong' }] },
      ],
      tools: [{ name: 'ping', description: 'Ping host', parameters: { type: 'object', properties: {} } }],
    },
    { id: 'claude-sonnet-4-6', defaultMaxTokens: 4096, reasoning: true },
  )

  assert.equal(body.system, 'Be concise.')
  assert.equal(body.thinking.type, 'enabled')
  assert.ok(body.max_tokens > body.thinking.budget_tokens)
  assert.equal(body.messages[1].content.length, 1) // historical reasoning skipped
  assert.equal(body.messages[1].content[0].type, 'tool_use')
  assert.equal(body.messages[2].role, 'user')
  assert.equal(body.messages[2].content[0].type, 'tool_result')
  assert.equal(body.messages[2].content[0].tool_use_id, 'tu_1')
})

test('Anthropic SSE parser emits thinking, text, tool_use, usage, and finish', async () => {
  const sse = [
    'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":50,"cache_read_input_tokens":12}}}',
    'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hmm"}}',
    'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}',
    'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Answer"}}',
    'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}',
    'event: content_block_start\ndata: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_9","name":"ls","input":{}}}',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\\"dir\\":\\".\\"}"}}',
    'event: content_block_stop\ndata: {"type":"content_block_stop","index":2}',
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":18}}',
    'event: message_stop\ndata: {"type":"message_stop"}',
    '',
  ].join('\n\n')

  const chunks = await collect(parseAnthropicStream(chunked(sse, 19)))
  assert.equal(chunks[0].blockType, 'reasoning')
  assert.equal(chunks[1].text, 'hmm')
  assert.equal(chunks[3].blockType, 'text')
  assert.equal(chunks[4].text, 'Answer')
  assert.equal(chunks[6].blockType, 'tool-call')
  assert.deepEqual(chunks[7].block, { type: 'tool-call', id: 'toolu_9', name: 'ls', arguments: '{"dir":"."}' })
  assert.deepEqual(chunks[8], { type: 'usage', usage: { inputTokens: 50, outputTokens: 18, cacheReadTokens: 12 } })
  assert.deepEqual(chunks[9], { type: 'finish', reason: { kind: 'tool-calls' } })
})

test('Anthropic SSE parser emits finish error on error event', async () => {
  const sse = 'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"busy"}}\n\n'
  const chunks = await collect(parseAnthropicStream(chunked(sse, 11)))
  const fin = chunks.find((c) => c.type === 'finish')
  assert.equal(fin.reason.kind, 'error')
  assert.equal(fin.reason.failure.code, 'overloaded_error')
  assert.equal(fin.reason.failure.message, 'busy')
})
