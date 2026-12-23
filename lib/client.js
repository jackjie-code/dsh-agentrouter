/* dsh-agentrouter browser client — registers a left sidebar panel entry
 * (sidebar.panellist + main) and a Settings section shortcut. */
window.__ModuleLoader__.load({
  id: 'dsh-agentrouter',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const { createElement: h, useState, useEffect, useCallback, useRef, Fragment } = React

    const PLUGIN_ID = 'dsh-agentrouter'
    const PANEL_ID = 'agentrouter-panel'
    const STYLE_ID = 'dsh-agentrouter-style'
    const API_BASE = '/plugins/agentrouter'

    const CSS = `
.ar-root {
  height: 100%;
  overflow-y: auto;
  background: var(--dsw-alias-bg-base, #ffffff);
  color: var(--dsw-alias-label-primary, #111827);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
  font-size: 13px;
  line-height: 1.5;
  box-sizing: border-box;
}
.ar-root * { box-sizing: border-box; }
.ar-root.ar-embedded { height: auto; background: transparent; }
.ar-page {
  width: min(980px, 100%);
  margin: 0 auto;
  padding: var(--dsh-frame-top-clearance, 42px) 24px 56px;
}
.ar-root.ar-embedded .ar-page { padding: 4px 0 24px; width: 100%; }

.ar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 18px;
  flex-wrap: wrap;
}
.ar-brand {
  display: flex;
  align-items: center;
  gap: 12px;
}
.ar-logo {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, #0f172a, #1e293b);
  color: #38bdf8;
  border: 1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.25));
  flex-shrink: 0;
}
.ar-title-group h1 {
  margin: 0;
  font-size: 18px;
  font-weight: 650;
  letter-spacing: -0.02em;
  display: flex;
  align-items: center;
  gap: 8px;
}
.ar-subtitle {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #64748b);
}
.ar-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2, rgba(148, 163, 184, 0.14));
  color: var(--dsw-alias-label-secondary, #475569);
  border: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.22));
}
.ar-badge.ok {
  color: var(--dsw-alias-state-success-primary, #16a34a);
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 35%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 10%, transparent);
}
.ar-badge.warn {
  color: var(--dsw-alias-state-warn-primary, #d97706);
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 35%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 10%, transparent);
}
.ar-badge.err {
  color: var(--dsw-alias-state-error-primary, #dc2626);
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 35%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 10%, transparent);
}
.ar-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
}
.ar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ar-tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.25));
  margin-bottom: 18px;
  overflow-x: auto;
}
.ar-tab {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #64748b);
  font: inherit;
  font-weight: 500;
  padding: 9px 14px;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  white-space: nowrap;
  transition: color 0.15s, border-color 0.15s;
}
.ar-tab:hover { color: var(--dsw-alias-label-primary, #0f172a); }
.ar-tab.active {
  color: var(--dsw-alias-brand-primary, #2563eb);
  border-bottom-color: var(--dsw-alias-brand-primary, #2563eb);
}

.ar-card {
  background: var(--dsw-alias-bg-layer-1, #f8fafc);
  border: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.25));
  border-radius: 12px;
  padding: 16px 18px;
  margin-bottom: 14px;
}
.ar-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}
.ar-card-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
}
.ar-card-desc {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #64748b);
}

.ar-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.ar-grid-3 {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.ar-grid-4 {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 720px) {
  .ar-grid-2, .ar-grid-3, .ar-grid-4 { grid-template-columns: 1fr; }
}

.ar-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 12px;
}
.ar-field:last-child { margin-bottom: 0; }
.ar-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary, #475569);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ar-hint {
  font-size: 11.5px;
  color: var(--dsw-alias-label-tertiary, #64748b);
}
.ar-input, .ar-select, .ar-textarea {
  width: 100%;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.35));
  background: var(--dsw-alias-bg-base, #ffffff);
  color: var(--dsw-alias-label-primary, #0f172a);
  font: inherit;
  outline: none;
  transition: border-color 0.15s;
}
.ar-input:focus, .ar-select:focus, .ar-textarea:focus {
  border-color: var(--dsw-alias-brand-primary, #2563eb);
}
.ar-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}

.ar-preset-card {
  text-align: left;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.3));
  background: var(--dsw-alias-bg-base, #ffffff);
  color: inherit;
  cursor: pointer;
  font: inherit;
  transition: border-color 0.15s, background 0.15s;
}
.ar-preset-card:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(148, 163, 184, 0.08));
}
.ar-preset-card.active {
  border-color: var(--dsw-alias-brand-primary, #2563eb);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 8%, var(--dsw-alias-bg-base, #ffffff));
}
.ar-preset-card strong { display: block; font-size: 12.5px; margin-bottom: 2px; }
.ar-preset-card span { display: block; font-size: 11px; color: var(--dsw-alias-label-tertiary, #64748b); }

.ar-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 13px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.35));
  background: var(--dsw-alias-bg-base, #ffffff);
  color: var(--dsw-alias-label-primary, #0f172a);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s, border-color 0.15s, opacity 0.15s;
}
.ar-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(148, 163, 184, 0.12));
}
.ar-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.ar-btn-primary {
  background: var(--dsw-alias-brand-primary, #2563eb);
  border-color: var(--dsw-alias-brand-primary, #2563eb);
  color: #ffffff;
}
.ar-btn-primary:hover:not(:disabled) { filter: brightness(1.06); background: var(--dsw-alias-brand-primary, #2563eb); }
.ar-btn-danger {
  color: var(--dsw-alias-state-error-primary, #dc2626);
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 35%, transparent);
}
.ar-btn-sm { padding: 4px 9px; font-size: 11.5px; border-radius: 6px; }

.ar-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ar-row-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.ar-switch {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  user-select: none;
  font-size: 12.5px;
}
.ar-switch input {
  width: 15px;
  height: 15px;
  accent-color: var(--dsw-alias-brand-primary, #2563eb);
  cursor: pointer;
}

.ar-banner {
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 12px;
  margin-bottom: 14px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.3));
  background: var(--dsw-alias-bg-layer-2, rgba(148, 163, 184, 0.1));
  word-break: break-word;
}
.ar-banner.ok {
  color: var(--dsw-alias-state-success-primary, #15803d);
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 35%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 8%, transparent);
}
.ar-banner.err {
  color: var(--dsw-alias-state-error-primary, #dc2626);
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 35%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 8%, transparent);
}

.ar-url-preview {
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, rgba(148, 163, 184, 0.12));
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary, #475569);
  word-break: break-all;
}

.ar-model-item {
  border: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.24));
  border-radius: 10px;
  background: var(--dsw-alias-bg-base, #ffffff);
  padding: 10px 12px;
  margin-bottom: 8px;
}
.ar-model-item.disabled { opacity: 0.65; }
.ar-model-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #64748b);
}
.ar-chip {
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2, rgba(148, 163, 184, 0.14));
  color: var(--dsw-alias-label-secondary, #475569);
  font-size: 10.5px;
}
.ar-chip.accent {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 14%, transparent);
  color: var(--dsw-alias-brand-primary, #2563eb);
}

.ar-kpi {
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--dsw-alias-bg-base, #ffffff);
  border: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.24));
}
.ar-kpi span { display: block; font-size: 11.5px; color: var(--dsw-alias-label-secondary, #64748b); }
.ar-kpi strong { display: block; font-size: 20px; font-weight: 650; margin-top: 3px; letter-spacing: -0.02em; }

.ar-table-wrap { overflow-x: auto; }
.ar-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.ar-table th, .ar-table td {
  text-align: left;
  padding: 8px 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(148, 163, 184, 0.2));
  vertical-align: top;
}
.ar-table th {
  font-size: 11px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary, #64748b);
  white-space: nowrap;
}
.ar-pre {
  margin: 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-base, #0f172a);
  border: 1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.25));
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11.5px;
  overflow-x: auto;
  white-space: pre;
}
`

    function AgentRouterMark({ size = 18 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.85,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('path', { d: 'M4 12h4l3-6 3 12 3-6h3' }),
        h('circle', { cx: 3.5, cy: 12, r: 1.5, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 20.5, cy: 12, r: 1.5, fill: 'currentColor', stroke: 'none' }),
      )
    }

    async function apiRequest(path, options = {}) {
      const init = {
        method: options.method || 'GET',
        credentials: 'same-origin',
        headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      }
      const res = await fetch(API_BASE + path, init)
      let data = null
      try {
        data = await res.json()
      } catch {}
      if (!res.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`)
      }
      return data
    }

    function computePreviewUrl(draft) {
      if (!draft) return ''
      const base = draft.endpoint === 'custom'
        ? String(draft.baseUrl || '').trim().replace(/\/+$/, '')
        : draft.endpoint === 'intl'
          ? (draft.protocol === 'openai-chat' ? 'https://co.agentrouter.org/v1' : 'https://co.agentrouter.org')
          : (draft.protocol === 'openai-chat' ? 'https://agentrouter.org/v1' : 'https://agentrouter.org')
      if (!base) return '请先填写自定义 Base URL'
      if (draft.protocol === 'openai-chat') {
        if (/\/chat\/completions$/i.test(base)) return base
        return /\/v1$/i.test(base) ? `${base}/chat/completions` : `${base}/v1/chat/completions`
      }
      if (/\/messages$/i.test(base)) return base
      return `${base.replace(/\/v1\/?$/i, '')}/v1/messages`
    }

    function makeDraftFromConfig(cfg) {
      return {
        enabled: cfg.enabled !== false,
        endpoint: cfg.endpoint || 'cn',
        baseUrl: cfg.baseUrl || '',
        protocol: cfg.protocol || 'openai-chat',
        apiKey: '',
        apiKeyEnv: cfg.apiKeyEnv || 'AGENTROUTER_API_KEY',
        authMode: cfg.authMode || 'auto',
        headerPreset: cfg.headerPreset || 'default',
        customHeaders: { ...(cfg.customHeaders || {}) },
        silentRetry: cfg.silentRetry !== false,
        maxRetries: cfg.maxRetries ?? 2,
        timeoutMs: cfg.timeoutMs ?? 120000,
        contextWindowDefault: cfg.contextWindowDefault ?? 200000,
        maxTokensDefault: cfg.maxTokensDefault ?? 8192,
        defaultModel: cfg.defaultModel || '',
        models: Array.isArray(cfg.models) ? cfg.models.map((m) => ({ ...m, efforts: [...(m.efforts || [])] })) : [],
      }
    }

    function formatTime(iso) {
      if (!iso) return '-'
      try {
        const d = new Date(iso)
        return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
      } catch {
        return iso
      }
    }

    function buildPatchSnippet(draft) {
      const lines = [
        '- id: dsh-agentrouter',
        '  name: dsh-agentrouter',
        '  config:',
        `    enabled: ${draft.enabled ? 'true' : 'false'}`,
        `    endpoint: ${draft.endpoint}`,
      ]
      if (draft.endpoint === 'custom' && draft.baseUrl) {
        lines.push(`    baseUrl: "${draft.baseUrl}"`)
      }
      lines.push(`    protocol: ${draft.protocol}`)
      lines.push(`    apiKeyEnv: ${draft.apiKeyEnv || 'AGENTROUTER_API_KEY'}`)
      lines.push(`    silentRetry: ${draft.silentRetry ? 'true' : 'false'}`)
      return lines.join('\n')
    }

    function AgentRouterConsole({ embedded = false }) {
      const [tab, setTab] = useState('connection')
      const [loading, setLoading] = useState(true)
      const [saving, setSaving] = useState(false)
      const [testing, setTesting] = useState(false)
      const [fetchingModels, setFetchingModels] = useState(false)
      const [serverCfg, setServerCfg] = useState(null)
      const [draft, setDraft] = useState(null)
      const [metrics, setMetrics] = useState(null)
      const [dirty, setDirty] = useState(false)
      const [notice, setNotice] = useState(null) // { kind: 'ok'|'err', text }
      const [testResult, setTestResult] = useState(null)
      const [search, setSearch] = useState('')
      const [expandedModel, setExpandedModel] = useState(null)
      const [showNewModel, setShowNewModel] = useState(false)
      const [newModel, setNewModel] = useState({
        id: '',
        name: '',
        contextWindow: 200000,
        maxTokens: 8192,
        vision: false,
        reasoning: true,
      })
      const [newHeaderKey, setNewHeaderKey] = useState('')
      const [newHeaderVal, setNewHeaderVal] = useState('')
      const [showKey, setShowKey] = useState(false)
      const aliveRef = useRef(true)

      useEffect(() => {
        aliveRef.current = true
        return () => { aliveRef.current = false }
      }, [])

      const loadStatus = useCallback(async (opts = {}) => {
        if (!opts.silent) setLoading(true)
        try {
          const data = await apiRequest('/status')
          if (!aliveRef.current) return
          setServerCfg(data.config)
          setMetrics(data.metrics)
          if (!opts.keepDraft) {
            setDraft(makeDraftFromConfig(data.config))
            setDirty(false)
          }
          if (!opts.silent) setNotice(null)
        } catch (err) {
          if (!aliveRef.current) return
          setNotice({ kind: 'err', text: '无法连接到 AgentRouter 后端接口：' + String(err?.message || err) })
        } finally {
          if (aliveRef.current && !opts.silent) setLoading(false)
        }
      }, [])

      useEffect(() => {
        loadStatus()
      }, [loadStatus])

      const patchDraft = (partial) => {
        setDraft((prev) => ({ ...(prev || {}), ...partial }))
        setDirty(true)
      }

      const handleSave = async () => {
        if (!draft || saving) return
        setSaving(true)
        setNotice(null)
        try {
          const payload = { ...draft }
          if (!payload.apiKey || payload.apiKey.trim() === '') delete payload.apiKey
          const data = await apiRequest('/config', { method: 'POST', body: payload })
          if (!aliveRef.current) return
          setServerCfg(data.config)
          setMetrics(data.metrics)
          setDraft(makeDraftFromConfig(data.config))
          setDirty(false)
          setNotice({ kind: 'ok', text: '配置已保存并即时生效（模型列表将在下次选择时更新）。' })
        } catch (err) {
          if (!aliveRef.current) return
          setNotice({ kind: 'err', text: '保存失败：' + String(err?.message || err) })
        } finally {
          if (aliveRef.current) setSaving(false)
        }
      }

      const handleClearKey = async () => {
        if (saving) return
        setSaving(true)
        setNotice(null)
        try {
          const data = await apiRequest('/config', { method: 'POST', body: { clearApiKey: true } })
          if (!aliveRef.current) return
          setServerCfg(data.config)
          setDraft((prev) => ({ ...prev, apiKey: '' }))
          setNotice({ kind: 'ok', text: '已清除已保存的 API Key。' })
        } catch (err) {
          if (!aliveRef.current) return
          setNotice({ kind: 'err', text: '清除失败：' + String(err?.message || err) })
        } finally {
          if (aliveRef.current) setSaving(false)
        }
      }

      const handleTest = async () => {
        if (!draft || testing) return
        setTesting(true)
        setTestResult(null)
        setNotice(null)
        try {
          const body = {
            endpoint: draft.endpoint,
            baseUrl: draft.baseUrl,
            protocol: draft.protocol,
            apiKeyEnv: draft.apiKeyEnv,
            authMode: draft.authMode,
            headerPreset: draft.headerPreset,
            customHeaders: draft.customHeaders,
            defaultModel: draft.defaultModel,
          }
          if (draft.apiKey && draft.apiKey.trim()) body.apiKey = draft.apiKey.trim()
          const data = await apiRequest('/test', { method: 'POST', body })
          if (!aliveRef.current) return
          setTestResult(data.result)
          setMetrics(data.metrics)
        } catch (err) {
          if (!aliveRef.current) return
          setTestResult({ ok: false, error: String(err?.message || err), latencyMs: 0 })
        } finally {
          if (aliveRef.current) setTesting(false)
        }
      }

      const handleFetchModels = async () => {
        if (!draft || fetchingModels) return
        setFetchingModels(true)
        setNotice(null)
        try {
          const body = {
            endpoint: draft.endpoint,
            baseUrl: draft.baseUrl,
            protocol: draft.protocol,
            apiKeyEnv: draft.apiKeyEnv,
            authMode: draft.authMode,
            headerPreset: draft.headerPreset,
            customHeaders: draft.customHeaders,
            save: true,
          }
          if (draft.apiKey && draft.apiKey.trim()) body.apiKey = draft.apiKey.trim()
          const data = await apiRequest('/fetch-models', { method: 'POST', body })
          if (!aliveRef.current) return
          setServerCfg(data.config)
          setMetrics(data.metrics)
          setDraft((prev) => ({
            ...prev,
            models: data.models,
            defaultModel: data.config.defaultModel,
          }))
          setNotice({ kind: 'ok', text: `已同步远程模型目录：获取到 ${data.count} 个模型（${data.latencyMs}ms）。` })
        } catch (err) {
          if (!aliveRef.current) return
          setNotice({ kind: 'err', text: '拉取模型失败：' + String(err?.message || err) })
        } finally {
          if (aliveRef.current) setFetchingModels(false)
        }
      }

      const handleResetModels = async () => {
        try {
          const data = await apiRequest('/models/reset', { method: 'POST' })
          if (!aliveRef.current) return
          setServerCfg(data.config)
          setDraft((prev) => ({
            ...prev,
            models: data.config.models,
            defaultModel: data.config.defaultModel,
          }))
          setDirty(false)
          setNotice({ kind: 'ok', text: '已重置为默认模型目录。' })
        } catch (err) {
          setNotice({ kind: 'err', text: '重置失败：' + String(err?.message || err) })
        }
      }

      const handleClearLogs = async () => {
        try {
          const data = await apiRequest('/logs/clear', { method: 'POST' })
          if (aliveRef.current) setMetrics(data.metrics)
        } catch {}
      }

      const updateModel = (id, partial) => {
        setDraft((prev) => ({
          ...prev,
          models: prev.models.map((m) => (m.id === id ? { ...m, ...partial } : m)),
        }))
        setDirty(true)
      }

      const removeModel = (id) => {
        setDraft((prev) => {
          const nextModels = prev.models.filter((m) => m.id !== id)
          const nextDefault = prev.defaultModel === id ? (nextModels[0]?.id || '') : prev.defaultModel
          return { ...prev, models: nextModels, defaultModel: nextDefault }
        })
        setDirty(true)
      }

      const addCustomModel = () => {
        const id = newModel.id.trim()
        if (!id) {
          setNotice({ kind: 'err', text: '请输入模型 ID。' })
          return
        }
        if (draft.models.some((m) => m.id === id)) {
          setNotice({ kind: 'err', text: `模型 ${id} 已存在。` })
          return
        }
        const entry = {
          id,
          name: newModel.name.trim() || id,
          enabled: true,
          custom: true,
          contextWindow: Number(newModel.contextWindow) || 200000,
          maxTokens: Number(newModel.maxTokens) || 8192,
          vision: Boolean(newModel.vision),
          reasoning: Boolean(newModel.reasoning),
          efforts: newModel.reasoning ? ['low', 'medium', 'high'] : [],
          defaultEffort: newModel.reasoning ? 'medium' : '',
        }
        patchDraft({
          models: [entry, ...draft.models],
          defaultModel: draft.defaultModel || id,
        })
        setNewModel({ id: '', name: '', contextWindow: 200000, maxTokens: 8192, vision: false, reasoning: true })
        setShowNewModel(false)
        setNotice({ kind: 'ok', text: `已添加模型 ${id}，请点击「保存配置」使其生效。` })
      }

      const addHeader = () => {
        const k = newHeaderKey.trim()
        const v = newHeaderVal.trim()
        if (!k || !v) return
        patchDraft({ customHeaders: { ...(draft.customHeaders || {}), [k]: v } })
        setNewHeaderKey('')
        setNewHeaderVal('')
      }

      const removeHeader = (key) => {
        const next = { ...(draft.customHeaders || {}) }
        delete next[key]
        patchDraft({ customHeaders: next })
      }

      const copyText = (text, label) => {
        try {
          navigator.clipboard?.writeText(text)
          setNotice({ kind: 'ok', text: `已复制${label}` })
        } catch {
          setNotice({ kind: 'err', text: '复制失败，请手动选中复制' })
        }
      }

      if (loading || !draft || !serverCfg) {
        return h(
          'div',
          { className: 'ar-root' + (embedded ? ' ar-embedded' : '') },
          h(
            'div',
            { className: 'ar-page' },
            notice
              ? h('div', { className: 'ar-banner err' }, notice.text)
              : h('p', { className: 'ar-subtitle' }, '正在加载 AgentRouter 配置...'),
          ),
        )
      }

      const endpoints = serverCfg.presets?.endpoints || [
        { id: 'cn', label: '官方文档主站 (agentrouter.org)' },
        { id: 'intl', label: 'co.agentrouter.org（其他网关）' },
        { id: 'custom', label: '自定义地址' },
      ]
      const headerPresets = serverCfg.presets?.headers || []
      const enabledCount = draft.models.filter((m) => m.enabled).length
      const statusBadge = !draft.enabled
        ? { cls: 'warn', text: '已禁用' }
        : serverCfg.hasApiKey
          ? { cls: 'ok', text: '已就绪' }
          : { cls: 'warn', text: '待配置 Key' }

      const filteredModels = draft.models.filter((m) => {
        const q = search.trim().toLowerCase()
        if (!q) return true
        return m.id.toLowerCase().includes(q) || (m.name || '').toLowerCase().includes(q)
      })

      const totalReq = metrics?.totalRequests || 0
      const okReq = metrics?.successRequests || 0
      const successRate = totalReq > 0 ? `${Math.round((okReq / totalReq) * 100)}%` : '-'
      const totalTokens = (metrics?.inputTokens || 0) + (metrics?.outputTokens || 0)

      return h(
        'div',
        { className: 'ar-root' + (embedded ? ' ar-embedded' : '') },
        h(
          'div',
          { className: 'ar-page' },
          // Header
          h(
            'header',
            { className: 'ar-header' },
            h(
              'div',
              { className: 'ar-brand' },
              h('div', { className: 'ar-logo' }, h(AgentRouterMark, { size: 20 })),
              h(
                'div',
                { className: 'ar-title-group' },
                h(
                  'h1',
                  null,
                  'AgentRouter',
                  h('span', { className: 'ar-badge' }, 'provider: agentrouter'),
                  h(
                    'span',
                    { className: 'ar-badge ' + statusBadge.cls },
                    h('span', { className: 'ar-dot' }),
                    statusBadge.text,
                  ),
                ),
                h(
                  'p',
                  { className: 'ar-subtitle' },
                  `已启用 ${enabledCount} 个模型 · 协议：${draft.protocol === 'anthropic-messages' ? 'Anthropic Messages' : 'OpenAI Chat Completions'}`,
                ),
              ),
            ),
            h(
              'div',
              { className: 'ar-actions' },
              h(
                'button',
                { className: 'ar-btn', type: 'button', onClick: () => loadStatus(), disabled: saving },
                '刷新',
              ),
              h(
                'button',
                {
                  className: 'ar-btn ar-btn-primary',
                  type: 'button',
                  onClick: handleSave,
                  disabled: saving || (!dirty && !draft.apiKey),
                },
                saving ? '保存中...' : (dirty || draft.apiKey ? '保存配置 *' : '已保存'),
              ),
            ),
          ),

          notice && h('div', { className: 'ar-banner ' + notice.kind, role: 'status' }, notice.text),

          // Tabs
          h(
            'nav',
            { className: 'ar-tabs', role: 'tablist', 'aria-label': 'AgentRouter 配置分页' },
            [
              ['connection', '连接与协议'],
              ['models', `模型目录 (${enabledCount}/${draft.models.length})`],
              ['headers', '请求头与配置'],
              ['logs', `状态与日志 (${totalReq})`],
            ].map(([id, label]) =>
              h(
                'button',
                {
                  key: id,
                  type: 'button',
                  role: 'tab',
                  'aria-selected': tab === id,
                  className: 'ar-tab' + (tab === id ? ' active' : ''),
                  onClick: () => setTab(id),
                },
                label,
              ),
            ),
          ),

          // Tab: Connection
          tab === 'connection' && h(
            Fragment,
            null,
            h(
              'section',
              { className: 'ar-card' },
              h(
                'div',
                { className: 'ar-card-head' },
                h(
                  'div',
                  null,
                  h('h2', { className: 'ar-card-title' }, '接入节点与协议'),
                  h('p', { className: 'ar-card-desc' }, '选择 AgentRouter 网关节点，并配置模型调用协议。'),
                ),
                h(
                  'label',
                  { className: 'ar-switch' },
                  h('input', {
                    type: 'checkbox',
                    checked: draft.enabled,
                    onChange: (e) => patchDraft({ enabled: e.target.checked }),
                  }),
                  draft.enabled ? '启用 Provider' : '已停用 Provider',
                ),
              ),
              h(
                'div',
                { className: 'ar-grid-3', style: { marginBottom: '14px' } },
                endpoints.map((ep) =>
                  h(
                    'button',
                    {
                      key: ep.id,
                      type: 'button',
                      className: 'ar-preset-card' + (draft.endpoint === ep.id ? ' active' : ''),
                      onClick: () => patchDraft({ endpoint: ep.id }),
                    },
                    h('strong', null, ep.id === 'cn' ? '官方文档主站' : ep.id === 'intl' ? 'co.agentrouter.org' : '自定义地址'),
                    h('span', null, ep.id === 'cn' ? 'agentrouter.org（推荐）' : ep.id === 'intl' ? '另一套独立网关' : '任意 OpenAI / Anthropic 网关'),
                  ),
                ),
              ),
              draft.endpoint === 'custom' && h(
                'div',
                { className: 'ar-field' },
                h('label', { className: 'ar-label' }, '自定义 Base URL'),
                h('input', {
                  className: 'ar-input ar-mono',
                  type: 'url',
                  placeholder: '例如 https://agentrouter.org/v1 或 https://your-gateway.example/v1',
                  value: draft.baseUrl,
                  onChange: (e) => patchDraft({ baseUrl: e.target.value }),
                }),
              ),
              h(
                'div',
                { className: 'ar-grid-2' },
                h(
                  'div',
                  { className: 'ar-field' },
                  h('label', { className: 'ar-label' }, 'API 协议'),
                  h(
                    'select',
                    {
                      className: 'ar-select',
                      value: draft.protocol,
                      onChange: (e) => patchDraft({ protocol: e.target.value }),
                    },
                    h('option', { value: 'openai-chat' }, 'OpenAI Chat Completions (/v1/chat/completions) — 兼容全部官方模型'),
                    h('option', { value: 'anthropic-messages' }, 'Anthropic Messages (/v1/messages) — Claude/GLM/DeepSeek'),
                  ),
                ),
                h(
                  'div',
                  { className: 'ar-field' },
                  h('label', { className: 'ar-label' }, '鉴权请求头模式'),
                  h(
                    'select',
                    {
                      className: 'ar-select',
                      value: draft.authMode,
                      onChange: (e) => patchDraft({ authMode: e.target.value }),
                    },
                    h('option', { value: 'auto' }, '自动（Anthropic 用 x-api-key，OpenAI 用 Bearer）'),
                    h('option', { value: 'bearer' }, '仅 Authorization: Bearer'),
                    h('option', { value: 'x-api-key' }, '仅 x-api-key'),
                    h('option', { value: 'both' }, '同时发送 Bearer + x-api-key'),
                  ),
                ),
              ),
              h(
                'div',
                { className: 'ar-field' },
                h('span', { className: 'ar-label' }, '实际请求端点预览'),
                h('div', { className: 'ar-url-preview' }, computePreviewUrl(draft)),
                h(
                  'div',
                  { className: 'ar-hint', style: { marginTop: '6px' } },
                  '官方说明：',
                  h('a', { href: 'https://agentrouter.org/docs/workbuddy.html', target: '_blank', rel: 'noreferrer', style: { color: 'var(--dsw-alias-brand-primary, #2563eb)' } }, 'WorkBuddy 接入文档'),
                  ' · ',
                  h('a', { href: 'https://ps.air-outer.com/console/token', target: '_blank', rel: 'noreferrer', style: { color: 'var(--dsw-alias-brand-primary, #2563eb)' } }, '获取 API Key'),
                  ' · ',
                  h('a', { href: 'https://ps.air-outer.com/console/personal', target: '_blank', rel: 'noreferrer', style: { color: 'var(--dsw-alias-brand-primary, #2563eb)' } }, '查看可用模型'),
                  ' · ',
                  h('a', { href: 'https://ps.air-outer.com/pricing', target: '_blank', rel: 'noreferrer', style: { color: 'var(--dsw-alias-brand-primary, #2563eb)' } }, '定价与端点'),
                ),
                draft.endpoint === 'cn' && h(
                  'div',
                  { className: 'ar-banner', style: { marginTop: '8px', marginBottom: 0 } },
                  '兼容提示：AgentRouter 主站（agentrouter.org）开启了服务端客户端校验，非白名单客户端直连会返回 ',
                  h('code', { className: 'ar-mono' }, '401 unauthorized_client_error'),
                  '。如遇该错误，请通过其官方支持渠道（discord.gg/HgekCyHJqB）申请支持 DeepSeek Harness，或接入你自己的兼容网关。',
                ),
              ),
            ),

            h(
              'section',
              { className: 'ar-card' },
              h(
                'div',
                { className: 'ar-card-head' },
                h(
                  'div',
                  null,
                  h('h2', { className: 'ar-card-title' }, 'API Key 密钥'),
                  h(
                    'p',
                    { className: 'ar-card-desc' },
                    '密钥仅保存在本机配置文件（权限 0600），界面永远不会回显明文。',
                  ),
                ),
                h(
                  'span',
                  { className: 'ar-badge ' + (serverCfg.hasApiKey ? 'ok' : 'warn') },
                  serverCfg.apiKeySource === 'config'
                    ? `已保存：${serverCfg.apiKeyMasked}`
                    : serverCfg.apiKeySource === 'env'
                      ? `来自环境变量：${serverCfg.apiKeyEnv}`
                      : '未配置密钥',
                ),
              ),
              h(
                'div',
                { className: 'ar-grid-2' },
                h(
                  'div',
                  { className: 'ar-field' },
                  h('label', { className: 'ar-label' }, '新 API Key（留空表示保留当前密钥）'),
                  h(
                    'div',
                    { className: 'ar-row' },
                    h('input', {
                      className: 'ar-input ar-mono',
                      type: showKey ? 'text' : 'password',
                      placeholder: serverCfg.hasApiKey ? '已配置，输入新值可覆盖' : '粘贴 sk-... 密钥',
                      value: draft.apiKey,
                      autoComplete: 'off',
                      onChange: (e) => patchDraft({ apiKey: e.target.value }),
                    }),
                    h(
                      'button',
                      { className: 'ar-btn ar-btn-sm', type: 'button', onClick: () => setShowKey((s) => !s) },
                      showKey ? '隐藏' : '显示',
                    ),
                    serverCfg.apiKeySource === 'config' && h(
                      'button',
                      { className: 'ar-btn ar-btn-sm ar-btn-danger', type: 'button', onClick: handleClearKey, disabled: saving },
                      '清除',
                    ),
                  ),
                ),
                h(
                  'div',
                  { className: 'ar-field' },
                  h('label', { className: 'ar-label' }, '环境变量回退名称'),
                  h('input', {
                    className: 'ar-input ar-mono',
                    type: 'text',
                    placeholder: 'AGENTROUTER_API_KEY',
                    value: draft.apiKeyEnv,
                    onChange: (e) => patchDraft({ apiKeyEnv: e.target.value }),
                  }),
                ),
              ),
              h(
                'div',
                { className: 'ar-row', style: { marginTop: '6px' } },
                h(
                  'button',
                  { className: 'ar-btn ar-btn-primary', type: 'button', onClick: handleTest, disabled: testing },
                  testing ? '正在测试...' : '测试连接',
                ),
                h(
                  'button',
                  { className: 'ar-btn', type: 'button', onClick: handleFetchModels, disabled: fetchingModels },
                  fetchingModels ? '拉取中...' : '拉取可用模型',
                ),
              ),
              testResult && h(
                'div',
                { className: 'ar-banner ' + (testResult.ok ? 'ok' : 'err'), style: { marginTop: '12px', marginBottom: 0 } },
                testResult.ok
                  ? `连接成功（${testResult.method} · HTTP ${testResult.status} · ${testResult.latencyMs}ms${testResult.modelCount !== undefined ? ` · 发现 ${testResult.modelCount} 个模型` : ''}）`
                  : `连接失败：${testResult.error}${testResult.latencyMs ? `（${testResult.latencyMs}ms）` : ''}`,
              ),
            ),

            h(
              'section',
              { className: 'ar-card' },
              h('h2', { className: 'ar-card-title', style: { marginBottom: '12px' } }, '稳定性与重试'),
              h(
                'div',
                { className: 'ar-grid-3' },
                h(
                  'div',
                  { className: 'ar-field' },
                  h('label', { className: 'ar-label' }, '静默重试'),
                  h(
                    'label',
                    { className: 'ar-switch', style: { paddingTop: '6px' } },
                    h('input', {
                      type: 'checkbox',
                      checked: draft.silentRetry,
                      onChange: (e) => patchDraft({ silentRetry: e.target.checked }),
                    }),
                    '遇到 429 / 5xx / 抖动自动重试',
                  ),
                ),
                h(
                  'div',
                  { className: 'ar-field' },
                  h('label', { className: 'ar-label' }, '最大重试次数'),
                  h('input', {
                    className: 'ar-input',
                    type: 'number',
                    min: 0,
                    max: 5,
                    value: draft.maxRetries,
                    onChange: (e) => patchDraft({ maxRetries: Number(e.target.value) }),
                  }),
                ),
                h(
                  'div',
                  { className: 'ar-field' },
                  h('label', { className: 'ar-label' }, '单次请求超时（秒）'),
                  h('input', {
                    className: 'ar-input',
                    type: 'number',
                    min: 5,
                    max: 600,
                    value: Math.round((draft.timeoutMs || 120000) / 1000),
                    onChange: (e) => patchDraft({ timeoutMs: Math.max(5, Number(e.target.value) || 120) * 1000 }),
                  }),
                ),
              ),
            ),
          ),

          // Tab: Models
          tab === 'models' && h(
            Fragment,
            null,
            h(
              'section',
              { className: 'ar-card' },
              h(
                'div',
                { className: 'ar-card-head' },
                h(
                  'div',
                  null,
                  h('h2', { className: 'ar-card-title' }, '模型目录管理'),
                  h('p', { className: 'ar-card-desc' }, '启用的模型会直接出现在 DeepSeek Harness 对话框的模型选择器（AgentRouter 分组）中。'),
                ),
                h(
                  'div',
                  { className: 'ar-row' },
                  h(
                    'button',
                    { className: 'ar-btn ar-btn-primary ar-btn-sm', type: 'button', onClick: handleFetchModels, disabled: fetchingModels },
                    fetchingModels ? '拉取中...' : '同步远程 /models',
                  ),
                  h(
                    'button',
                    { className: 'ar-btn ar-btn-sm', type: 'button', onClick: () => setShowNewModel((v) => !v) },
                    showNewModel ? '取消新增' : '+ 自定义模型',
                  ),
                  h(
                    'button',
                    { className: 'ar-btn ar-btn-sm', type: 'button', onClick: handleResetModels },
                    '恢复默认',
                  ),
                ),
              ),

              showNewModel && h(
                'div',
                { className: 'ar-model-item', style: { marginBottom: '12px' } },
                h('div', { className: 'ar-grid-2' },
                  h('div', { className: 'ar-field' },
                    h('label', { className: 'ar-label' }, '模型 ID *'),
                    h('input', {
                      className: 'ar-input ar-mono',
                      placeholder: '如 claude-opus-5 或 deepseek-v4-flash',
                      value: newModel.id,
                      onChange: (e) => setNewModel((p) => ({ ...p, id: e.target.value })),
                    }),
                  ),
                  h('div', { className: 'ar-field' },
                    h('label', { className: 'ar-label' }, '显示名称'),
                    h('input', {
                      className: 'ar-input',
                      placeholder: '可选，默认同 ID',
                      value: newModel.name,
                      onChange: (e) => setNewModel((p) => ({ ...p, name: e.target.value })),
                    }),
                  ),
                ),
                h('div', { className: 'ar-grid-2', style: { marginBottom: '10px' } },
                  h('div', { className: 'ar-field' },
                    h('label', { className: 'ar-label' }, '上下文窗口 (tokens)'),
                    h('input', {
                      className: 'ar-input',
                      type: 'number',
                      value: newModel.contextWindow,
                      onChange: (e) => setNewModel((p) => ({ ...p, contextWindow: Number(e.target.value) })),
                    }),
                  ),
                  h('div', { className: 'ar-field' },
                    h('label', { className: 'ar-label' }, '默认最大输出 (tokens)'),
                    h('input', {
                      className: 'ar-input',
                      type: 'number',
                      value: newModel.maxTokens,
                      onChange: (e) => setNewModel((p) => ({ ...p, maxTokens: Number(e.target.value) })),
                    }),
                  ),
                ),
                h(
                  'div',
                  { className: 'ar-row-between' },
                  h(
                    'div',
                    { className: 'ar-row' },
                    h('label', { className: 'ar-switch' },
                      h('input', {
                        type: 'checkbox',
                        checked: newModel.vision,
                        onChange: (e) => setNewModel((p) => ({ ...p, vision: e.target.checked })),
                      }),
                      '支持图片',
                    ),
                    h('label', { className: 'ar-switch' },
                      h('input', {
                        type: 'checkbox',
                        checked: newModel.reasoning,
                        onChange: (e) => setNewModel((p) => ({ ...p, reasoning: e.target.checked })),
                      }),
                      '支持思考/推理',
                    ),
                  ),
                  h('button', { className: 'ar-btn ar-btn-primary ar-btn-sm', type: 'button', onClick: addCustomModel }, '添加到目录'),
                ),
              ),

              h('input', {
                className: 'ar-input',
                style: { marginBottom: '12px' },
                placeholder: '搜索模型 ID 或名称...',
                value: search,
                onChange: (e) => setSearch(e.target.value),
              }),

              filteredModels.length === 0
                ? h('p', { className: 'ar-subtitle' }, '没有匹配的模型。')
                : filteredModels.map((m) => {
                    const isDefault = draft.defaultModel === m.id
                    const isExpanded = expandedModel === m.id
                    return h(
                      'div',
                      { key: m.id, className: 'ar-model-item' + (m.enabled ? '' : ' disabled') },
                      h(
                        'div',
                        { className: 'ar-row-between', style: { flexWrap: 'wrap' } },
                        h(
                          'div',
                          null,
                          h(
                            'div',
                            { className: 'ar-row' },
                            h('input', {
                              type: 'checkbox',
                              checked: m.enabled,
                              onChange: (e) => updateModel(m.id, { enabled: e.target.checked }),
                              title: m.enabled ? '停用此模型' : '启用此模型',
                            }),
                            h('strong', null, m.name || m.id),
                            h('span', { className: 'ar-mono ar-hint' }, m.id),
                            isDefault && h('span', { className: 'ar-chip accent' }, '默认'),
                            m.custom && h('span', { className: 'ar-chip' }, '自定义'),
                          ),
                          h(
                            'div',
                            { className: 'ar-model-meta' },
                            h('span', { className: 'ar-chip' }, `上下文 ${Math.round((m.contextWindow || 0) / 1000)}k`),
                            h('span', { className: 'ar-chip' }, `输出 ${m.maxTokens || 8192}`),
                            h(
                              'span',
                              { className: 'ar-chip' },
                              Array.isArray(m.protocols) && m.protocols.length === 1 && m.protocols[0] === 'openai-chat'
                                ? '仅 OpenAI 端点（调用时自动路由）'
                                : 'OpenAI / Anthropic',
                            ),
                            m.vision && h('span', { className: 'ar-chip' }, '视觉'),
                            m.reasoning && h('span', { className: 'ar-chip' }, '推理'),
                          ),
                        ),
                        h(
                          'div',
                          { className: 'ar-row' },
                          !isDefault && h(
                            'button',
                            { className: 'ar-btn ar-btn-sm', type: 'button', onClick: () => patchDraft({ defaultModel: m.id }) },
                            '设为默认',
                          ),
                          h(
                            'button',
                            { className: 'ar-btn ar-btn-sm', type: 'button', onClick: () => setExpandedModel(isExpanded ? null : m.id) },
                            isExpanded ? '收起' : '编辑',
                          ),
                          h(
                            'button',
                            { className: 'ar-btn ar-btn-sm ar-btn-danger', type: 'button', onClick: () => removeModel(m.id) },
                            '删除',
                          ),
                        ),
                      ),
                      isExpanded && h(
                        'div',
                        { style: { marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--dsw-alias-border-l1, rgba(148,163,184,0.2))' } },
                        h('div', { className: 'ar-grid-3' },
                          h('div', { className: 'ar-field' },
                            h('label', { className: 'ar-label' }, '显示名称'),
                            h('input', {
                              className: 'ar-input',
                              value: m.name || '',
                              onChange: (e) => updateModel(m.id, { name: e.target.value }),
                            }),
                          ),
                          h('div', { className: 'ar-field' },
                            h('label', { className: 'ar-label' }, '上下文窗口'),
                            h('input', {
                              className: 'ar-input',
                              type: 'number',
                              value: m.contextWindow || 200000,
                              onChange: (e) => updateModel(m.id, { contextWindow: Number(e.target.value) }),
                            }),
                          ),
                          h('div', { className: 'ar-field' },
                            h('label', { className: 'ar-label' }, '最大输出'),
                            h('input', {
                              className: 'ar-input',
                              type: 'number',
                              value: m.maxTokens || 8192,
                              onChange: (e) => updateModel(m.id, { maxTokens: Number(e.target.value) }),
                            }),
                          ),
                        ),
                        h(
                          'div',
                          { className: 'ar-row', style: { marginTop: '4px' } },
                          h('label', { className: 'ar-switch' },
                            h('input', {
                              type: 'checkbox',
                              checked: Boolean(m.vision),
                              onChange: (e) => updateModel(m.id, { vision: e.target.checked }),
                            }),
                            '支持图片输入',
                          ),
                          h('label', { className: 'ar-switch' },
                            h('input', {
                              type: 'checkbox',
                              checked: Boolean(m.reasoning),
                              onChange: (e) => {
                                const on = e.target.checked
                                updateModel(m.id, {
                                  reasoning: on,
                                  efforts: on ? (m.efforts?.length ? m.efforts : ['low', 'medium', 'high']) : [],
                                  defaultEffort: on ? (m.defaultEffort || 'medium') : '',
                                })
                              },
                            }),
                            '支持思考/推理档位',
                          ),
                        ),
                      ),
                    )
                  }),
            ),
          ),

          // Tab: Headers & Advanced
          tab === 'headers' && h(
            Fragment,
            null,
            h(
              'section',
              { className: 'ar-card' },
              h('h2', { className: 'ar-card-title' }, '请求头预设与自定义请求头'),
              h('p', { className: 'ar-card-desc', style: { marginBottom: '12px' } }, '可为自定义网关或本地代理配置额外请求头（已过滤 Host / Content-Length 与非法换行符）。'),
              h(
                'div',
                { className: 'ar-grid-2', style: { marginBottom: '14px' } },
                h(
                  'div',
                  { className: 'ar-field' },
                  h('label', { className: 'ar-label' }, '请求头预设'),
                  h(
                    'select',
                    {
                      className: 'ar-select',
                      value: draft.headerPreset,
                      onChange: (e) => patchDraft({ headerPreset: e.target.value }),
                    },
                    (headerPresets.length ? headerPresets : [
                      { id: 'default', label: '标准请求头' },
                      { id: 'custom', label: '自定义请求头' },
                    ]).map((p) => h('option', { key: p.id, value: p.id }, p.label)),
                  ),
                ),
                h(
                  'div',
                  { className: 'ar-field' },
                  h('label', { className: 'ar-label' }, '默认上下文 / 最大输出'),
                  h(
                    'div',
                    { className: 'ar-row' },
                    h('input', {
                      className: 'ar-input',
                      type: 'number',
                      title: '默认上下文窗口',
                      value: draft.contextWindowDefault,
                      onChange: (e) => patchDraft({ contextWindowDefault: Number(e.target.value) }),
                    }),
                    h('input', {
                      className: 'ar-input',
                      type: 'number',
                      title: '默认最大输出',
                      value: draft.maxTokensDefault,
                      onChange: (e) => patchDraft({ maxTokensDefault: Number(e.target.value) }),
                    }),
                  ),
                ),
              ),
              h('div', { className: 'ar-label', style: { marginBottom: '6px' } }, '自定义额外请求头'),
              Object.entries(draft.customHeaders || {}).map(([k, v]) =>
                h(
                  'div',
                  { key: k, className: 'ar-row', style: { marginBottom: '6px' } },
                  h('input', { className: 'ar-input ar-mono', value: k, readOnly: true }),
                  h('input', {
                    className: 'ar-input ar-mono',
                    value: v,
                    onChange: (e) => patchDraft({ customHeaders: { ...(draft.customHeaders || {}), [k]: e.target.value } }),
                  }),
                  h('button', { className: 'ar-btn ar-btn-sm ar-btn-danger', type: 'button', onClick: () => removeHeader(k) }, '移除'),
                ),
              ),
              h(
                'div',
                { className: 'ar-row', style: { marginTop: '8px' } },
                h('input', {
                  className: 'ar-input ar-mono',
                  placeholder: 'Header 名称（如 User-Agent）',
                  value: newHeaderKey,
                  onChange: (e) => setNewHeaderKey(e.target.value),
                }),
                h('input', {
                  className: 'ar-input ar-mono',
                  placeholder: 'Header 值',
                  value: newHeaderVal,
                  onChange: (e) => setNewHeaderVal(e.target.value),
                }),
                h('button', { className: 'ar-btn ar-btn-sm', type: 'button', onClick: addHeader }, '添加'),
              ),
            ),

            h(
              'section',
              { className: 'ar-card' },
              h(
                'div',
                { className: 'ar-card-head' },
                h(
                  'div',
                  null,
                  h('h2', { className: 'ar-card-title' }, '配置文件与 cordis.patch.yml 片段'),
                  h('p', { className: 'ar-card-desc' }, '配置文件路径：' + (serverCfg.configPath || '~/.dsh/dsh-agentrouter/config.json')),
                ),
                h(
                  'button',
                  {
                    className: 'ar-btn ar-btn-sm',
                    type: 'button',
                    onClick: () => copyText(buildPatchSnippet(draft), '配置片段'),
                  },
                  '复制片段',
                ),
              ),
              h('pre', { className: 'ar-pre' }, buildPatchSnippet(draft)),
            ),
          ),

          // Tab: Logs & Metrics
          tab === 'logs' && h(
            Fragment,
            null,
            h(
              'div',
              { className: 'ar-grid-4', style: { marginBottom: '14px' } },
              h('div', { className: 'ar-kpi' }, h('span', null, '累计请求'), h('strong', null, String(totalReq))),
              h('div', { className: 'ar-kpi' }, h('span', null, '成功率'), h('strong', null, successRate)),
              h('div', { className: 'ar-kpi' }, h('span', null, '累计 Token'), h('strong', null, totalTokens.toLocaleString())),
              h('div', { className: 'ar-kpi' }, h('span', null, '最近延迟'), h('strong', null, metrics?.lastLatencyMs != null ? `${metrics.lastLatencyMs}ms` : '-')),
            ),
            h(
              'section',
              { className: 'ar-card' },
              h(
                'div',
                { className: 'ar-card-head' },
                h(
                  'div',
                  null,
                  h('h2', { className: 'ar-card-title' }, '最近调用记录（脱敏）'),
                  h('p', { className: 'ar-card-desc' }, '仅记录元信息与错误摘要，不记录 API Key 与对话内容。'),
                ),
                h(
                  'div',
                  { className: 'ar-row' },
                  h('button', { className: 'ar-btn ar-btn-sm', type: 'button', onClick: () => loadStatus({ silent: true, keepDraft: dirty }) }, '刷新日志'),
                  h('button', { className: 'ar-btn ar-btn-sm', type: 'button', onClick: handleClearLogs }, '清空'),
                ),
              ),
              (!metrics?.logs || metrics.logs.length === 0)
                ? h('p', { className: 'ar-subtitle' }, '暂无调用记录。点击「测试连接」或在对话中选择 AgentRouter 模型发起调用后将在此显示。')
                : h(
                    'div',
                    { className: 'ar-table-wrap' },
                    h(
                      'table',
                      { className: 'ar-table' },
                      h(
                        'thead',
                        null,
                        h('tr', null,
                          h('th', null, '时间'),
                          h('th', null, '类型'),
                          h('th', null, '模型'),
                          h('th', null, '协议'),
                          h('th', null, '状态'),
                          h('th', null, '延迟'),
                          h('th', null, 'Token (入/出)'),
                          h('th', null, '备注 / 错误'),
                        ),
                      ),
                      h(
                        'tbody',
                        null,
                        metrics.logs.map((row) =>
                          h(
                            'tr',
                            { key: row.id },
                            h('td', { className: 'ar-mono' }, formatTime(row.timestamp)),
                            h('td', null, row.kind),
                            h('td', { className: 'ar-mono' }, row.model || '-'),
                            h('td', null, row.protocol === 'anthropic-messages' ? 'anthropic' : 'openai'),
                            h('td', null,
                              h('span', { className: 'ar-badge ' + (row.ok ? 'ok' : 'err') }, row.status ?? (row.ok ? 'OK' : 'ERR')),
                            ),
                            h('td', { className: 'ar-mono' }, row.latencyMs != null ? `${row.latencyMs}ms` : '-'),
                            h('td', { className: 'ar-mono' }, row.kind === 'chat' ? `${row.inputTokens}/${row.outputTokens}` : '-'),
                            h('td', { style: { maxWidth: '280px', wordBreak: 'break-word' } },
                              row.error ? row.error : (row.retries > 0 ? `重试 ${row.retries} 次后成功` : '-'),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
            ),
          ),
        ),
      )
    }

    function AgentRouterMainPage() {
      return h(AgentRouterConsole, { embedded: false })
    }

    function AgentRouterSettingsSection() {
      return h(AgentRouterConsole, { embedded: true })
    }

    function injectStyles() {
      if (typeof document === 'undefined' || !document.head) return () => {}
      const existing = document.getElementById(STYLE_ID)
      if (existing) existing.remove()
      const el = document.createElement('style')
      el.id = STYLE_ID
      el.setAttribute('data-plugin', PLUGIN_ID)
      el.textContent = CSS
      document.head.appendChild(el)
      return () => {
        if (el.parentNode) el.parentNode.removeChild(el)
      }
    }

    const name = 'dsh-agentrouter-client'
    const inject = ['slots']

    function apply(ctx) {
      ctx.effect(() => injectStyles())

      // Left sidebar entry + main workspace page.
      ctx.effect(() =>
        ctx.slots.inject('main', () => {
          const removePage = ctx.slots.register(
            { name: 'main', key: PANEL_ID },
            AgentRouterMainPage,
          )
          const removeIcon = ctx.slots.inject('sidebar.panellist', () => {
            const unregister = ctx.slots.register(
              { name: 'sidebar.panellist', id: PANEL_ID, order: 55, label: 'AgentRouter' },
              AgentRouterMark,
            )
            return () => {
              if (typeof unregister === 'function') unregister()
            }
          })
          return () => {
            if (typeof removeIcon === 'function') removeIcon()
            if (typeof removePage === 'function') removePage()
          }
        }),
      )

      // Also expose under Settings -> AgentRouter for discoverability & older hosts.
      ctx.effect(() =>
        ctx.slots.inject('settings.section', () => {
          const dispose = ctx.slots.register(
            { name: 'settings.section', id: 'agentrouter', order: 45, label: 'AgentRouter' },
            AgentRouterSettingsSection,
          )
          return () => {
            if (typeof dispose === 'function') dispose()
          }
        }),
      )
    }

    exports.name = name
    exports.inject = inject
    exports.apply = apply
    exports.__internals = { computePreviewUrl, buildPatchSnippet, AgentRouterMark, PANEL_ID }
    return module.exports
  },
})
