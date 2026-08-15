# Agent Note: 提示词精简方案分析与实施记录

Status: proposed

[English](2026-08-15-prompt-trimming-options.md) | 中文

> 状态：**proposed（分析稿）**；本笔记在 2026-08-15 整理供审阅。分析稿之后工作区实际实施了范围受限的提示词精简与 Windows minimal 回退，见文末“后续实施记录”。背景：用户请求“精简提示词”，并强调“保留所有完整功能，和工具调用方法”。之后用户配置了 `DEEPSEEK_API_KEY`（`.env`，长度 35，未打印值）。

## 为什么需要审阅

精简 `packages/**/src` 中的模型可见提示词文本会同步影响：

1. **`system-prompt.expected.md` 快照**（逐字锁定真实系统提示词全文）
2. **单元测试 `toContain` 断言**（锁定关键短语）
3. **`toMatchInlineSnapshot`**（`ui-deliverables`）
4. **常量引用**（如 `LSP_PROMPT_TEXT`）

由于无法用真实 API 重录，只能手动同步以上所有文件——这是纯文本、可审阅、可回滚（git）的，但工作量大。

## 精简候选清单（按收益排序）

### 1. 大段指导文本（收益最大）

| 文件 | 文本 | 精简方向 |
|---|---|---|
| `packages/extensions/tool-cordis/src/prompt.ts` | `CORDIS_SYSTEM_PROMPT` | 删解释性段落，保留 7 个工具的操作指令 |
| `packages/bundle/web-app/src/index.ts` | `webSurfacePrompt` | 压缩 HMR/构建说明 |
| `packages/goal/tool-goal/src/index.ts` | `guidance(blockedAfter)` | 压缩 goal 策略说明 |
| `packages/subagent/tool-subagent-report/src/index.ts` | `tool:report` section | 压缩报告时机说明 |
| `packages/jobs/tool-jobs/src/index.ts` | `tool:jobs` section | 压缩 job 生命周期说明 |

### 2. 工具指导 section（中收益，但影响面最广）

`tool:read` / `tool:write` / `tool:edit` / `tool:glob` / `tool:grep` / `tool:lsp` / `tool:pty` / `tool:web_search` / `tool:web_fetch` / `tool:session-query` / `tool:ralph` / `tool:workflow` / `tool:subagent` 等，每段约 200-400 字符，全部出现在多个快照中。

### 3. 运行时上下文（低收益）

`sandbox:policy` / `approval:policy` / `subagent:delegation` —— 只在特定场景出现，精简空间小。

## 关键约束

section 名、order、变量名、工具调用方法、接口签名**完全不变**；只改模型可见 `text` 内容。

## 2026-08-15 初步评估

用户配置 key 后重新审视：大多数提示词 section 已是高度精炼的模型行为规范，无实质冗余可删。`CORDIS_SYSTEM_PROMPT` 按需启用且属于工具操作手册，激进精简会违背“保留所有完整功能，和工具调用方法”的要求。初步结论偏保守：不建议为精简而破坏精心设计的提示词。

## 后续实施记录（分析稿之后）

最终仍实施了范围受限的精简，并同步了受影响测试与快照：

- 压缩 `CORDIS_SYSTEM_PROMPT`、`webSurfacePrompt`、goal 策略、subagent report、jobs 等大段提示词。
- 压缩 `tool:read` / `tool:write` / `tool:edit` / `tool:glob` / `tool:grep` / `tool:lsp` / `tool:pty` / `tool:web_search` / `tool:web_fetch` / `tool:session-query` / `tool:ralph` / `tool:workflow` / `tool:subagent` 等工具指导。
- `minimal` preset 在 win32 上禁用 bash PTY 栈并回退到一次性 `pwsh`，保持“单 shell + `str_replace_editor`”双工具形态。
- `fs-local` 的 `listDirectory` 遇到权限拒绝的子项时不再让整个父目录列表失败；`str_replace_editor` 的 `view` 对深层不可读目录同样容错；Windows 下无 Developer Mode 的 symlink 测试自动跳过。
- 同步更新了 `system-prompt.expected.md`、`tool-schemas.expected.json` 和相关测试断言。

验证与清理：

- 受影响包的单元/集成测试、`windows-shell.spec.ts`、`web-agent-presets.e2e.ts` 均通过。
- 快照检查曾发现 19 个 `session*.jsonl` 被写入本机随机 UUID/绝对临时路径，已撤销。
- goal 快照在刷新并重跑 `pnpm test:snapshot` 验证中。

> 密钥安全提示：请勿通过对话/工具向我提供任何 API key；密钥只应存在于本机 `.env` 或环境变量中。

## 后续新增：锚定标准 preset 家族（2026-08-15 第二轮）

在提示词精简之外，新增三个仅追加的实验 preset，不修改 standard/minimal/code/cordis 的既有行为：

- `anchored-standard`：首次模型请求只暴露当前平台 shell + `read`，并封顶 `bootstrapMaxTokens`；首个持久 `tool/call` 或 `assistant/message`（`promoteOn: either`）后开放完整 Standard 目录。
- `web-anchored-standard`：同上，但首次目录为 shell + `read` + `web_search`，用于在锚定阶段即允许联网检索。
- `zero-anchored-standard`：首次顶层请求暴露 0 个工具，`anchor-turn` 注入固定锚定轮；锚定回复落库后开放完整 Standard；子 agent 始终看到完整目录。

实现要点与风险控制：

- 晋升状态从持久 session events 推导并按 session 在进程内记忆化，resume/reload 不丢状态。
- 任一持久 `tool/call` 都晋升，与调用结果无关：失败的调用（含 Code Mode 的 `ToolCallError`）不会把会话困在 bootstrap。
- bootstrap 工具缺失时降级为完整目录并一次性告警；非法 `promoteOn` / `bootstrapMaxTokens` / `bootstrapReasoningEffort` 在挂载时失败；插件自身异常也降级为完整目录。
- `bootstrapReasoningEffort` 为可选配置，默认不覆盖 provider/deployment 默认值，避免 thinking-disabled 部署失败。
- 单元测试覆盖两个 bootstrap 插件与 anchor-turn；`windows-shell.spec.ts` 覆盖平台门控；`web-agent-presets.e2e.ts` 覆盖真实组合与晋升。
