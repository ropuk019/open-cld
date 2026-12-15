# CLD

CLD is a compact, zero-runtime-dependency coding agent that runs in your terminal. It reads and edits files, searches a project, runs commands and tests, plans before acting, delegates to sub-agents, uses skills, commands, plugins, and MCP servers, and keeps lightweight sessions, memory, todos, and checkpoints.

CLD v4 supports any OpenAI-compatible endpoint, Azure OpenAI resources, Anthropic, OpenRouter, and local servers. It also syncs providers and MCP servers from OpenCode, and can list every free model it knows about.

Built only on Node.js built-in APIs.

## Requirements

- Node.js 18.18 or newer
- `curl` or `wget` for the shell installer
- A model provider: an API key, a local server, or an existing OpenCode setup

## Install

### Shell installer

```bash
curl -fsSL https://raw.githubusercontent.com/ropuk019/open-cld/main/install/install.sh | bash
```

The installer writes the CLI to `~/.cld/cld.js`, keeps user data under `~/.cld/`, and links `cld` into `~/.local/bin/`.

### From this repository

```bash
git clone https://github.com/ropuk019/open-cld.git
cd open-cld/install
npm install -g .
```

## Configure and run

The first interactive start runs a provider wizard. It imports what it can from OpenCode, then lets you pick a built-in provider, Azure OpenAI, or any custom OpenAI-compatible endpoint.

```bash
cld
```

You can also configure from the shell:

```bash
# Any OpenAI-compatible endpoint
cld provider add local \
  --base-url http://127.0.0.1:8080/v1 \
  --api-key optional \
  --model qwen2.5-coder \
  --use

# Azure OpenAI resource and deployment
cld provider add azure \
  --type openai-resource \
  --resource my-resource \
  --deployment gpt-4o \
  --api-version 2024-10-21 \
  --api-key "$AZURE_OPENAI_KEY" \
  --use

# Anthropic
cld provider add anthropic --api-key "$ANTHROPIC_API_KEY" --model claude-sonnet-4-6 --use

# OpenCode Zen
cld provider add opencode --api-key "$OPENCODE_API_KEY" --use
```

Environment variables work without writing keys to disk:

```bash
export OPENROUTER_API_KEY="..."
export OPENCODE_API_KEY="..."
export OPENAI_API_KEY="..."
export ANTHROPIC_API_KEY="..."
export GEMINI_API_KEY="..."
```

Built-in presets: `openrouter`, `opencode`, `openai`, `anthropic`, `deepseek`, `groq`, `mistral`, `google`, `ollama`, `lmstudio`, `llamacpp`. Every provider accepts `--base-url`, `--api-key`, `--env`, `--model`, `--name`, and `--header "K: V"`.

Config is stored at `~/.cld/config.json` with mode `0600`. Keys supplied through the environment are never persisted.

## OpenCode sync

CLD reads your OpenCode config (`$OPENCODE_CONFIG`, `$OPENCODE_CONFIG_DIR/opencode.json`, or `~/.config/opencode/opencode.json`), its `auth.json`, and models.dev metadata. It imports:

- Provider entries and their base URLs, options, headers, and models
- OpenCode Zen when an OpenCode key or stored credential exists
- Preset providers whose API-key environment variables are set
- Local MCP servers (`mcp.servers`)

Sync runs automatically at interactive startup when the OpenCode files change, and on demand:

```bash
cld --sync
```

```text
/sync
/provider sync
```

Only providers that CLD imported from OpenCode are reconciled. Providers you added manually are never overwritten or deleted. If the active provider disappears from OpenCode, it is kept and marked stale so the session does not break. Remote MCP servers are recorded but disabled because CLD currently speaks the stdio transport.

## Free models

