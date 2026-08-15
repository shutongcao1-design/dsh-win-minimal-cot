/** Type declarations for the anchored-standard tool-bootstrap preset plugin. */

export type ToolBootstrapPromoteOn = 'tool-call' | 'assistant-message' | 'either' | (string & {})
export type ToolBootstrapReasoningEffort = 'off' | 'high' | 'max' | (string & {})

export interface ToolBootstrapConfig {
  shellTools: string[]
  commonTools: string[]
  promoteOn?: ToolBootstrapPromoteOn
  bootstrapMaxTokens?: number
  bootstrapReasoningEffort?: ToolBootstrapReasoningEffort
}

export type ToolBootstrapEvent =
  | 'system-prompt/assemble'
  | 'agent/request'
  | 'agent/pre-step'
  | 'tools/post-execute'

export interface ToolBootstrapContext {
  on(event: ToolBootstrapEvent, listener: (...args: unknown[]) => unknown): void
  logger?: { warn(message: string): void }
}

export const name: string
export const inject: readonly []
export function apply(ctx: ToolBootstrapContext, config: ToolBootstrapConfig): void
