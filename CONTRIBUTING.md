# Contributing

## Setup

The checks need [mise](https://mise.jdx.dev). Install the tools and the git hooks once per clone: see [Checks](README.md#checks). `make validate` and `make check` use the same tools.

Pull requests from a fork: the maintainer first reads the whole diff, above all `justfile`, `lefthook.yml`, `mise.toml` and `scripts/`, before checking it out or running anything: the checks run that code next to the maintainer's credentials. Then they push the head commit to a branch of this repository, because `just gate` only attests a commit found there.

## Branch Naming

```
feat/<issue>-<slug>    # New feature
fix/<issue>-<slug>     # Bug fix
chore/<issue>-<slug>   # Maintenance, config
docs/<issue>-<slug>    # Documentation only
```

Always branch from `main`. Never commit directly to `main`. The slug has five words at most; the pre-push hook checks the name.

## Commit Convention

[Conventional Commits](https://www.conventionalcommits.org/) format:

```
<type>(<scope>): <short description>
```

**Types:** `feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `ci`, `build`, `perf`

**Scopes:** `n8n`, `rules`, `docker`, `ci`, `docs`

**Examples:**

```
feat(n8n): add Telegram notification node
fix(rules): correct track matching logic
chore(docker): update n8n image version
docs(readme): add Gmail OAuth2 setup instructions
ci(validate): add a JSON schema check
```

## Pull Request Template

```markdown
## Summary

- What was done and why

## Checklist

- [ ] JSON files are valid (`make validate`)
- [ ] n8n workflow imports successfully
- [ ] Docker compose starts without errors (`make up`)
- [ ] No secrets or credentials committed

Closes #xx
```

## PR Workflow

```bash
# 1. Create PR
gh pr create --title "feat(scope): short description" --body "$(cat <<'EOF'
## Summary

- ...

## Checklist

- [ ] JSON files are valid (`make validate`)
- [ ] n8n workflow imports successfully
- [ ] Docker compose starts without errors (`make up`)
- [ ] No secrets or credentials committed

Closes #xx
EOF
)"

# 2. Assignee + labels
gh api repos/benoit-bremaud/n8n-kaggle-watcher/issues/PR_NUMBER/assignees \
  -X POST --input - <<'EOF'
{"assignees": ["benoit-bremaud"]}
EOF

gh api repos/benoit-bremaud/n8n-kaggle-watcher/issues/PR_NUMBER/labels \
  -X POST --input - <<'EOF'
{"labels": ["type:feature", "area:n8n"]}
EOF
```

## Labels

| Label | Description |
|-------|-------------|
| `type:feature` | New feature or enhancement |
| `type:fix` | Bug fix |
| `type:chore` | Maintenance, config, tooling |
| `type:docs` | Documentation only |
| `area:n8n` | n8n workflow changes |
| `area:rules` | Rules engine (actions.json) |
| `area:docker` | Docker / deployment |
| `area:ci` | Local checks and gate |

## Security — Public Release Checklist

Before making the repository public, **all** of the following must be verified:

- [ ] `gitleaks detect --source . --verbose` passes on full git history (zero findings)
- [ ] No secrets in any tracked file: tokens, API keys, chat IDs, credential IDs, passwords
- [ ] `docker/.env.example` has placeholder values only
- [ ] `rules/telegram-config.json.example` contains only non-sensitive dummy values
- [ ] All development secrets rotated (Telegram bot token, Gmail OAuth, n8n password)
- [ ] `make check` passes (JSON, lint, tests, secrets)

## Workflow Versioning Convention

n8n's **Publish workflow** modal asks for a version name and an optional change description. Both are stored per-workflow in the n8n version history.

**Version name format** — semver with a one-line description, separated by an em-dash:

```
vX.Y.Z — <imperative short description, sentence case, no trailing period>
```

Bump rules (per workflow, independent of the repo's git tag versioning):

- **MAJOR** — breaking change to the workflow contract (renamed input/output fields, removed credentials, changed trigger type)
- **MINOR** — new node, new branch in the flow, new external dependency
- **PATCH** — bug fix, parameter tweak, message wording change, no structural change

Examples:

- `v1.0.0 — Initial publish`
- `v1.1.0 — Disable n8n attribution`
- `v1.2.0 — Write heartbeat marker for external watchdog`
- `v1.2.1 — Fix marker file path typo`

**Change description format** — a tight paragraph (2–4 sentences) explaining:

1. What was added / changed (concrete: which node, which field)
2. Why (the user-facing motivation, link to issue if relevant)
3. Any operator-visible impact (e.g. "requires `make down && make up` to pick up new env var")

The published version names are visible in the **Version History** side panel inside n8n and double as a per-workflow changelog. Keep them stable enough that scrolling through them tells the story of the workflow's evolution without needing to open each diff.

## Workflow Export Convention

When exporting workflows from n8n to commit in git:

### Export

Preferred: export all workflows at once via the n8n CLI inside the container — this gives a clean, reproducible dump:

```bash
docker exec docker-n8n-1 sh -c 'mkdir -p /tmp/wf-export && \
  n8n export:workflow --all --published --pretty --separate --output=/tmp/wf-export/'
docker cp docker-n8n-1:/tmp/wf-export/. /tmp/wf-export/
```

Alternative: export a single workflow via the n8n UI (menu `⋮` → Download).

### Sanitize

Before committing, verify the exported JSON does **not** contain:

- Real chat IDs (numeric values, e.g. a 9-10 digit integer like `123456789`)
- Real credential IDs (alphanumeric strings in `credentials.*.id`)
- Real webhook IDs (`webhookId` field on trigger / Telegram nodes)
- Real workflow IDs (`settings.errorWorkflow` references)
- Tag metadata (`tags[].id`, `tags[].createdAt`, `tags[].updatedAt`)
- Instance IDs (`meta.instanceId`), version IDs, export timestamps

Replace with placeholders: `YOUR_CHAT_ID`, `YOUR_CREDENTIAL_ID`, `YOUR_WEBHOOK_ID`, `YOUR_ERROR_WORKFLOW_ID`.

A reference `jq` filter that produces the canonical committed shape:

```jq
{
  name,
  nodes: (.nodes | map(
    if .credentials then
      .credentials |= with_entries(.value.id = "YOUR_CREDENTIAL_ID")
    else . end
    | if has("webhookId") then .webhookId = "YOUR_WEBHOOK_ID" else . end
  )),
  pinData: (.pinData // {}),
  connections,
  active,
  settings: (.settings | if has("errorWorkflow") then .errorWorkflow = "YOUR_ERROR_WORKFLOW_ID" else . end),
  meta: {},
  tags: ((.tags // []) | map({name}))
}
```

### Validate

Run `make check`. It also runs gitleaks on the whole history, to catch a secret that slipped through.
