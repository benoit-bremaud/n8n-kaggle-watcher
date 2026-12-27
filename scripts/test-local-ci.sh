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

# try <pass|refuse> <file> <what> [<text of the refusal>]: run the pre-commit checks with <file>
# staged, then undo. The text proves that the check refused, not a broken tool.
try() {
  git add "$2"
  rc=0; just fast > "$work/out" 2>&1 || rc=$?
  git reset -q --hard
  case "$1:$rc" in pass:0) ;; pass:*) fail "pre-commit refuses $3" ;; refuse:0) fail "pre-commit accepts $3" ;; esac
  [ "$1" = pass ] || grep -q "$4" "$work/out" || fail "pre-commit refuses $3 for another reason"
}

printf '\nOne more line.\n' >> README.md; try pass README.md "a clean change"
echo '# comment' >> docker/docker-compose.yml; try pass docker/docker-compose.yml "a clean YAML change"
echo >> rules/actions.json; try pass rules/actions.json "a clean JSON change"
echo '# comment' >> scripts/merge-pr.sh; try pass scripts/merge-pr.sh "a clean shell change"
# split, so that this file holds no secret itself
printf 'token = "ghp_%s"\n' "aB3dE5gH7jK9mN1pQ3rS5tU7vW9xY1zA3bC5" > leak.txt; try refuse leak.txt "a secret" "leaks found:"
echo '{' > workflows/heartbeat.json; try refuse workflows/heartbeat.json "a broken workflow" "heartbeat.json has invalid"
echo '{}' > rules/actions.json; try refuse rules/actions.json "rules that break their schema" "is a required property"
printf 'a: 1\na: 2\n' > docker/docker-compose.yml; try refuse docker/docker-compose.yml "a YAML duplicate key" "key-duplicates"
# shellcheck disable=SC2016 # literal text of a bad script
printf '#!/bin/sh\nrm $1/x\n' > scripts/bad.sh; try refuse scripts/bad.sh "a shell error" "SC2086"
printf '# A\n\n\n\nB\n' > docs/bad.md; try refuse docs/bad.md "a Markdown error" "MD012"
printf 'Rec%s this.\n' ieve > docs/typo.txt; try refuse docs/typo.txt "a typo" "should be"

echo "bad subject" > "$work/msg"
! lefthook run --no-auto-install commit-msg "$work/msg" > "$work/out" 2>&1 || fail "commit-msg accepts a bad subject"
echo "fix(n8n): send every email" > "$work/msg"
lefthook run --no-auto-install commit-msg "$work/msg" > "$work/out" 2>&1 || fail "commit-msg refuses a good subject"

# The pre-push hook with the real `just check`, on a branch that holds nothing its remote lacks:
# lefthook skips such a push by default. The tests are emptied, or they would call themselves.
printf '#!/bin/sh\nexit 0\n' > scripts/test-local-ci.sh
git commit -q -m "test: empty the tests" scripts/test-local-ci.sh
git init -q --bare "$work/remote.git"
git remote add origin "$work/remote.git"
sync() { git push -q --no-verify -u origin main 2> "$work/out" || fail "cannot push to the test remote"; }
push() { # push <branch>: what git runs before it pushes HEAD to a new <branch>
  echo "refs/heads/main $(git rev-parse HEAD) refs/heads/$1 $(printf '%040d' 0)" |
    lefthook run --no-auto-install pre-push origin "$work/remote.git" > "$work/out" 2>&1
}
sync
push fix/1-good-name || fail "pre-push refuses a clean branch"
for part in 'yamllint' 'shellcheck' 'markdownlint' 'typos' 'gitleaks' 'test-local-ci' 'validate-rules'; do
  just --dry-run check 2>&1 | grep -q "$part" || fail "just check no longer runs $part"
done
! push badname || fail "pre-push accepts a bad branch name"
grep -q "branch 'badname' is not" "$work/out" || fail "pre-push refuses a bad branch name for another reason"
printf 'token = "ghp_%s"\n' "aB3dE5gH7jK9mN1pQ3rS5tU7vW9xY1zA3bC5" > leak.txt
git add leak.txt; git commit -q -m "test: add a secret"
git rm -q leak.txt; git commit -q -m "test: remove it"
sync
! push fix/1-good-name || fail "pre-push accepts a secret left in the history"
grep -q "leaks found:" "$work/out" || fail "pre-push refuses a secret in the history for another reason"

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
