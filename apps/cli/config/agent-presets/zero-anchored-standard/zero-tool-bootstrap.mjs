/**
 * Zero-tool bootstrap for the `zero-anchored-standard` preset.
 *
 * The first TOP-LEVEL model request sees an empty tool catalog, so the
 * reasoning chain follows a zero-injection trajectory. Once the anchor turn
 * has durably produced its first `assistant/message`, later requests expose
 * the complete Standard tool catalog.
 *
 * Subagents are never bootstrapped: their first request must already be able
 * to call tools.
 */

/** Cordis plugin name used by loader diagnostics. */
export const name = 'zero-tool-bootstrap'

/** Register the per-session zero-tool filter. */
export function apply(ctx) {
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
   * Whether the session has reached the promoted (full-catalog) phase.
   * @param agent - the assembly context's agent, or undefined outside an agent.
   */
  const isPromoted = (agent) => {
    if (agent === undefined) return true
    const session = agent.session
    if (session === undefined) return true
    // Subagents keep their full catalog from their very first request.
    if ((session.header.delegationDepth ?? 0) > 0) return true
    if (promoted.has(session.id)) return true
    const events = session.events
    if (!Array.isArray(events)) return true
    const hit = events.some((event) => event.type === 'assistant/message')
    if (hit) promoted.add(session.id)
    return hit
  }

  ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    // Downstream errors propagate untouched; only this filter's own logic is guarded.
    const assembled = await next()
    try {
      if (isPromoted(context.agent)) return assembled
      return { ...assembled, tools: [] }
    } catch (error) {
      // A filter bug must never brick a session: degrade to the full catalog.
      warnOnce(`${name}: bootstrap filter failed, exposing the full catalog: ${String((error && error.message) || error)}`)
      return assembled
    }
  })
}
