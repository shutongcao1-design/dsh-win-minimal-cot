/** Type declarations for the zero-anchored-standard anchor-turn preset plugin. */

export interface AnchorTurnConfig {
  text?: string
}

export interface AnchorTurnContext {
  on(event: 'agent/inbox/inserted', listener: (...args: unknown[]) => unknown): void
}

export const name: string
export const ANCHOR_TEXT: string
export function apply(ctx: AnchorTurnContext, config?: AnchorTurnConfig): void
