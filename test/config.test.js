import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ConfigStore,
  buildRequestHeaders,
  maskApiKey,
  normalizeConfig,
  resolveApiKey,
  resolveChatUrl,
  resolveMessagesUrl,
  resolveModelsUrl,
  sanitizeHeaders,
} from '../lib/config.js'
import { mergeFetchedModels, parseModelsPayload, sanitizeCatalog } from '../lib/models.js'

test('URL builders handle intl, cn, and custom base URLs without double /v1', () => {
  const intlAnth = normalizeConfig({ endpoint: 'intl', protocol: 'anthropic-messages' })
  assert.equal(resolveMessagesUrl(intlAnth), 'https://co.agentrouter.org/v1/messages')
  assert.equal(resolveModelsUrl(intlAnth), 'https://co.agentrouter.org/v1/models')

  const intlOpen = normalizeConfig({ endpoint: 'intl', protocol: 'openai-chat' })
  assert.equal(resolveChatUrl(intlOpen), 'https://co.agentrouter.org/v1/chat/completions')
  assert.equal(resolveModelsUrl(intlOpen), 'https://co.agentrouter.org/v1/models')

  const cnOpen = normalizeConfig({ endpoint: 'cn', protocol: 'openai-chat' })
  assert.equal(resolveChatUrl(cnOpen), 'https://agentrouter.org/v1/chat/completions')

  const customWithV1 = normalizeConfig({
    endpoint: 'custom',
    baseUrl: 'https://proxy.example.com/aggregate/openai/v1/',
    protocol: 'openai-chat',
  })
  assert.equal(resolveChatUrl(customWithV1), 'https://proxy.example.com/aggregate/openai/v1/chat/completions')
  assert.equal(resolveModelsUrl(customWithV1), 'https://proxy.example.com/aggregate/openai/v1/models')

  const customAnthV1 = normalizeConfig({
    endpoint: 'custom',
    baseUrl: 'https://proxy.example.com/v1',
    protocol: 'anthropic-messages',
  })
  assert.equal(resolveMessagesUrl(customAnthV1), 'https://proxy.example.com/v1/messages')
})

test('ConfigStore persists with 0600 permissions, masks keys, and ignores masked echoes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ar-cfg-'))
  try {
    const configPath = join(dir, 'config.json')
    const store = new ConfigStore({ configPath, env: {} })
    store.update({ apiKey: 'sk-ar-secret-1234567890', endpoint: 'cn' })

    const mode = statSync(configPath).mode & 0o777
    assert.equal(mode, 0o600)

    const pub = store.getPublic()
    assert.equal(pub.hasApiKey, true)
    assert.equal(pub.apiKeySource, 'config')
    assert.equal(pub.apiKeyMasked, 'sk-ar-••••7890')
    assert.equal('apiKey' in pub, false)

    // Sending back the masked string must not overwrite the real key.
    store.update({ apiKey: pub.apiKeyMasked, silentRetry: false })
    assert.equal(store.get().apiKey, 'sk-ar-secret-1234567890')
    assert.equal(store.get().silentRetry, false)

    // Clearing removes the saved key.
    store.update({ clearApiKey: true })
    assert.equal(store.get().apiKey, '')
    assert.equal(store.getPublic().hasApiKey, false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('resolveApiKey falls back to env var when config key is empty', () => {
  const cfg = normalizeConfig({ apiKey: '', apiKeyEnv: 'MY_AR_KEY' })
  const res = resolveApiKey(cfg, { MY_AR_KEY: 'sk-env-9999' })
  assert.deepEqual(res, { key: 'sk-env-9999', source: 'env', envName: 'MY_AR_KEY' })
  assert.equal(maskApiKey('short'), '••••••••')
})

test('sanitizeHeaders blocks CRLF injection and restricted headers', () => {
  const clean = sanitizeHeaders({
    'User-Agent': 'custom-cli/1.0',
    'Bad\r\nHeader': 'evil',
    'X-Evil': 'ok\r\nInjected: 1',
    Host: 'spoof.example',
    'Content-Length': '999',
  })
  assert.deepEqual(clean, { 'User-Agent': 'custom-cli/1.0' })
})

test('buildRequestHeaders respects authMode and customHeaders', () => {
  const anth = normalizeConfig({
    protocol: 'anthropic-messages',
    authMode: 'auto',
    customHeaders: { 'X-Custom-Client': 'dsh' },
  })
  const h1 = buildRequestHeaders(anth, 'anthropic-messages', 'sk-test')
  assert.equal(h1['x-api-key'], 'sk-test')
  assert.equal(h1.Authorization, undefined)
  assert.equal(h1['anthropic-version'], '2023-06-01')
  assert.equal(h1['X-Custom-Client'], 'dsh')

  const open = normalizeConfig({ protocol: 'openai-chat', authMode: 'both' })
  const h2 = buildRequestHeaders(open, 'openai-chat', 'sk-test')
  assert.equal(h2.Authorization, 'Bearer sk-test')
  assert.equal(h2['x-api-key'], 'sk-test')
})

test('default config matches official WorkBuddy docs endpoint, protocol, and models', () => {
  const cfg = normalizeConfig({})
  assert.equal(cfg.endpoint, 'cn')
  assert.equal(cfg.protocol, 'openai-chat')
  assert.equal(resolveChatUrl(cfg), 'https://agentrouter.org/v1/chat/completions')
  assert.equal(resolveMessagesUrl(cfg), 'https://agentrouter.org/v1/messages')
  assert.equal(resolveModelsUrl(cfg), 'https://agentrouter.org/v1/models')
  const ids = cfg.models.map((m) => m.id)
  for (const expected of ['claude-opus-5', 'claude-opus-4-8', 'deepseek-v4-flash', 'glm-5.3', 'gpt-5.6-sol', 'gpt-6-astra']) {
    assert.ok(ids.includes(expected), `missing official model ${expected}`)
  }
})

test('models sanitizeCatalog dedupes and mergeFetchedModels preserves custom entries', () => {
  const { entries, dropped } = sanitizeCatalog([
    { id: 'model-a', name: 'A' },
    { id: 'model-a', name: 'A dup' },
    { id: '', name: 'empty' },
  ])
  assert.equal(entries.length, 1)
  assert.equal(dropped.length, 2)

  const existing = [
    { id: 'm1', name: 'Custom M1', enabled: false, custom: false },
    { id: 'my-custom', name: 'Mine', enabled: true, custom: true },
  ]
  const remote = parseModelsPayload({ data: [{ id: 'm1' }, { id: 'm2', display_name: 'Model 2' }] })
  const merged = mergeFetchedModels(existing, remote)
  assert.equal(merged.length, 3)
  assert.equal(merged.find((m) => m.id === 'm1').enabled, false)
  assert.equal(merged.find((m) => m.id === 'm1').name, 'Custom M1')
  assert.equal(merged.find((m) => m.id === 'm2').name, 'Model 2')
  assert.equal(merged.find((m) => m.id === 'my-custom').custom, true)
})
