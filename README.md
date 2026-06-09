# image-vision-mcp

[中文](./README.zh-CN.md)

An MCP server that adds image understanding tools to Claude Code workflows. It can analyze local files or remote image URLs, handle multiple images, and keep a cached `session_id` for follow-up questions.

## Features

- General image understanding, OCR, UI analysis, error screenshots, technical diagrams, chart analysis, and UI diff checks.
- Local file and HTTP image URL input.
- Multi-image analysis in one request.
- Follow-up questions through `session_id`.
- Image blobs stored separately from conversation history to avoid repeated base64 payloads.
- Structured logs on `stderr` and optional local JSONL call logs with sensitive values masked.

## Requirements

- Node.js for release zip usage.
- Claude Code CLI for `claude mcp add`.
- A multimodal API endpoint compatible with either Anthropic Messages or OpenAI chat completions.
- `IMAGE_VISION_AUTH_TOKEN`.
- [Bun](https://bun.sh/) only for source development and packaging.

## Install

Download `image-vision-mcp-vX.Y.Z.zip` from GitHub Releases and extract it to a permanent folder. The release zip is self-contained and does not require `npm install` or `bun install`.

Register the server with Claude Code:

```bash
claude mcp add -s user image-vision -- node /absolute/path/to/image-vision-mcp/dist/index.js
```

Verify:

```bash
claude mcp get image-vision
```

For detailed cross-platform install and update steps, see [SKILL.md](./SKILL.md).

## Configuration

The default user config file is:

```text
~/.image-vision-mcp/config.json
```

Minimal config:

```json
{
  "api": {
    "provider": "anthropic",
    "authToken": "your-token",
    "baseUrl": "https://your-compatible-endpoint",
    "model": "openai/qwen3.6-plus"
  }
}
```

OpenAI-compatible vision endpoints use the same config shape:

```json
{
  "api": {
    "provider": "openai",
    "authToken": "your-token",
    "baseUrl": "https://example.com/v1",
    "model": "your-vision-model"
  }
}
```

Configuration priority:

```text
non-empty config.json values > environment variables > built-in defaults
```

Set `IMAGE_VISION_CONFIG` to use a custom config path. Empty strings in `config.json` are treated as unset and do not override environment variables.

Key environment variables:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `IMAGE_VISION_AUTH_TOKEN` | Yes | none | API token. |
| `IMAGE_VISION_BASE_URL` | No | SDK default | Upstream API base URL. |
| `IMAGE_VISION_MODEL` | No | `openai/qwen3.6-plus` | Model identifier used for image analysis. |
| `IMAGE_VISION_CONFIG` | No | `~/.image-vision-mcp/config.json` | Custom config file path. |
| `VISION_API_PROVIDER` | No | `anthropic` | Upstream API format: `anthropic` or `openai`. |

Legacy aliases remain supported for existing installs:

| Recommended | Legacy alias |
| --- | --- |
| `IMAGE_VISION_AUTH_TOKEN` | `ANTHROPIC_AUTH_TOKEN` |
| `IMAGE_VISION_BASE_URL` | `ANTHROPIC_BASE_URL` |
| `IMAGE_VISION_MODEL` | `QWEN_MODEL` |
| `IMAGE_VISION_DIAGNOSTIC_MODEL` | `ANTHROPIC_MODEL` |

For the full configuration schema and all environment variables, see [config.example.json](./config.example.json) and [Configuration And Packaging Design](./docs/configuration-and-packaging.md).

## Tools

The server keeps `analyze_image` for compatibility and also exposes specialized tools:

| Tool | Use |
| --- | --- |
| `image_analysis` | General image understanding when no specialized tool fits. |
| `extract_text_from_screenshot` | OCR screenshots, code, terminals, documents, and UI text. |
| `diagnose_error_screenshot` | Explain error screenshots and suggest fixes. |
| `understand_technical_diagram` | Interpret architecture, flow, UML, ER, and system diagrams. |
| `analyze_data_visualization` | Read charts and dashboards for trends, values, outliers, and caveats. |
| `ui_to_artifact` | Convert UI screenshots into code, prompts, specs, or descriptions. |
| `ui_diff_check` | Compare exactly two UI screenshots for visual or implementation drift. |
| `analyze_image` | Original generic image analysis tool. |

Calling rules:

- Pass the original local file path or original image URL as `source`.
- Do not first read the image with a host `Read` tool.
- Do not pass temporary upload/proxy URLs such as paths containing `/data-uri/null/`.
- Use `structuredContent.session_id` for follow-up calls.

Detailed tool routing rules live in [SKILL.md](./SKILL.md).

## Examples

First image analysis:

```json
{
  "source": "C:\\Users\\you\\Pictures\\example.png",
  "prompt": "Describe this image in detail."
}
```

OCR:

```json
{
  "source": "C:\\Users\\you\\Pictures\\terminal-error.png",
  "prompt": "Return only the extracted text. Keep terminal line breaks intact."
}
```

Follow-up:

```json
{
  "session_id": "img_...",
  "prompt": "What text appears in the top-right corner?"
}
```

## Development

Install dependencies:

```bash
bun install
```

Common commands:

```bash
bun run test
bun run typecheck
bun run build
bun run build:bundle
```

Create a release zip:

```bash
bun run package
```

Before creating or uploading a release artifact, update the root `package.json` `version`. Release packaging details live in [Configuration And Packaging Design](./docs/configuration-and-packaging.md).

## Notes

- Release users should run `node dist/index.js`; Bun is only needed for source development.
- Detailed call logs are written to `~/.image-vision-mcp/call-logs` by default.
- Cache data is stored under `~/.image-vision-cache`.
- Sessions expire after 24 hours by default.
