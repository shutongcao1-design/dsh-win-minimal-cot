# dsh-win-minimal

English | [中文](README.zh.md)

A Windows-first community fork of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). This repository keeps the full harness buildable from source and patches the official **Minimal** preset so Windows runs a single piped `pwsh` tool plus `str_replace_editor` — no Bash PTY or WSL required.

> Community project. It is not an official DeepSeek product and is not affiliated with or endorsed by DeepSeek.

## Scope: only Minimal has this effect

The **We Let's Think** reasoning behavior documented here is claimed for the **Minimal preset only**.

In this repository's Windows test environment (DeepSeek Harness `0.1.0-rc.5`, Node.js 24, native Windows, DeepSeek V4 Pro with `reasoningEffort=max`), the Minimal preset is the only preset observed to open with a stable `we` / `let's` reasoning trajectory and essentially no `let me` markers.

Why Minimal specifically:

- On Windows, Minimal exposes exactly two tools: `pwsh` and `str_replace_editor`.
- Minimal keeps the complete minimal persona prompt and suppresses the runtime-context snapshot injection.
- Standard, PTC, Code, and Cordis expose larger tool catalogs; the experimental anchored presets in this repository expose bootstrap catalogs and/or extra tools.

**Do not expect this behavior from Standard, PTC, Code, Cordis, or the experimental anchored presets.** The observation is reproducible for the pinned versions above, not a guarantee for other models, prompts, or future DeepSeek Harness releases.

## What changed from upstream

- Windows Minimal preset:
  - `terminal-bash` and `persistent-bash` are disabled on `win32`.
  - `tool-pwsh` is enabled only on `win32` as the single shell tool.
  - `str_replace_editor` remains the second tool.
  - Background execution stays off (`enableRunInBackground: false`).
  - POSIX behavior is unchanged: persistent `bash` plus `str_replace_editor`.
- Model-visible prompt text was trimmed in several packages. Section names, section order, tool-call methods, and interface signatures are unchanged.
- `fs-local` directory listing no longer fails the whole parent listing when a child entry is permission-denied; `str_replace_editor` `view` is similarly tolerant of unreadable nested directories.
- Windows symlink tests skip automatically when Developer Mode is unavailable.
- Snapshot and test fixtures were updated to match the trimmed prompts.

## Requirements

- Windows 10/11, native (WSL is not required)
- Node.js `^22.19.0 || >=24.0.0`
- pnpm `11.7.0`
- PowerShell 7 (`pwsh`) on `PATH`

## Run

### Run from source

```powershell
git clone https://github.com/<your-account>/dsh-win-minimal.git
cd dsh-win-minimal
pnpm install
pnpm run build
pnpm dsh web
```

Open `http://127.0.0.1:3080`, create a blank session, and select **Minimal / 极简模式**. Do not switch an active session from another preset.

## Verify

Create a blank session with the Minimal preset and send one request:

- The model should see exactly two tools: `pwsh` and `str_replace_editor`.
- The first reasoning block should follow the `we` / `let's` style described above (on DeepSeek V4 Pro with `reasoningEffort=max`).
- Other presets expose more tools and should not be used to reproduce this observation.

To check the persisted catalog, export the session JSONL and inspect the `request/header` events: Minimal should keep one shell tool plus the editor for the whole session.

## Experimental presets

This repository also contains experimental presets:

- `anchored-standard`
- `web-anchored-standard`
- `zero-anchored-standard`

They are included for comparison with work such as [`xiaobright/dsh-anchored-standard`](https://github.com/xiaobright/dsh-anchored-standard) and do **not** change the claim above: the We Let's Think behavior documented in this README applies to Minimal only.

## Compatibility

- Upstream: DeepSeek Harness `0.1.0-rc.5`
- Upstream commit: `47f943859b`
- Developed on native Windows with Node.js `24`

DeepSeek Harness is still a developer preview and may introduce compatibility-breaking changes. Review upstream changes before upgrading.

## License

MIT. Forked from [`deepseek-ai/deepseek-harness`](https://github.com/deepseek-ai/deepseek-harness). Original DeepSeek copyright and third-party notices remain in [`LICENSE`](./LICENSE) and [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).