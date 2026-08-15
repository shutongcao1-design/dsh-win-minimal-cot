import { describe, expect, it } from 'vitest'
import { apply as applyToolBootstrap, name as toolBootstrapName } from '../config/agent-presets/anchored-standard/tool-bootstrap.mjs'
import type { ToolBootstrapConfig, ToolBootstrapContext } from '../config/agent-presets/anchored-standard/tool-bootstrap.mjs'
import { apply as applyZeroBootstrap, name as zeroBootstrapName } from '../config/agent-presets/zero-anchored-standard/zero-tool-bootstrap.mjs'
import type { ZeroToolBootstrapContext } from '../config/agent-presets/zero-anchored-standard/zero-tool-bootstrap.mjs'
import { ANCHOR_TEXT, apply as applyAnchorTurn, name as anchorTurnName } from '../config/agent-presets/zero-anchored-standard/anchor-turn.mjs'
import type { AnchorTurnConfig, AnchorTurnContext } from '../config/agent-presets/zero-anchored-standard/anchor-turn.mjs'

interface SessionEventLike {
  type: string
  data?: unknown
}

interface SessionHeaderLike {
  delegationDepth?: number
}

interface SessionLike {
  id: string
  events: SessionEventLike[]
  header?: SessionHeaderLike
}

interface AgentLike {
  session: SessionLike
}

interface ToolLike {
  name: string
}

interface ContentBlockLike {
  type: string
  text: string
}

interface PromptAssemblyLike {
  system?: string
  tools: ToolLike[]
}

interface AssembleContextLike {
  agent: AgentLike | undefined
}

type AssembleListener = (
  assembly: undefined,
  context: AssembleContextLike,
  next: () => Promise<PromptAssemblyLike>,
) => Promise<PromptAssemblyLike>

interface ResolvedRequestLike {
  provider: string
  model: string
  maxTokens?: number
  reasoningEffort?: string
}

interface RequestPayloadLike {
  agent: AgentLike
  turn: number
  step: number
}

type RequestListener = (
  payload: RequestPayloadLike,
  next: () => Promise<ResolvedRequestLike>,
) => Promise<ResolvedRequestLike>

interface MessageLike {
  id: string
  content: ContentBlockLike[]
  source?: { kind?: string }
}

type PreStepDecisionLike =
  | { kind: 'reject' }
  | { kind: 'enter'; messages: MessageLike[] }

type PreStepListener = (
  payload: RequestPayloadLike,
  next: () => Promise<PreStepDecisionLike>,
) => Promise<PreStepDecisionLike>

interface ToolResultLike {
  isError: boolean
  error?: { message: string }
  value?: unknown
  content?: ContentBlockLike[]
}

interface PostExecuteDecisionLike {
  kind: 'accept'
  content?: ContentBlockLike[]
}

type PostExecuteListener = (
  exec: { agent: AgentLike; name: string },
  result: ToolResultLike,
  next: () => Promise<PostExecuteDecisionLike>,
) => Promise<PostExecuteDecisionLike>

interface BootstrapListeners {
  'system-prompt/assemble': AssembleListener
  'agent/request': RequestListener
  'agent/pre-step': PreStepListener
  'tools/post-execute': PostExecuteListener
}

const TOOL_CONFIG: ToolBootstrapConfig = {
  shellTools: ['bash', 'pwsh'],
  commonTools: ['read'],
}

function registerToolBootstrap(config: ToolBootstrapConfig = TOOL_CONFIG) {
  const registered: Partial<BootstrapListeners> = {}
  const warns: string[] = []
  const ctx: ToolBootstrapContext = {
    on(event, callback) {
      switch (event) {
        case 'system-prompt/assemble':
          registered[event] = callback as AssembleListener
          break
        case 'agent/request':
          registered[event] = callback as RequestListener
          break
        case 'agent/pre-step':
          registered[event] = callback as PreStepListener
          break
        case 'tools/post-execute':
          registered[event] = callback as PostExecuteListener
          break
        default:
          throw new Error(`unexpected tool bootstrap event: ${event}`)
      }
    },
    logger: {
      warn(message) {
        warns.push(message)
      },
    },
  }
  applyToolBootstrap(ctx, config)
  return {
    listeners: {
      'system-prompt/assemble': registered['system-prompt/assemble']!,
      'agent/request': registered['agent/request']!,
      'agent/pre-step': registered['agent/pre-step']!,
      'tools/post-execute': registered['tools/post-execute']!,
    },
    warns,
  }
}

