/**
 * Tool-bootstrap for the `anchored-standard` preset.
 *
 * The first request is deliberately anchored on a minimal tool surface: one
 * platform-native shell plus a small set of read-only common tools (default
 * `read`). Once the session has durably recorded its first promotion signal
 * (`tool/call`, `assistant/message`, or either — see `promoteOn`), later
 * requests expose the complete tool catalog registered by the rest of the
 * preset and the normal output budget returns.
 *
 * Promotion is derived from durable session events rather than in-memory turn
 * state, so resume/reload do not lose the phase. The first-request anchor also
 * caps `maxTokens` and strips first-step injected context (`skill-catalog` and
 * `agent-instructions`) that would otherwise perturb the anchor.
 *
 * Tool-call error safety: promotion is keyed to the durable `tool/call`
 * event, not to the call result. A failed or rejected call — including a
 * Code Mode `ToolCallError` — therefore still promotes the next request to
 * the complete catalog, so an error can never trap a session in bootstrap.
 *
 * Robustness contract:
 * - per-session promotion is memoized in-process; the event scan runs once per
 *   session per process;
 * - a missing bootstrap tool disables filtering and exposes the full catalog
 *   with a one-time warning instead of bricking the session;
 * - invalid config fails at apply time, i.e. when the preset is mounted;
 * - any listener failure inside this plugin degrades to the full catalog.
 */

/** Cordis plugin name used by loader diagnostics. */
export const name = 'anchored-tool-bootstrap'

/**
 * Deliberately NO inject list. The listeners only touch services at event
 * time, and registering this row first in the preset keeps the bootstrap
 * strip as the final `agent/pre-step` waterfall transform.
 */
export const inject = []

const DEFAULT_BOOTSTRAP_MAX_TOKENS = 1024

/** Durable session event types that count as a promotion signal per mode. */
const PROMOTE_EVENTS = Object.freeze({
  'tool-call': Object.freeze(['tool/call']),
  'assistant-message': Object.freeze(['assistant/message']),
  either: Object.freeze(['tool/call', 'assistant/message']),
})

/** Injected first-step message kinds that must not perturb the anchor. */
const BOOTSTRAP_INJECTED_SOURCE_KINDS = new Set(['skill-catalog', 'agent-instructions'])

function stringList(value, field) {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== 'string' || item.length === 0)) {
    throw new TypeError(`${name}: ${field} must be a non-empty array of non-empty strings`)
  }
  return [...new Set(value)]
}

function parsePromoteOn(value) {
  if (value === undefined || value === 'either') return PROMOTE_EVENTS.either
  if (value === 'tool-call' || value === 'assistant-message') return PROMOTE_EVENTS[value]
  throw new TypeError(`${name}: promoteOn must be one of "tool-call", "assistant-message", "either"; got ${JSON.stringify(value)}`)
}

function parseReasoningEffort(value) {
  if (value === undefined) return undefined
  if (value === 'off' || value === 'high' || value === 'max') return value
  throw new TypeError(`${name}: bootstrapReasoningEffort must be one of "off", "high", "max", or omitted; got ${JSON.stringify(value)}`)
}

function positiveInt(value, field, fallback) {
  if (value === undefined) return fallback
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError(`${name}: ${field} must be a positive safe integer`)
  }
  return value
}

