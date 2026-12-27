# n8n-kaggle-watcher

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![n8n](https://img.shields.io/badge/n8n-self--hosted-orange?logo=n8n)](https://n8n.io)
[![Docker](https://img.shields.io/badge/Docker-compose-blue?logo=docker)](docker/docker-compose.yml)

Automated Kaggle competition and hackathon email watcher. Detects "Competition Launch" and "Hackathon Launch" emails from Kaggle, parses event details, and routes notifications via configurable rules.

> **Status (2026-12-24)**: stopped since 2026-05-25, relaunch in preparation. See the [state of play](docs/audits/2026-12-24-relaunch-state-of-play.md).

## Architecture

```mermaid
flowchart LR
    subgraph Kaggle Email Watcher
        A[Gmail] -->|Competition/Hackathon Launch| B[n8n Trigger]
        B --> C[Filter: kaggle.com]
        C --> D[Parse Email]
        D --> E[Read Rules]
        E --> F[Match Rule]
        F --> G[Read Config]
        G --> H[Inject Chat ID]
        H --> I[Route by Action Type]
        I -->|telegram| J[Telegram Bot]
        I -->|discord| K[Discord Webhook]
        I -->|notion| L[Notion API]
        I -->|google_sheet| M[Google Sheets]
    end

    subgraph Heartbeat
        N[Schedule: 07:55] --> O[Read Config]
        O --> P[Inject Chat ID]
        P --> Q[Telegram: n8n is alive]
    end

    subgraph Error Handler
        R[Error Trigger] --> S[Read Config]
        S --> T[Format Error Message]
        T --> U[Telegram: ⚠️ Workflow error]
    end
```

Any failed production execution of **Kaggle Email Watcher** or **Heartbeat** triggers the **Error Handler** workflow, which sends a Telegram alert with the workflow name, failing node, error message, and timestamp.

The Compose stack also runs an `autoheal` sidecar that restarts the n8n container if its Docker healthcheck fails, plus an `ngrok` tunnel that exposes `localhost:5678` publicly so Telegram inline-button callbacks can reach n8n (see [docs/setup-ngrok.md](docs/setup-ngrok.md)). A host-side `systemd` watchdog probes the stack from outside Docker and posts Telegram alerts directly when the container is missing, unhealthy, or has stopped firing the daily heartbeat (see [docs/setup-n8n.md → External Watchdog](docs/setup-n8n.md#external-watchdog)).

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and Docker Compose
- Gmail account with API access ([setup guide](docs/setup-gmail-oauth.md))
- Telegram Bot token ([setup guide](docs/setup-n8n.md#2-create-telegram-bot-and-get-chat-id))
- Free [ngrok](https://dashboard.ngrok.com/signup) account for the public webhook tunnel ([setup guide](docs/setup-ngrok.md))

## Quick Start

```bash
# 1. Clone
git clone https://github.com/benoit-bremaud/n8n-kaggle-watcher.git
cd n8n-kaggle-watcher

# 2. Configure environment
cp docker/.env.example docker/.env
cp rules/telegram-config.json.example rules/telegram-config.json
# Edit both files with your credentials and chat ID

# 3. Start n8n
make up

# 4. Open n8n UI and import workflows
# See docs/setup-n8n.md for step-by-step instructions
```

For the complete setup guide including Gmail OAuth, Telegram bot creation, workflow import, and credential configuration, see [docs/setup-n8n.md](docs/setup-n8n.md).

## Rules Configuration

Edit `rules/actions.json` to define how competitions are routed:

```json
{
  "rules": [
    {
      "id": "rule-ml-ia",
      "name": "AI/ML Competitions",
      "match": {
        "track": ["AI/ML", "Machine Learning", "Deep Learning"]
      },
      "actions": [
        {
          "type": "telegram",
          "config": {
            "chat_id": "YOUR_CHAT_ID",
            "message_template": "New {track} competition: {competition_name}"
          }
        }
      ]
    }
  ]
}
```

Rules are evaluated top-to-bottom. First match wins. Use `"track": ["*"]` as a catch-all.

### Supported Action Types

| Type           | Description                  | Status      |
| -------------- | ---------------------------- | ----------- |
| `telegram`     | Send Telegram message        | Implemented |
| `discord`      | Post to Discord webhook      | Planned     |
| `notion`       | Create Notion database entry | Planned     |
| `google_sheet` | Append row to Google Sheet   | Planned     |
| `webhook`      | Generic HTTP webhook         | Planned     |
| `log_only`     | Log to n8n console           | Planned     |

### Template Variables

Available in `message_template`:

| Variable             | Description                  |
| -------------------- | ---------------------------- |
| `{competition_name}` | Competition/hackathon name   |
| `{event_type}`       | `competition` or `hackathon` |
| `{deadline}`         | Entry deadline date          |
| `{prize}`            | Total prize amount           |
| `{track}`            | Track/category               |
| `{url}`              | Kaggle competition URL       |

## Development

```bash
make help       # Show available commands
make validate   # Validate JSON files
make lint       # Run linters (YAML, shell, markdown, spelling)
make test       # Test the checks and the code of the workflow nodes
make check      # Run every local check
make up         # Start n8n
make down       # Stop n8n
make logs       # Follow n8n logs
```

## Checks

There is no hosted CI: git hooks run the checks locally, with tools pinned in `mise.toml`.

Set up once per clone, with [mise](https://mise.jdx.dev) installed:

```bash
mise trust && mise install && mise x -- just setup
```

| Command | When | What |
|---|---|---|
| `just fast` | each commit | staged files: secrets, JSON, YAML, shell, Markdown, spelling |
| `just check` | each push | the same on every file, secrets in the whole history, tests of the checks and of the workflow nodes |
| `just gate` | before a merge (maintainer) | `just check`, local SonarQube, then a signed attestation of the commit |
| `just merge <pr>` | merge (maintainer) | refuses a commit without its attestation |

Prefix them with `mise x --` when mise is not active in your shell.

- `just check` reads the files of the checked-out branch, uncommitted edits included. Only `just gate` proves that the commit itself passes.
- `just gate` also needs `sonar-scanner` on the `PATH`, `SONAR_TOKEN` in the environment, SonarQube on `localhost:9000`, and git set to sign with an SSH key listed in `.github/allowed_signers`.
- The hooks serve every worktree of the clone, but do nothing on a branch without `lefthook.yml`: rebase older branches on `main`.

## License

MIT
