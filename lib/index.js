// dsh-agentrouter host entry — registers the `agentrouter` LLM provider adapter
// and the /plugins/agentrouter/* HTTP management API for the left-sidebar UI.
import * as dshLlm from '@deepseek-ai/dsh-llm'
import { ConfigStore } from './config.js'
import { MetricsTracker, createAgentRouterAdapter } from './adapter.js'
import { registerAgentRouterRoutes } from './http.js'
import { PROVIDER_ID } from './models.js'

export const name = 'dsh-agentrouter'
// webServer and attachments are optional so the plugin still loads headless.
export const inject = ['llm']

const BaseLlmAdapter = dshLlm.LlmAdapter ?? class FallbackLlmAdapter {}
const LlmErrorClass = dshLlm.LlmError ?? class FallbackLlmError extends Error {
  constructor(message, code) {
    super(message)
    this.code = code
  }
}
const toToolCallId = dshLlm.ToolCallId ?? dshLlm.CallId ?? ((id) => id)

export function apply(ctx, entryConfig = {}) {
  const tag = '[dsh-agentrouter] '
  const log = (msg) => {
    try {
      ctx?.logger?.info?.(tag + msg)
    } catch {}
  }

  const configStore = new ConfigStore({ entryOverrides: entryConfig })
  const metrics = new MetricsTracker()

  const readImage = async (ref) => {
    try {
      const attachments = ctx.get?.('attachments')
      if (typeof attachments?.readImage === 'function') {
        return await attachments.readImage(ref)
      }
    } catch {}
    return null
  }

  const adapter = createAgentRouterAdapter(BaseLlmAdapter, LlmErrorClass, {
    getConfig: () => configStore.get(),
    metrics,
    readImage,
    toToolCallId,
    log,
  })

  // Register provider adapter with DSH llm service.
  ctx.effect(() => {
    try {
      const dispose = ctx.llm.registerAdapter([PROVIDER_ID], adapter)
      log(`registered provider route: ${PROVIDER_ID}`)
      return () => {
        if (typeof dispose === 'function') dispose()
      }
    } catch (err) {
      log(`failed to register adapter: ${String(err)}`)
      return () => {}
    }
  })

  // Register HTTP endpoints reactively so load-order races never lose them.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (subCtx) => {
      const ws = subCtx.webServer ?? subCtx.get?.('webServer')
      if (!ws || typeof ws.register !== 'function') return
      const dispose = registerAgentRouterRoutes(ws, { configStore, metrics })
      log('registered /plugins/agentrouter/* HTTP routes')
      subCtx.effect(() => dispose)
    })
  } else {
    const ws = ctx.get?.('webServer')
    if (ws && typeof ws.register === 'function') {
      const dispose = registerAgentRouterRoutes(ws, { configStore, metrics })
      ctx.effect(() => dispose)
    }
  }
}