/** Register the per-session bootstrap filters. */
export function apply(ctx, config) {
  const commonTools = stringList(config.commonTools, 'commonTools')
  const shellTools = stringList(config.shellTools, 'shellTools')
  const promoteEvents = parsePromoteOn(config.promoteOn)
  const bootstrapMaxTokens = positiveInt(config.bootstrapMaxTokens, 'bootstrapMaxTokens', DEFAULT_BOOTSTRAP_MAX_TOKENS)
  const bootstrapReasoningEffort = parseReasoningEffort(config.bootstrapReasoningEffort)

  /** Sessions already promoted in this process. Promotion is append-only, so a Set is sound. */
  const promoted = new Set()
  let warned = false
  const warnOnce = (message) => {
    if (warned) return
    warned = true
    try {
      ctx.logger.warn(message)
    } catch {
      // Logger unavailable — the guard exists only to avoid spamming.
    }
  }

  /**
   * Whether the session has reached the promoted phase.
   * @param agent - the assembly context's agent, or undefined outside an agent.
   */
  const isPromoted = (agent) => {
    if (agent === undefined) return true
    const session = agent.session
    if (session === undefined) return true
    if (promoted.has(session.id)) return true
    const events = session.events
    if (!Array.isArray(events)) return true
    const hit = events.some((event) => promoteEvents.includes(event.type))
    if (hit) promoted.add(session.id)
    return hit
  }

  /** Narrow the assembled catalog to one platform shell plus the common tools. */
  const applyBootstrap = (assembled) => {
    const available = new Set(assembled.tools.map((tool) => tool.name))
    const selectedShells = shellTools.filter((toolName) => available.has(toolName))
    const missingCommon = commonTools.filter((toolName) => !available.has(toolName))
    if (selectedShells.length !== 1 || missingCommon.length > 0) {
      warnOnce(
        `${name}: expected exactly one bootstrap shell and every common tool; `
        + `shells=${JSON.stringify(selectedShells)}, missing=${JSON.stringify(missingCommon)} — `
        + 'bootstrap disabled, full catalog exposed',
      )
      return assembled
    }
    const bootstrap = new Set([...selectedShells, ...commonTools])
    return {
      ...assembled,
      tools: assembled.tools.filter((tool) => bootstrap.has(tool.name)),
    }
  }

  ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    // Downstream errors propagate untouched; only this filter's own logic is guarded.
    const assembled = await next()
    try {
      if (isPromoted(context.agent)) return assembled
      return applyBootstrap(assembled)
    } catch (error) {
      // A filter bug must never brick a session: degrade to the full catalog.
      warnOnce(`${name}: bootstrap filter failed, exposing the full catalog: ${String((error && error.message) || error)}`)
      return assembled
    }
  })

  // Cap the first model request's output budget while bootstrapping. The next
  // request's seed proposal carries the previous header's maxTokens forward, so
  // the injected cap must be stripped explicitly after promotion.
  ctx.on('agent/request', async (payload, next) => {
    const resolved = await next()
    const agent = payload.agent
    if (isPromoted(agent)) {
      // Strip both injected bootstrap fields so the original route proposal is
      // restored. Value comparison also repairs a resume where the previous
      // bootstrap header persisted into the next request proposal.
      if (resolved.maxTokens === bootstrapMaxTokens || (bootstrapReasoningEffort !== undefined && resolved.reasoningEffort === bootstrapReasoningEffort)) {
        const { maxTokens: _bootstrapMaxTokens, reasoningEffort: _bootstrapReasoningEffort, ...rest } = resolved
        return rest
      }
      return resolved
    }
    return {
      ...resolved,
      maxTokens: bootstrapMaxTokens,
      ...(bootstrapReasoningEffort === undefined ? {} : { reasoningEffort: bootstrapReasoningEffort }),
    }
  })

  // During bootstrap, a failed tool call (UNKNOWN_TOOL, a Code Mode
  // ToolCallError, or any tool-thrown error) already promotes the next request
  // through its durable `tool/call`. Add one corrective hint to the error so
  // the model knows the catalog unlocks next request instead of retrying the
  // same hidden call forever.
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    if (decision.kind !== 'accept') return decision
    if (isPromoted(exec.agent) || !result.isError) return decision
    const hint = {
      type: 'text',
      text: '\nBootstrap recovery: this failed call is already recorded; the complete tool catalog will be visible on the next request.',
    }
    return {
      ...decision,
      content: [...(decision.content ?? result.content ?? []), hint],
    }
  })

  // Strip first-step injected reminders (skill catalog, AGENTS.md) during
  // bootstrap. This listener is registered first in the preset, so the strip
  // is the final waterfall transform and removes what later listeners inject.
  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    if (isPromoted(payload.agent)) return decision
    return {
      ...decision,
      messages: decision.messages.filter((message) => !BOOTSTRAP_INJECTED_SOURCE_KINDS.has(message.source?.kind)),
    }
  })
}
