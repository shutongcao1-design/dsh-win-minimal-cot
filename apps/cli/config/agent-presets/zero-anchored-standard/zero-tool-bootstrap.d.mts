/** Type declarations for the zero-anchored-standard zero-tool-bootstrap preset plugin. */

export interface ZeroToolBootstrapContext {
  on(event: 'system-prompt/assemble', listener: (...args: unknown[]) => unknown): void
  logger?: { warn(message: string): void }
}

export const name: string
export function apply(ctx: ZeroToolBootstrapContext): void
