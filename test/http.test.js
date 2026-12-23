import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigStore } from '../lib/config.js'
import { MetricsTracker } from '../lib/adapter.js'
import { isAllowedRequest, registerAgentRouterRoutes } from '../lib/http.js'

function createMockWebServer() {
  const routes = new Map()
  return {
    routes,
    register(route) {
      routes.set(route.path, route.handler)
      return () => routes.delete(route.path)
    },
  }
}

async function invoke(routes, path, { method = 'GET', body, headers = {}, remoteAddress = '127.0.0.1' } = {}) {
  const handler = routes.get(path)
  assert.ok(handler, `missing route ${path}`)
  const req = new EventEmitter()
  req.method = method
  req.headers = headers
  req.socket = { remoteAddress }

  return await new Promise((resolve) => {
    const res = {
      status: 0,
      headers: {},
      writeHead(status, h) {
        this.status = status
        this.headers = h
      },
      end(data) {
        resolve({ status: this.status, headers: this.headers, body: data ? JSON.parse(data) : null })
      },
    }
    handler(req, res)
    process.nextTick(() => {
      if (body !== undefined) {
        req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'))
      }
      req.emit('end')
    })
  })
}

test('isAllowedRequest enforces loopback and safe origins', () => {
  assert.equal(isAllowedRequest({ socket: { remoteAddress: '127.0.0.1' }, headers: { origin: 'dsh-app://local' } }).ok, true)
  assert.equal(isAllowedRequest({ socket: { remoteAddress: '127.0.0.1' }, headers: { origin: 'http://127.0.0.1:3080' } }).ok, true)
  assert.equal(isAllowedRequest({ socket: { remoteAddress: '127.0.0.1' }, headers: { origin: 'https://evil.example' } }).ok, false)
  assert.equal(isAllowedRequest({ socket: { remoteAddress: '203.0.113.5' }, headers: {} }).ok, false)
})

test('HTTP routes handle status, config save, test, fetch-models, and clear logs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ar-http-'))
  try {
    const configStore = new ConfigStore({ configPath: join(dir, 'config.json'), env: {} })
    const metrics = new MetricsTracker()
    const ws = createMockWebServer()
    const dispose = registerAgentRouterRoutes(ws, {
      configStore,
      metrics,
      env: {},
      fetchFn: async (url) => {
        if (url.endsWith('/models')) {
          return new Response(JSON.stringify({ data: [{ id: 'claude-sonnet-4-6' }, { id: 'deepseek-r1' }] }), { status: 200 })
        }
        return new Response('nope', { status: 404 })
      },
    })

    // Cross-origin blocked
    const blocked = await invoke(ws.routes, '/plugins/agentrouter/status', {
      headers: { origin: 'https://attacker.example' },
    })
    assert.equal(blocked.status, 403)

    // Wrong method rejected
    const badMethod = await invoke(ws.routes, '/plugins/agentrouter/config', { method: 'GET' })
    assert.equal(badMethod.status, 405)

    // Save config + verify raw key never echoed
    const saved = await invoke(ws.routes, '/plugins/agentrouter/config', {
      method: 'POST',
      body: { apiKey: 'sk-http-secret-5678', endpoint: 'cn', protocol: 'openai-chat' },
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.body.config.endpoint, 'cn')
    assert.equal(saved.body.config.hasApiKey, true)
    assert.equal(JSON.stringify(saved.body).includes('sk-http-secret-5678'), false)

    // Test connection uses saved key when omitted
    const tested = await invoke(ws.routes, '/plugins/agentrouter/test', { method: 'POST', body: {} })
    assert.equal(tested.status, 200)
    assert.equal(tested.body.result.ok, true)
    assert.equal(tested.body.result.modelCount, 2)

    // Fetch models saves & returns merged list
    const fetched = await invoke(ws.routes, '/plugins/agentrouter/fetch-models', { method: 'POST', body: {} })
    assert.equal(fetched.status, 200)
    assert.equal(fetched.body.count, 2)

    // Clear logs
    const cleared = await invoke(ws.routes, '/plugins/agentrouter/logs/clear', { method: 'POST', body: {} })
    assert.equal(cleared.status, 200)
    assert.equal(cleared.body.metrics.logs.length, 0)

    dispose()
    assert.equal(ws.routes.size, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