CLD reads [models.dev](https://models.dev) and filters to models whose input and output cost are both zero, excluding deprecated and non-tool models. It also merges the live OpenRouter free tier when a key is available.

```bash
cld --free
cld --free opencode
```

```text
/free
/free refresh
/free anthropic
```

Each row shows context size and whether the provider is ready (`configured with a key`), configured but missing a key, or not configured yet. The models.dev response is cached for 12 hours at `~/.cld/cache/models-dev.json`. Use `/free refresh` to force a refresh.

Switch to a listed model with:

```text
/switch <number>
/switch provider/model-id
```

## CLI

```text
cld                          interactive session
cld "task"                   one-shot task
cld -p "task"                one-shot task
cld --spawn "task"           isolated sub-agent
cld --cwd ./project          choose the workspace
cld --model provider/model   choose the model for this session
cld --plan                   read-only plan mode
cld --yolo                   skip tool approvals (dangerous)
cld --json -p "task"         machine-readable result
cld --continue               include the previous session
cld --free [filter]          list free models
cld --sync                   reimport OpenCode providers and MCP
cld --doctor                 run diagnostics
cld --version
cld --help
```

Press `Ctrl+C` to cancel active work without closing the session.

## Slash commands

Run `/help` for the executable list. Help is generated from the same registry used for dispatch.

```text
/help
/clear
/compact
/model
/models [all|free|<provider>]
/free [refresh|filter]
/switch <number|provider/model>
/provider [list|use|add|remove|test|sync]
/sync
/memory [add|del|clear]
/session [list|save|load|delete]
/permissions [set <tool|flag> <yes|no>]
/output-style [default|concise|explanatory]
/plan [on|off]
/todo [clear]
/undo [n]
/diff
/review [path]
/security [path]
/spawn <task>
/skills [create|delete]
/commands
/plugins [install|enable|disable|remove]
/mcp [list|add|remove|restart]
/status
/export [path]
/doctor
/reload
/exit
```

Shell escape: prefix a line with `!` to run a command. File mentions: `@path/to/file` attaches the file to your message.

## Tools

`read_file`, `write_file`, `edit_file`, `multi_edit`, `list_files`, `glob`, `search_content`, `execute_command`, `run_tests`, `git_diff`, `git_status`, `web_search`, `web_fetch`, `todo_write`, `todo_read`, `use_skill`, and `task`.

- `edit_file` performs exact, unique replacements and fails safely when a match is missing or ambiguous. `multi_edit` applies several exact edits atomically.
- `glob` and `search_content` are pure Node implementations with no shell dependency, and skip `node_modules`, `.git`, build output, and similar directories.
- `run_tests` detects pnpm, yarn, bun, npm, pytest, Cargo, Go, and Make. A custom test command always needs approval.
- `task` runs an isolated sub-agent for broad searches or parallel work.
- Plan mode exposes only read-only tools plus todos and delegation.

## Skills and commands

CLD loads:

- `~/.cld/skills/<name>/SKILL.md`
- `~/.config/opencode/skills/`
- `~/.claude/skills/`
- `.cld/skills/`, `.opencode/skills/`, `.claude/skills/` in the project
- Markdown commands from `~/.cld/commands/`, `~/.config/opencode/command/`, `~/.claude/commands/`, and the project equivalents

Frontmatter supports quoted strings, block scalars (`|` and `>`), lists, `allowed-tools`, `argument-hint`, and `disable-model-invocation`. Skills and commands are invoked as `/<name> [arguments]`; `$ARGUMENTS` and `$1`, `$2`, … expand positionally. Legacy v3 JSON skills still load.

Create a skill from the CLI:

```text
/skills create deploy
```

## Plugins

Plugins are executable tools that exchange one JSON object over stdin and print JSON or text on stdout.

```text
/plugins install formatter "node /absolute/path/formatter.js"
```

The model sees it as `plugin_formatter`. Plugin processes inherit the environment but not provider keys. Invalid plugin files appear in `/plugins` and `/doctor` instead of loading silently.

## MCP

CLD includes a stdio MCP client. Servers from OpenCode are synced automatically; you can also add one directly:

```text
/mcp add demo "node /absolute/path/server.js"
/mcp
/mcp restart
```

MCP tools appear as `mcp_<server>_<tool>`. Remote MCP servers are not supported yet.

## Safety

- Writes outside the starting workspace require approval.
- Existing files require `overwrite=true` for full replacement.
- Exact edits fail when their match is missing or ambiguous.
- Destructive and unrecognized shell commands require approval.
- Non-interactive runs deny approvals instead of hanging.
- Tool output and file reads are bounded.
- API keys are redacted from errors and removed from plugin and MCP environments.
- Corrupt JSON is preserved as a timestamped backup and reported.
- `/undo` restores files from the last agent checkpoint and removes files created during it.

CLD can execute commands and edit files. Review permission prompts before approving them in important repositories.

## Migration

CLD v4 migrates legacy v3 configuration automatically:

- The flat `apiKey`, `model`, `modelName`, `contextLength`, and permissions are preserved.
- Legacy `System`, `Skills`, and `Plugins` directories are backed up under `~/.cld/backup-v2-<timestamp>/` and copied to lowercase paths.
- Existing system prompts are preserved during reinstall.

## Development

```bash
cd install
npm test
npm run verify
```

The test suite uses Node's built-in test runner and mocked provider streams; no real API key is needed.

## License

MIT
