import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

function loadClientBundle() {
  const code = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  let loaded = null
  const mockReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: (v) => ({ current: v }),
    Fragment: Symbol('Fragment'),
  }
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(spec) {
          loaded = spec
        },
      },
    },
    document: {
      head: {
        appendChild() {},
      },
      getElementById() {
        return null
      },
      createElement() {
        return {
          id: '',
          textContent: '',
          parentNode: null,
          setAttribute() {},
          remove() {},
        }
      },
    },
    fetch: async () => ({ ok: true, json: async () => ({}) }),
    navigator: {},
    URL,
  }
  runInNewContext(code, sandbox)
  assert.ok(loaded, 'window.__ModuleLoader__.load was called')
  assert.equal(loaded.id, 'dsh-agentrouter')
  const mod = loaded.factory((id) => {
    if (id === 'react') return mockReact
    throw new Error(`unexpected require: ${id}`)
  })
  return mod
}

test('client bundle registers main, sidebar.panellist, and settings.section cleanly', () => {
  const mod = loadClientBundle()
  assert.equal(mod.name, 'dsh-agentrouter-client')
  assert.deepEqual([...mod.inject], ['slots'])

  const injectedSlots = []
  const registered = []
  const cleanups = []
  const effects = []

  const ctx = {
    effect(fn) {
      effects.push(fn())
    },
    slots: {
      inject(slotName, cb) {
        injectedSlots.push(slotName)
        const d = cb()
        cleanups.push(d)
        return d
      },
      register(opts, comp) {
        registered.push({ opts, comp })
        return () => {
          opts.__disposed = true
        }
      },
    },
  }

  mod.apply(ctx)
  assert.deepEqual([...injectedSlots], ['main', 'sidebar.panellist', 'settings.section'])
  assert.equal(registered.length, 3)

  const sidebarReg = registered.find((r) => r.opts.name === 'sidebar.panellist')
  assert.equal(sidebarReg.opts.id, 'agentrouter-panel')
  assert.equal(sidebarReg.opts.label, 'AgentRouter')

  const mainReg = registered.find((r) => r.opts.name === 'main')
  assert.equal(mainReg.opts.key, 'agentrouter-panel')

  const settingsReg = registered.find((r) => r.opts.name === 'settings.section')
  assert.equal(settingsReg.opts.id, 'agentrouter')

  // Icon component renders crisp SVG element
  const iconEl = sidebarReg.comp({ size: 18 })
  assert.equal(iconEl.type, 'svg')
  assert.equal(iconEl.props.width, 18)

  // Clean teardown
  for (const eff of effects) if (typeof eff === 'function') eff()
  assert.equal(registered.every((r) => r.opts.__disposed === true), true)
})

test('client preview URL and patch snippet helpers work accurately', () => {
  const mod = loadClientBundle()
  const { computePreviewUrl, buildPatchSnippet } = mod.__internals
  assert.equal(
    computePreviewUrl({ endpoint: 'intl', protocol: 'anthropic-messages' }),
    'https://co.agentrouter.org/v1/messages',
  )
  assert.equal(
    computePreviewUrl({ endpoint: 'cn', protocol: 'openai-chat' }),
    'https://agentrouter.org/v1/chat/completions',
  )
  assert.equal(
    computePreviewUrl({ endpoint: 'custom', baseUrl: 'https://gw.test/v1/', protocol: 'openai-chat' }),
    'https://gw.test/v1/chat/completions',
  )
  const patch = buildPatchSnippet({
    enabled: true,
    endpoint: 'intl',
    protocol: 'anthropic-messages',
    apiKeyEnv: 'AGENTROUTER_API_KEY',
    silentRetry: true,
  })
  assert.ok(patch.includes('id: dsh-agentrouter'))
  assert.ok(patch.includes('endpoint: intl'))
})