const agent = (events: SessionEventLike[], id = 'session'): AgentLike => ({ session: { id, events } })

async function assemble(listener: AssembleListener, events: SessionEventLike[], tools: ToolLike[], id = 'session'): Promise<PromptAssemblyLike> {
  return listener(undefined, { agent: agent(events, id) }, async () => ({ system: 'minimal persona', tools }))
}

async function request(listener: RequestListener, events: SessionEventLike[], resolved: ResolvedRequestLike, id = 'session'): Promise<ResolvedRequestLike> {
  return listener({ agent: agent(events, id), turn: 1, step: 1 }, async () => resolved)
}

async function prestep(listener: PreStepListener, events: SessionEventLike[], messages: MessageLike[], id = 'session'): Promise<PreStepDecisionLike> {
  return listener({ agent: agent(events, id), turn: 1, step: 1 }, async () => ({ kind: 'enter', messages }))
}

describe('anchored-standard tool bootstrap', () => {
  it('exports a diagnostic plugin name', () => {
    expect(toolBootstrapName).toBe('anchored-tool-bootstrap')
  })

  it('first assembly exposes one platform shell and read', async () => {
    const { listeners } = registerToolBootstrap()
    const tools = [{ name: 'pwsh' }, { name: 'read' }, { name: 'edit' }, { name: 'write' }]
    const result = await assemble(listeners['system-prompt/assemble'], [], tools)
    expect(result.tools.map(tool => tool.name)).toEqual(['pwsh', 'read'])
  })

  it('a durable tool call promotes the complete catalog', async () => {
    const { listeners } = registerToolBootstrap()
    const tools = [{ name: 'pwsh' }, { name: 'read' }, { name: 'edit' }, { name: 'grep' }]
    const result = await assemble(listeners['system-prompt/assemble'], [{ type: 'tool/call', data: { name: 'read' } }], tools)
    expect(result.tools).toEqual(tools)
  })

  it('a first assistant message promotes by default', async () => {
    const { listeners } = registerToolBootstrap()
    const tools = [{ name: 'pwsh' }, { name: 'read' }, { name: 'write' }]
    const result = await assemble(listeners['system-prompt/assemble'], [{ type: 'assistant/message' }], tools)
    expect(result.tools).toEqual(tools)
  })

  it('promoteOn tool-call requires a tool call', async () => {
    const { listeners } = registerToolBootstrap({ ...TOOL_CONFIG, promoteOn: 'tool-call' })
    const tools = [{ name: 'bash' }, { name: 'read' }, { name: 'write' }]
    const replyOnly = await assemble(listeners['system-prompt/assemble'], [{ type: 'assistant/message' }], tools, 'a')
    expect(replyOnly.tools.map(tool => tool.name)).toEqual(['bash', 'read'])
    const withCall = await assemble(listeners['system-prompt/assemble'], [{ type: 'tool/call' }], tools, 'b')
    expect(withCall.tools).toEqual(tools)
  })

  it('promoteOn assistant-message promotes after any first reply', async () => {
    const { listeners } = registerToolBootstrap({ ...TOOL_CONFIG, promoteOn: 'assistant-message' })
    const tools = [{ name: 'bash' }, { name: 'read' }, { name: 'write' }]
    const result = await assemble(listeners['system-prompt/assemble'], [{ type: 'assistant/message' }], tools)
    expect(result.tools).toEqual(tools)
  })

  it('sessions derive promotion independently from their own events', async () => {
    const { listeners } = registerToolBootstrap()
    const tools = [{ name: 'bash' }, { name: 'read' }, { name: 'write' }]
    const promoted = await assemble(listeners['system-prompt/assemble'], [{ type: 'tool/call' }], tools, 'a')
    const fresh = await assemble(listeners['system-prompt/assemble'], [], tools, 'b')
    expect(promoted.tools).toEqual(tools)
    expect(fresh.tools.map(tool => tool.name)).toEqual(['bash', 'read'])
  })

  it('promotion is memoized per session id within one process', async () => {
    const { listeners } = registerToolBootstrap()
    const tools = [{ name: 'bash' }, { name: 'read' }, { name: 'write' }]
    const first = await assemble(listeners['system-prompt/assemble'], [{ type: 'tool/call' }], tools, 'memo')
    expect(first.tools).toEqual(tools)
    const second = await assemble(listeners['system-prompt/assemble'], [], tools, 'memo')
    expect(second.tools).toEqual(tools)
  })

  it('a missing bootstrap shell degrades gracefully to the full catalog', async () => {
    const { listeners, warns } = registerToolBootstrap()
    const tools = [{ name: 'read' }, { name: 'edit' }]
    const result = await assemble(listeners['system-prompt/assemble'], [], tools)
    expect(result.tools).toEqual(tools)
    expect(warns.length).toBeGreaterThan(0)
  })

  it('invalid promoteOn values fail at apply time', () => {
    expect(() => registerToolBootstrap({ ...TOOL_CONFIG, promoteOn: 'bogus' })).toThrow(/promoteOn/)
  })

  it('invalid bootstrapMaxTokens fails at apply time', () => {
    expect(() => registerToolBootstrap({ ...TOOL_CONFIG, bootstrapMaxTokens: 0 })).toThrow(/bootstrapMaxTokens/)
  })

  it('invalid tool lists fail at apply time', () => {
    expect(() => registerToolBootstrap({ ...TOOL_CONFIG, commonTools: [] })).toThrow(/commonTools/)
    expect(() => registerToolBootstrap({ ...TOOL_CONFIG, shellTools: [''] })).toThrow(/shellTools/)
  })

  it('first request is capped to bootstrapMaxTokens', async () => {
    const { listeners } = registerToolBootstrap({ ...TOOL_CONFIG, bootstrapMaxTokens: 1024 })
    const resolved = await request(listeners['agent/request'], [], { provider: 'deepseek-official', model: 'deepseek-v4-pro' })
    expect(resolved.maxTokens).toBe(1024)
    expect(resolved.provider).toBe('deepseek-official')
  })

  it('after promotion, the injected cap is stripped so the default returns', async () => {
    const { listeners } = registerToolBootstrap({ ...TOOL_CONFIG, bootstrapMaxTokens: 1024 })
    const resolved = await request(listeners['agent/request'], [{ type: 'tool/call' }], { provider: 'x', model: 'y', maxTokens: 1024 })
    expect(resolved.maxTokens).toBeUndefined()
  })

  it('after promotion, a different maxTokens is preserved', async () => {
    const { listeners } = registerToolBootstrap({ ...TOOL_CONFIG, bootstrapMaxTokens: 1024 })
    const resolved = await request(listeners['agent/request'], [{ type: 'tool/call' }], { provider: 'x', model: 'y', maxTokens: 256000 })
    expect(resolved.maxTokens).toBe(256000)
  })

  it('bootstrap pre-step strips skill-catalog and agent-instructions messages', async () => {
    const { listeners } = registerToolBootstrap()
    const messages = [
      { id: 'm1', content: [{ type: 'text', text: 'user message' }] },
      { id: 'm2', content: [{ type: 'text', text: '<system-reminder>skills...</system-reminder>' }], source: { kind: 'skill-catalog' } },
      { id: 'm3', content: [{ type: 'text', text: '# AGENTS.md content' }], source: { kind: 'agent-instructions' } },
    ]
    const decision = await prestep(listeners['agent/pre-step'], [], messages)
    expect(decision.kind).toBe('enter')
    if (decision.kind === 'enter') {
      expect(decision.messages.map(message => message.id)).toEqual(['m1'])
    }
  })

  it('promoted pre-step keeps injected context messages', async () => {
    const { listeners } = registerToolBootstrap()
    const messages = [
      { id: 'm1', content: [{ type: 'text', text: 'user message' }] },
      { id: 'm2', content: [{ type: 'text', text: 'skill catalog' }], source: { kind: 'skill-catalog' } },
    ]
    const decision = await prestep(listeners['agent/pre-step'], [{ type: 'tool/call' }], messages)
    expect(decision.kind).toBe('enter')
    if (decision.kind === 'enter') {
      expect(decision.messages.map(message => message.id)).toEqual(['m1', 'm2'])
    }
  })

  it('reject decisions pass through untouched', async () => {
    const { listeners } = registerToolBootstrap()
    const decision = await listeners['agent/pre-step']({ agent: agent([]), turn: 1, step: 1 }, async () => ({ kind: 'reject' }))
    expect(decision.kind).toBe('reject')
  })

  it('optional bootstrapReasoningEffort applies during bootstrap and restores after promotion', async () => {
    const { listeners } = registerToolBootstrap({ ...TOOL_CONFIG, bootstrapReasoningEffort: 'max' })
    const capped = await request(listeners['agent/request'], [], { provider: 'x', model: 'y' })
    expect(capped.reasoningEffort).toBe('max')
    const restored = await request(listeners['agent/request'], [{ type: 'tool/call' }], { provider: 'x', model: 'y', maxTokens: 1024, reasoningEffort: 'max' })
    expect(restored.reasoningEffort).toBeUndefined()
    expect(restored.maxTokens).toBeUndefined()
  })

  it('invalid bootstrapReasoningEffort fails at apply time', () => {
    expect(() => registerToolBootstrap({ ...TOOL_CONFIG, bootstrapReasoningEffort: 'turbo' })).toThrow(/bootstrapReasoningEffort/)
  })

  it('a failed tool call still promotes because promotion is durable-call based', async () => {
    const { listeners } = registerToolBootstrap()
    const tools = [{ name: 'bash' }, { name: 'read' }, { name: 'write' }]
    const result = await assemble(listeners['system-prompt/assemble'], [{ type: 'tool/call', data: { name: 'read' } }], tools)
    expect(result.tools).toEqual(tools)
    // The same durable call shape is produced before execution, so a later
    // ToolCallError/UNKNOWN_TOOL result cannot re-bootstrap the session.
  })

  it('bootstrap tool errors get a recovery hint; promoted and successful calls do not', async () => {
    const { listeners } = registerToolBootstrap()
    const listener = listeners['tools/post-execute']
    const nextAccept = async (): Promise<PostExecuteDecisionLike> => ({ kind: 'accept' })
    const failed = await listener(
      { agent: agent([]), name: 'read' },
      { isError: true, error: { message: 'nope' }, content: [{ type: 'text', text: 'Error: nope' }] },
      nextAccept,
    )
    expect(failed.kind).toBe('accept')
    expect(failed.content?.at(-1)?.text).toContain('complete tool catalog')

    const promoted = await listener(
      { agent: agent([{ type: 'tool/call' }]), name: 'read' },
      { isError: true, error: { message: 'nope' }, content: [{ type: 'text', text: 'Error: nope' }] },
      nextAccept,
    )
    expect(promoted.content).toBeUndefined()

    const success = await listener(
      { agent: agent([]), name: 'read' },
      { isError: false, value: {}, content: [{ type: 'text', text: 'ok' }] },
      nextAccept,
    )
    expect(success.content).toBeUndefined()
  })
})

