import test from 'node:test'
import assert from 'node:assert/strict'
import { MetricsTracker, createAgentRouterAdapter, extractErrorMessage, testConnection, fetchRemoteModels } from '../lib/adapter.js'
import { normalizeConfig } from '../lib/config.js'

class BaseAdapter {}
class FakeLlmError extends Error {
  constructor(message, code) {
    super(message)
    this.code = code
  }
}

function sseResponse(text, status = 200) {
  const enc = new TextEncoder()
  const stream = new ReadableStream({
    start(ctrl) {
      ctrl.enqueue(enc.encode(text))
      ctrl.close()
    },
  })
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

async function collect(iter) {
  const out = []
  for await (const c of iter) out.push(c)
  return out
}

test('adapter listModels filters disabled entries and prepareCall binds model', async () => {
  const cfg = normalizeConfig({
    apiKey: 'sk-test-1234',
    models: [
      { id: 'm-enabled', name: 'Enabled', enabled: true, contextWindow: 64000, maxTokens: 4096 },
      { id: 'm-disabled', name: 'Disabled', enabled: false },
    ],
  })
  const adapter = createAgentRouterAdapter(BaseAdapter, FakeLlmError, {
    getConfig: () => cfg,
    fetchFn: async () => sseResponse('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\n'),
  })

  assert.deepEqual(adapter.providerInfo('agentrouter'), { id: 'agentrouter', name: 'AgentRouter' })
  const list = await adapter.listModels('agentrouter')
  assert.equal(list.length, 1)
  assert.equal(list[0].id, 'm-enabled')

  const prepared = await adapter.prepareCall('agentrouter', 'm-disabled')
  assert.equal(prepared.model.id, 'm-disabled')
})

test('adapter retries transient 503 when silentRetry is enabled and records metrics without secret', async () => {
  let calls = 0
  const metrics = new MetricsTracker()
  const cfg = normalizeConfig({
    endpoint: 'intl',
    protocol: 'openai-chat',
    apiKey: 'sk-secret-do-not-log',
    silentRetry: true,
    maxRetries: 2,
  })
  const adapter = createAgentRouterAdapter(BaseAdapter, FakeLlmError, {
    getConfig: () => cfg,
    metrics,
    fetchFn: async () => {
      calls++
      if (calls === 1) {
        return new Response(JSON.stringify({ error: { message: 'temp unavailable' } }), {
          status: 503,
          headers: { 'Retry-After': '0' },
        })
      }
      return sseResponse(
        'data: {"choices":[{"delta":{"content":"hello"},"finish_reason":"stop"}]}\n\n' +
        'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5}}\n\n',
      )
    },
  })

  const chunks = await collect(adapter.stream({ model: 'deepseek-v3.2', messages: [{ role: 'user', content: 'hi' }] }))
  assert.equal(calls, 2)
  assert.equal(chunks.find((c) => c.type === 'text-delta')?.text, 'hello')
  assert.equal(chunks.find((c) => c.type === 'finish')?.reason.kind, 'stop')

  const snap = metrics.snapshot()
  assert.equal(snap.totalRequests, 1)
  assert.equal(snap.successRequests, 1)
  assert.equal(snap.inputTokens, 10)
  assert.equal(snap.outputTokens, 5)
  assert.equal(snap.logs[0].retries, 1)
  assert.equal(JSON.stringify(snap).includes('sk-secret-do-not-log'), false)
})

test('adapter respects AbortSignal cleanly', async () => {
  const controller = new AbortController()
  const cfg = normalizeConfig({ protocol: 'openai-chat', apiKey: 'sk-test' })
  const adapter = createAgentRouterAdapter(BaseAdapter, FakeLlmError, {
    getConfig: () => cfg,
    fetchFn: async (_url, init) => {
      controller.abort()
      init.signal.throwIfAborted()
    },
  })
  const chunks = await collect(adapter.stream({
    model: 'deepseek-v3.2',
    messages: [{ role: 'user', content: 'hi' }],
    signal: controller.signal,
  }))
  const fin = chunks.find((c) => c.type === 'finish')
  assert.equal(fin.reason.kind, 'aborted')
})

test('testConnection falls back from 404 /models to POST probe', async () => {
  const seen = []
  const cfg = normalizeConfig({ endpoint: 'intl', protocol: 'anthropic-messages', apiKey: 'sk-test' })
  const res = await testConnection(cfg, {
    fetch: async (url, init) => {
      seen.push({ url, method: init.method })
      if (init.method === 'GET') return new Response('not found', { status: 404 })
      return new Response(JSON.stringify({ id: 'msg_1' }), { status: 200 })
    },
  })
  assert.equal(res.ok, true)
  assert.equal(res.method, 'POST probe')
  assert.equal(seen.length, 2)
  assert.equal(seen[0].url, 'https://co.agentrouter.org/v1/models')
  assert.equal(seen[1].url, 'https://co.agentrouter.org/v1/messages')
})

test('adapter auto-routes OpenAI-only model (gpt-5.6-sol) when global protocol is anthropic-messages', async () => {
  let seenUrl = ''
  const cfg = normalizeConfig({
    endpoint: 'cn',
    protocol: 'anthropic-messages',
    apiKey: 'sk-test',
  })
  const adapter = createAgentRouterAdapter(BaseAdapter, FakeLlmError, {
    getConfig: () => cfg,
    fetchFn: async (url) => {
      seenUrl = url
      return sseResponse('data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\n')
    },
  })
  const chunks = await collect(adapter.stream({ model: 'gpt-5.6-sol', messages: [{ role: 'user', content: '只回复 OK' }] }))
  assert.equal(seenUrl, 'https://agentrouter.org/v1/chat/completions')
  assert.equal(chunks.find((c) => c.type === 'text-delta')?.text, 'OK')
})

test('extractErrorMessage distinguishes 403 model permission error from invalid API key', () => {
  const msg = extractErrorMessage(
    403,
    JSON.stringify({ error: { message: '该令牌无权访问模型 deepseek-v4-flash' } }),
  )
  assert.ok(msg.includes('无权访问此模型'))
  assert.ok(msg.includes('同步远程 /models'))
  assert.ok(!msg.includes('请检查 API Key 是否有效'))
})

test('fetchRemoteModels parses /v1/models payload', async () => {
  const cfg = normalizeConfig({ endpoint: 'cn', protocol: 'openai-chat', apiKey: 'sk-test' })
  const res = await fetchRemoteModels(cfg, {
    fetch: async () => new Response(JSON.stringify({ data: [{ id: 'claude-opus-5' }, { id: 'deepseek-v4-flash' }] }), { status: 200 }),
  })
  assert.equal(res.models.length, 2)
})
