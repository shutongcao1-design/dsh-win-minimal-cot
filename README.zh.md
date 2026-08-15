# dsh-win-minimal

[English](README.md) | 中文

这是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的 Windows 优先社区分支。本仓库保留完整 harness 源码，并修改官方 **极简模式（Minimal）**：Windows 上使用单个管道执行的 `pwsh` 工具加 `str_replace_editor`，不需要 Bash PTY，也不需要 WSL。

> 社区项目，不是 DeepSeek 官方产品，不代表 DeepSeek 的认可或背书。

## 效果范围：只有极简模式有该效果

本文说明的 **We Let's Think** 思考链效果，只对 **Minimal（极简模式）** 成立。

在本仓库的 Windows 测试环境中（DeepSeek Harness `0.1.0-rc.5`、Node.js 24、原生 Windows、DeepSeek V4 Pro、`reasoningEffort=max`），只有 Minimal 预设稳定表现为 `we` / `let's` 风格的思考链，几乎没有 `let me` 标记。

原因是 Minimal 独有的组合：

- Windows 下 Minimal 只暴露两个工具：`pwsh` 和 `str_replace_editor`。
- Minimal 使用完整的 minimal persona 提示词，并且不注入运行时上下文快照。
- Standard、PTC、Code、Cordis 都会暴露更大的工具目录；本仓库中的 anchored 实验预设也会暴露 bootstrap 目录或额外工具。

**不要期待 Standard、PTC、Code、Cordis 或 anchored 实验预设复现该效果。** 以上观察在固定版本下可复现，但不构成对所有模型、所有任务或未来 harness 版本的保证。

## 相对上游的改动

- Windows 极简模式：
  - `win32` 下禁用 `terminal-bash` 和 `persistent-bash`。
  - `win32` 下仅启用 `tool-pwsh` 作为唯一的 shell 工具。
  - `str_replace_editor` 保留为第二个工具。
  - 关闭后台执行（`enableRunInBackground: false`）。
  - POSIX 平台行为不变：持久 `bash` 加 `str_replace_editor`。
- 精简了若干模型可见提示词文本；section 名称、顺序、工具调用方法和接口签名保持不变。
- `fs-local` 目录列表遇到权限拒绝的子项时，不再让整个父目录列表失败；`str_replace_editor` 的 `view` 对深层不可读目录同样容错。
- Windows 未开启 Developer Mode 时，symlink 测试会自动跳过。
- 同步更新了受提示词精简影响的测试与快照。

## 环境要求

- Windows 10/11 原生环境，不要求 WSL
- Node.js `^22.19.0 || >=24.0.0`
- pnpm `11.7.0`
- `PATH` 中存在 PowerShell 7（`pwsh`）

## 运行

### 从源码运行

```powershell
git clone https://github.com/<your-account>/dsh-win-minimal.git
cd dsh-win-minimal
pnpm install
pnpm run build
pnpm dsh web
```

打开 `http://127.0.0.1:3080`，新建空白会话，选择 **极简模式（Minimal）**。不要在已经产生内容的会话中途切换 preset。

## 验证

新建空白会话并使用 Minimal preset 后发送一条消息：

- 模型应只看到两个工具：`pwsh` 和 `str_replace_editor`。
- 在 DeepSeek V4 Pro 且 `reasoningEffort=max` 时，首个 reasoning 块应呈现上文描述的 `we` / `let's` 风格。
- 其他 preset 会暴露更多工具，不应被用来复现这一观察。

导出 session JSONL 并检查 `request/header` 事件即可确认：Minimal 在整个会话中始终只有一个 shell 工具加 editor。

## 实验预设

本仓库还包含以下实验预设：

- `anchored-standard`
- `web-anchored-standard`
- `zero-anchored-standard`

它们用于与 [`xiaobright/dsh-anchored-standard`](https://github.com/xiaobright/dsh-anchored-standard) 等方案做对比实验，不改变上面的结论：本文档描述的 We Let's Think 效果仅适用于 Minimal。

## 兼容范围

- 上游版本：DeepSeek Harness `0.1.0-rc.5`
- 上游提交：`47f943859b`
- 开发环境：原生 Windows + Node.js `24`

DeepSeek Harness 目前仍是开发者预览版，未来可能出现破坏性变更。升级前应先对照上游改动。

## 许可证

MIT。Fork 自 [`deepseek-ai/deepseek-harness`](https://github.com/deepseek-ai/deepseek-harness)。DeepSeek 原始版权和第三方声明保留在 [`LICENSE`](./LICENSE) 和 [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)。