function registerZeroBootstrap() {
  let listener: AssembleListener | undefined
  const warns: string[] = []
  const ctx: ZeroToolBootstrapContext = {
    on(event, callback) {
      expect(event).toBe('system-prompt/assemble')
      listener = callback as AssembleListener
    },
    logger: {
      warn(message) {
        warns.push(message)
      },
    },
  }
  applyZeroBootstrap(ctx)
  if (!listener) throw new Error('zero tool bootstrap did not register a system prompt listener')
  return { listener, warns }
}

function assembleZero(
  listener: AssembleListener,
  events: SessionEventLike[],
  tools: ToolLike[],
  header: SessionHeaderLike = {},
  id = 'session',
): Promise<PromptAssemblyLike> {
  return listener(
    undefined,
    { agent: { session: { id, events, header } } },
    async () => ({ system: 'minimal persona', tools }),
  )
}

interface InboxInsertedMessageLike {
  source?: { kind?: string; plugin?: string }
}

interface AnchorMessageLike {
  id?: string
  role: string
  content: ContentBlockLike[]
  source?: {
    kind?: string
    plugin?: string
    form?: string
    summary?: string
  }
}

interface AnchorAgentLike {
  session: {
    header: { delegationDepth: number }
    events: SessionEventLike[]
  }
  inbox: {
    prepend(target: string, message: AnchorMessageLike): void
  }
}

