# Local checks, run by the git hooks and before every merge. There is no hosted CI.

set shell := ["sh", "-eu", "-c"]

default: check

# Once per clone: the pinned toolchain and the git hooks
setup:
    mise install
    mise x -- lefthook install

# Pre-commit checks on the staged files
fast:
    lefthook run --no-auto-install pre-commit

# JSON syntax of the rules and workflows, and the schemas
validate:
    uv run --quiet --no-project --with jsonschema==4.26.0 bash scripts/validate-rules.sh

# YAML, shell, Markdown and spelling, on every tracked file
lint:
    git ls-files -z -- '*.yml' '*.yaml' ':!.mise' | xargs -0 uvx --quiet yamllint@1.38.0 -d relaxed
    git ls-files -z -- '*.sh' | xargs -0 shellcheck
    git ls-files -z -- '*.md' | xargs -0 markdownlint-cli2 --no-globs
    typos

# Tests of the checks themselves and of the code of the workflow nodes
test:
    sh scripts/test-local-ci.sh
    node --test --test-reporter=spec 'tests/*.test.js'

# Secrets in the whole git history
secrets:
    gitleaks git --redact --no-banner .

# Pre-push: every local check
check: validate lint test secrets

# Before a merge, on the pushed head: check, SonarQube, then the signed attestation of that commit
gate:
    #!/bin/sh
    set -eu
    [ -z "$(git status --porcelain)" ] || { echo "gate: the working tree has uncommitted changes" >&2; exit 1; }
    head=$(git rev-parse HEAD)
    just check
    command -v sonar-scanner > /dev/null || { echo "gate: sonar-scanner is not on PATH" >&2; exit 1; }
    # Always name the server: without one, the scanner sends SONAR_TOKEN to sonarcloud.io
    sonar-scanner -Dsonar.host.url=http://localhost:9000 -Dsonar.qualitygate.wait=true
    sh scripts/attest.sh write gate "$head"

# Merge a pull request only when its exact head commit carries the gate attestation
merge pr:
    sh scripts/merge-pr.sh {{quote(pr)}}
