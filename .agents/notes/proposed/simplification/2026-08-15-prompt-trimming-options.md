# Agent Note: Prompt trimming options and implementation record

Status: proposed

English | [中文](2026-08-15-prompt-trimming-options.zh.md)

> Status: **proposed (analysis draft)**; compiled on 2026-08-15 for review. After this draft, the workspace implemented a scoped prompt trim and the Windows minimal fallback; see "Follow-up implementation record" at the end. Background: the user asked to "trim prompts" while preserving "all complete functionality and tool-call methods." The user then configured `DEEPSEEK_API_KEY` (`.env`, length 35; value not printed).

## Why review is needed

Trimming model-visible prompt text under `packages/**/src` changes, in lockstep:

1. **`system-prompt.expected.md` snapshots** (verbatim copies of the real system prompt)
2. **unit-test `toContain` assertions** (pin key phrases)
3. **`toMatchInlineSnapshot`** (`ui-deliverables`)
4. **constant references** (such as `LSP_PROMPT_TEXT`)

Because real-API re-recording was unavailable, all of these files had to be synchronized by hand: plain text, reviewable, and git-revertible, but labor-intensive.

## Trim candidates (ordered by payoff)

### 1. Large guidance blocks (highest payoff)

| File | Text | Trim direction |
|---|---|---|
| `packages/extensions/tool-cordis/src/prompt.ts` | `CORDIS_SYSTEM_PROMPT` | Remove explanatory paragraphs, keep the operating instructions for the 7 tools |
| `packages/bundle/web-app/src/index.ts` | `webSurfacePrompt` | Compress the HMR/build notes |
| `packages/goal/tool-goal/src/index.ts` | `guidance(blockedAfter)` | Compress the goal strategy guidance |
| `packages/subagent/tool-subagent-report/src/index.ts` | `tool:report` section | Compress the report-timing guidance |
| `packages/jobs/tool-jobs/src/index.ts` | `tool:jobs` section | Compress the job lifecycle guidance |

### 2. Tool guidance sections (medium payoff, broadest blast radius)

`tool:read` / `tool:write` / `tool:edit` / `tool:glob` / `tool:grep` / `tool:lsp` / `tool:pty` / `tool:web_search` / `tool:web_fetch` / `tool:session-query` / `tool:ralph` / `tool:workflow` / `tool:subagent`, and others. Each section is roughly 200-400 characters and appears in multiple snapshots.

### 3. Runtime context (low payoff)

`sandbox:policy` / `approval:policy` / `subagent:delegation` appear only in specific scenarios, leaving little room to trim.

## Key constraints

Section names, order, variable names, tool-call methods, and interface signatures must remain completely unchanged; only the model-visible `text` content may change.

## 2026-08-15 initial assessment

After the user configured the key, a fresh review concluded that most prompt sections are already highly distilled model-behavior specifications with no material redundancy to remove. `CORDIS_SYSTEM_PROMPT` is enabled on demand and is effectively a tool operating manual; aggressive trimming would violate the requirement to "preserve all complete functionality and tool-call methods." The initial conclusion leaned conservative: do not damage carefully designed prompts just to make them shorter.

## Follow-up implementation record (after the draft)

A scoped trim was implemented after all, and affected tests and snapshots were synchronized:

- Compressed `CORDIS_SYSTEM_PROMPT`, `webSurfacePrompt`, goal strategy, subagent report, jobs, and other large prompt blocks.
- Compressed `tool:read` / `tool:write` / `tool:edit` / `tool:glob` / `tool:grep` / `tool:lsp` / `tool:pty` / `tool:web_search` / `tool:web_fetch` / `tool:session-query` / `tool:ralph` / `tool:workflow` / `tool:subagent`, and other tool guidance.
- The `minimal` preset disables the bash PTY stack on win32 and falls back to one-shot `pwsh`, keeping the "single shell + `str_replace_editor`" two-tool shape.
- `fs-local` `listDirectory` no longer fails the whole parent listing when a child entry is permission-denied; `str_replace_editor` `view` tolerates unreadable nested directories the same way; Windows symlink tests skip automatically without Developer Mode.
- Updated `system-prompt.expected.md`, `tool-schemas.expected.json`, and related test assertions.

Verification and cleanup:

- Unit/integration tests for affected packages, `windows-shell.spec.ts`, and `web-agent-presets.e2e.ts` all pass.
- Snapshot checking found 19 `session*.jsonl` files that had been written with machine-specific random UUIDs or absolute temporary paths; those changes were reverted.
- Goal snapshots are being verified by refreshing and rerunning `pnpm test:snapshot`.

> Key-security reminder: never provide any API key through conversation or tools; keys belong only in the local `.env` or environment variables.

## Follow-up addition: anchored standard preset family (2026-08-15 round two)

Beyond prompt trimming, three add-only experimental presets were introduced; existing standard/minimal/code/cordis behavior is unchanged:

- `anchored-standard`: the first model request exposes only the current platform shell plus `read` and caps `bootstrapMaxTokens`; the complete Standard catalog opens after the first durable `tool/call` or `assistant/message` (`promoteOn: either`).
- `web-anchored-standard`: same as above, but the first catalog is shell + `read` + `web_search`, allowing web retrieval during the anchor phase.
- `zero-anchored-standard`: the first top-level request exposes 0 tools and `anchor-turn` injects a fixed anchor round; the complete Standard catalog opens after the anchor reply is durable; subagents always see the full catalog.

Implementation points and risk controls:

- Promotion state is derived from durable session events and memoized per session within the process, so resume/reload does not lose state.
- Any durable `tool/call` promotes regardless of its result: failed calls (including Code Mode `ToolCallError`) cannot trap a session in bootstrap.
- Missing bootstrap tools degrade to the full catalog with a one-time warning; invalid `promoteOn` / `bootstrapMaxTokens` / `bootstrapReasoningEffort` fail at mount; plugin exceptions also degrade to the full catalog.
- `bootstrapReasoningEffort` is optional and by default does not override provider/deployment defaults, avoiding thinking-disabled deployment failures.
- Unit tests cover both bootstrap plugins and anchor-turn; `windows-shell.spec.ts` covers platform gating; `web-agent-presets.e2e.ts` covers real composition and promotion.