type InboxInsertedListener = (payload: { agent: AnchorAgentLike; message: InboxInsertedMessageLike }) => void

interface PrependRecordLike {
  target: string
  message: AnchorMessageLike
}

function registerAnchorTurn(config: AnchorTurnConfig = {}) {
  let listener: InboxInsertedListener | undefined
  const ctx: AnchorTurnContext = {
    on(event, callback) {
      expect(event).toBe('agent/inbox/inserted')
      listener = callback
    },
  }
  applyAnchorTurn(ctx, config)
  if (!listener) throw new Error('anchor turn did not register an inbox listener')
  return listener
}

function anchorAgent({ depth = 0, events = [] }: { depth?: number; events?: SessionEventLike[] } = {}) {
  const prepends: PrependRecordLike[] = []
  const subject: AnchorAgentLike = {
    session: { header: { delegationDepth: depth }, events },
    inbox: {
      prepend(target, message) {
        prepends.push({ target, message })
      },
    },
  }
  return { subject, prepends }
}

describe('zero-anchored-standard bootstrap', () => {
  it('exports a diagnostic plugin name', () => {
    expect(zeroBootstrapName).toBe('zero-tool-bootstrap')
  })

  it('the first top-level assembly exposes zero tools', async () => {
    const { listener } = registerZeroBootstrap()
    const tools = [{ name: 'bash' }, { name: 'read' }, { name: 'edit' }]
    const result = await assembleZero(listener, [], tools)
    expect(result.tools).toEqual([])
  })

  it('a durable assistant message promotes the complete catalog', async () => {
    const { listener } = registerZeroBootstrap()
    const tools = [{ name: 'bash' }, { name: 'read' }, { name: 'edit' }, { name: 'grep' }]
    const result = await assembleZero(listener, [{ type: 'assistant/message' }], tools)
    expect(result.tools).toEqual(tools)
  })

  it('subagents see the full catalog from their first request', async () => {
    const { listener } = registerZeroBootstrap()
    const tools = [{ name: 'bash' }, { name: 'read' }, { name: 'write' }]
    const result = await assembleZero(listener, [], tools, { delegationDepth: 1 })
    expect(result.tools).toEqual(tools)
  })

  it('an assembly outside an agent keeps the full catalog', async () => {
    const { listener } = registerZeroBootstrap()
    const tools = [{ name: 'bash' }, { name: 'read' }]
    const result = await listener(undefined, { agent: undefined }, async () => ({ tools }))
    expect(result.tools).toEqual(tools)
  })

  it('promotion is memoized per session id within one process', async () => {
    const { listener } = registerZeroBootstrap()
    const tools = [{ name: 'bash' }, { name: 'read' }, { name: 'write' }]
    const promoted = await assembleZero(listener, [{ type: 'assistant/message' }], tools, {}, 'memo')
    expect(promoted.tools).toEqual(tools)
    const again = await assembleZero(listener, [], tools, {}, 'memo')
    expect(again.tools).toEqual(tools)
  })
})

