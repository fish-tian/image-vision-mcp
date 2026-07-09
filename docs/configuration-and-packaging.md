# Configuration And Packaging Design

This document explains the current configuration and release packaging design for `image-vision-mcp`.

## Goals

The release package should be usable without running `npm install` or `bun install`.

The current release strategy is:

- Bundle runtime dependencies into `dist/index.js` with Bun.
- Ship a minimal `package.json` containing `"type": "module"`.
- Ship `config.example.json` for user configuration.
- Ship `README.md` and `SKILL.md` as the default Chinese project overview and installation guide.
- Ship `README.zh-CN.md` and `SKILL.zh-CN.md` as compatibility aliases for Chinese users.
- Avoid platform-specific installer scripts such as `.ps1` and `.sh`.

## Runtime Configuration

The default user config path is:

```text
~/.image-vision-mcp/config.json
```

Configuration priority is:

```text
non-empty config.json values > environment variables > built-in defaults
```

The config file shape is:

```json
{
  "api": {
    "authToken": "",
    "baseUrl": "",
    "model": "",
    "maxTokens": 64000,
    "defaultPrompt": "Please analyze the image content."
  },
  "cache": {
    "dir": "~/.image-vision-cache",
    "ttlHours": 24,
    "maxMb": 500,
    "lockTimeoutMs": 5000
  },
  "image": {
    "fetchTimeoutMs": 30000,
    "maxBytes": 20971520
  },
  "log": {
    "level": "info",
    "call": {
      "enabled": true,
      "dir": "~/.image-vision-mcp/call-logs",
      "includeText": true
    }
  },
  "diagnostics": {
    "enabled": true,
    "model": "",
    "maxTokens": 1000,
    "timeoutMs": 8000
  }
}
```

Important distinction:

- `IMAGE_VISION_MODEL` / `api.model` is used for image analysis. Legacy `QWEN_MODEL` is also supported.
- `IMAGE_VISION_DIAGNOSTIC_MODEL` / `diagnostics.model` is used only for optional error diagnosis. Legacy `ANTHROPIC_MODEL` is also supported.

## Key Code Paths

- `src/utils/config.ts`: reads config file, applies defaults, and overlays environment variables.
- `src/utils/callLogger.ts`: writes local JSONL call logs and masks known sensitive values.
- `src/utils/visionApi.ts`: reads API token, base URL, image model, max tokens, and default prompt. `src/utils/qwenApi.ts` remains as a legacy re-export shim.
- `src/utils/cache.ts`: reads cache directory, TTL, max size, and lock timeout.
- `src/utils/imageReader.ts`: reads image fetch timeout and max image size.
- `src/utils/errorDiagnostics.ts`: builds local and optional model-assisted error diagnostics through the configured SDK endpoint.
- `src/index.ts`: catches MCP tool errors and returns the diagnostic response.

## Release Packaging

Before every release, update the root `package.json` `version` first. The release zip filename and the generated release `package.json` both use this version, so skipping the version bump produces a misleading or duplicate release artifact.

The release build command is:

```bash
bun run package
```

It runs:

```bash
bun run build:bundle
```

`build:bundle` produces the default minified release bundle. For bundle or runtime debugging, use:

```bash
bun run package:debug
```

It runs `bun run build:bundle:debug` first, which writes a non-minified `dist/index.js`, then reuses `scripts/package-release.ts` to create the zip.

Then `scripts/package-release.ts` creates:

```text
release/image-vision-mcp-vX.Y.Z.zip
```

The zip contains:

```text
README.md
README.zh-CN.md
SKILL.md
SKILL.zh-CN.md
config.example.json
dist/index.js
package.json
```

The release-specific `package.json` is generated during packaging and contains only:

```json
{
  "name": "image-vision-mcp",
  "version": "X.Y.Z",
  "type": "module",
  "main": "dist/index.js"
}
```

It intentionally has no dependencies. Users should not need package installation for the release zip.

## Install Flow For Users

Users extract the zip and register the MCP server with Claude Code:

```bash
claude mcp add -s user image-vision -- node /absolute/path/to/image-vision-mcp/dist/index.js
```

If Claude Code can see `IMAGE_VISION_AUTH_TOKEN`, `IMAGE_VISION_BASE_URL`, `IMAGE_VISION_MODEL`, or `IMAGE_VISION_DIAGNOSTIC_MODEL`, the server uses those values automatically. Legacy aliases `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`, `QWEN_MODEL`, and `ANTHROPIC_MODEL` remain supported. If not, users can copy `config.example.json` to `~/.image-vision-mcp/config.json` and fill in non-empty values. Empty strings are treated as unset.

They can verify with:

```bash
claude mcp get image-vision
```

Detailed steps live in `SKILL.md`.

## Development Flow

The source repo still uses Bun for development:

```bash
bun install
bun run test
bun run typecheck
bun run build
bun run build:bundle
bun run build:bundle:debug
bun run package
bun run package:debug
```

This development workflow is separate from release usage. Release users only need Node.js, Claude Code, the release zip, and a config file.
