#!/bin/sh
# Tests of the local checks: each one passes on a clean change and refuses a bad one, in a
# throwaway clone; the gate attests the commit it checked. Run: mise x -- just test
set -eu
# A git hook exports these; they would aim git at the outer repository.
# shellcheck disable=SC2046 # one variable name per word
unset $(git rev-parse --local-env-vars)
GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 # ignore the user's signing and hooks
export GIT_CONFIG_GLOBAL GIT_CONFIG_NOSYSTEM

root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
fail() { echo "FAIL $1" >&2; [ ! -f "$work/out" ] || cat "$work/out" >&2; exit 1; }

repo="$work/repo"
mkdir "$repo"
(cd "$root" && git ls-files -z --cached --others --exclude-standard | xargs -0 sh -c 'for f; do [ ! -e "$f" ] || printf "%s\0" "$f"; done' _ | tar --null -T - -cf -) | tar -xf - -C "$repo"
cd "$repo"
git init -q -b main .
git config user.email test@example.com
git config user.name test
git add .
git commit -q -m "chore: init"
mise trust --quiet "$repo/mise.toml"
trap 'mise trust --quiet --untrust "$repo/mise.toml" || true; rm -rf "$work"' EXIT

lefthook validate > "$work/out" 2>&1 || fail "lefthook.yml is not valid"

try() { # try <pass|refuse> <file> <what>: run the pre-commit checks with <file> staged, then undo
  git add "$2"
  rc=0; just fast > "$work/out" 2>&1 || rc=$?
  git reset -q --hard
  case "$1:$rc" in pass:0) ;; pass:*) fail "pre-commit refuses $3" ;; refuse:0) fail "pre-commit accepts $3" ;; esac
}

printf '\nOne more line.\n' >> README.md; try pass README.md "a clean change"
# split, so that this file holds no secret itself
printf 'token = "ghp_%s"\n' "aB3dE5gH7jK9mN1pQ3rS5tU7vW9xY1zA3bC5" > leak.txt; try refuse leak.txt "a secret"
echo '{' > workflows/heartbeat.json; try refuse workflows/heartbeat.json "a broken workflow"
echo '{}' > rules/actions.json; try refuse rules/actions.json "rules that break their schema"
printf 'a: 1\na: 2\n' > docker/docker-compose.yml; try refuse docker/docker-compose.yml "a YAML duplicate key"
# shellcheck disable=SC2016 # literal text of a bad script
printf '#!/bin/sh\nrm $1/x\n' > scripts/bad.sh; try refuse scripts/bad.sh "a shell error"
printf '# A\n\n\n\nB\n' > docs/bad.md; try refuse docs/bad.md "a Markdown error"
printf 'Rec%s this.\n' ieve > docs/typo.txt; try refuse docs/typo.txt "a typo"

echo "bad subject" > "$work/msg"
! lefthook run commit-msg "$work/msg" > "$work/out" 2>&1 || fail "commit-msg accepts a bad subject"
echo "fix(n8n): send every email" > "$work/msg"
lefthook run commit-msg "$work/msg" > "$work/out" 2>&1 || fail "commit-msg refuses a good subject"

# The gate with stub tools: it attests the checked commit, and nothing when a step fails.
stubs="$work/stubs"; mkdir "$stubs"
real_just=$(command -v just)
# shellcheck disable=SC2016 # expanded by the stub
printf '#!/bin/sh\n[ "${STUB_FAIL:-}" != check ]\n' > "$stubs/just"
# shellcheck disable=SC2016 # expanded by the stub
printf '#!/bin/sh\necho "$*" > "%s/scan"\n[ "${STUB_FAIL:-}" != sonar ]\n' "$work" > "$stubs/sonar-scanner"
# shellcheck disable=SC2016 # expanded by the stub
printf '#!/bin/sh\necho "$*" > "%s/attested"\n' "$work" > scripts/attest.sh
chmod +x "$stubs"/*
git commit -q -m "test: stub the attestation" scripts/attest.sh
gate() { rm -f "$work/attested"; STUB_FAIL="$1" PATH="$stubs:$PATH" "$real_just" gate > "$work/out" 2>&1; }
gate "" || fail "gate refuses a clean commit"
[ "$(cat "$work/attested")" = "write gate $(git rev-parse HEAD)" ] || fail "gate does not attest the checked commit"
grep -q 'sonar.host.url=http://localhost:9000' "$work/scan" || fail "the scan does not name the local server"
for step in check sonar; do
  ! gate "$step" || fail "gate passes when $step fails"
  [ ! -e "$work/attested" ] || fail "gate attests a commit whose $step failed"
done
echo x > dirty.txt
! gate "" || fail "gate accepts uncommitted changes"
[ ! -e "$work/attested" ] || fail "gate attests uncommitted changes"

echo "local checks: all tests passed"