describe('zero-anchored-standard anchor turn', () => {
  it('exports a diagnostic plugin name and default anchor text', () => {
    expect(anchorTurnName).toBe('zero-anchored-anchor-turn')
    expect(ANCHOR_TEXT.length).toBeGreaterThan(0)
  })

  it('the first user message prepends the default anchor ahead of it', () => {
    const listener = registerAnchorTurn()
    const { subject, prepends } = anchorAgent()
    listener({ agent: subject, message: { source: { kind: 'user' } } })
    expect(prepends).toHaveLength(1)
    expect(prepends[0]?.target).toBe('next-turn')
    expect(prepends[0]?.message.role).toBe('user')
    expect(prepends[0]?.message.content[0]?.text).toBe(ANCHOR_TEXT)
    expect(prepends[0]?.message.source?.plugin).toBe(anchorTurnName)
  })

  it('config text overrides the default anchor', () => {
    const custom = 'Custom anchor.'
    const listener = registerAnchorTurn({ text: custom })
    const { subject, prepends } = anchorAgent()
    listener({ agent: subject, message: { source: { kind: 'user' } } })
    expect(prepends[0]?.message.content[0]?.text).toBe(custom)
  })

  it('plugin-sourced messages never re-anchor', () => {
    const listener = registerAnchorTurn()
    const { subject, prepends } = anchorAgent()
    listener({ agent: subject, message: { source: { kind: 'plugin', plugin: anchorTurnName } } })
    expect(prepends).toHaveLength(0)
  })

  it('sessions with a prior user message are not anchored again', () => {
    const listener = registerAnchorTurn()
    const { subject, prepends } = anchorAgent({ events: [{ type: 'user/message' }] })
    listener({ agent: subject, message: { source: { kind: 'user' } } })
    expect(prepends).toHaveLength(0)
  })

  it('subagents are never anchored', () => {
    const listener = registerAnchorTurn()
    const { subject, prepends } = anchorAgent({ depth: 1 })
    listener({ agent: subject, message: { source: { kind: 'user' } } })
    expect(prepends).toHaveLength(0)
  })
})
