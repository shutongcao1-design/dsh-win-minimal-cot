/**
 * Seed one fixed zero-tool anchor turn when the FIRST user message arrives.
 *
 * The anchor is PREPENDED ahead of the real message, so the first real model
 * request still carries an empty tool catalog (see zero-tool-bootstrap.mjs).
 * Waiting for the first user message — instead of anchoring at session
 * creation — keeps the blank-session preset switcher usable. Once the anchor
 * response is durable, the bootstrap exposes the full Standard catalog and
 * the real message proceeds with tools.
 */

/** Cordis plugin name used by loader diagnostics. */
export const name = 'zero-anchored-anchor-turn'

/** Default anchor text shown to the model in the synthetic first user turn. */
export const ANCHOR_TEXT = 'This round is a test. Tools are not open yet; all tools will open next round.'

/** Only top-level fresh sessions (no prior user message) get the anchor turn. */
function isFreshTopLevel(agent) {
  if ((agent.session.header.delegationDepth ?? 0) > 0) return false
  const events = agent.session.events
  if (!Array.isArray(events)) return false
  return !events.some((event) => event.type === 'user/message')
}

/** Register the first-message anchor injection. */
export function apply(ctx, config) {
  const text = typeof config.text === 'string' && config.text.length > 0
    ? config.text
    : ANCHOR_TEXT

  ctx.on('agent/inbox/inserted', ({ agent, message }) => {
    if (!isFreshTopLevel(agent)) return
    // Never re-anchor on plugin-sourced messages (including our own anchor).
    if (message.source?.kind === 'plugin') return
    agent.inbox.prepend('next-turn', {
      id: crypto.randomUUID(),
      role: 'user',
      content: [{ type: 'text', text }],
      source: {
        kind: 'plugin',
        plugin: name,
        form: 'notice',
        summary: 'zero-tool anchor turn',
      },
    })
  })
}
