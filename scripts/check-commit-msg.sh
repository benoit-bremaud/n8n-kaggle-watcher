#!/bin/sh
# Name checks (#192, #701) for agent-rules/core.md § Naming: commit subjects, PR and issue titles,
# branch names. Merge, revert and fixup/squash commit subjects pass.
# Usage: check-commit-msg.sh <commit-msg-file>     lefthook commit-msg passes {1}
#        check-commit-msg.sh --pr|--issue <title>
#        check-commit-msg.sh --branch <name>
#        check-commit-msg.sh --pre-push            reads git's pre-push lines on stdin
set -e

types='feat|fix|docs|chore|refactor|test|ci|build|perf'
usage() { sed -n '4,7s/^# \{0,1\}//p' "$0" >&2; exit 2; }

one_line() { [ "$(printf '%s\n' "$2" | wc -l)" -eq 1 ] || { echo "$1 holds a line break" >&2; return 1; }; }

title() { # title <label> <text> [<other accepted pattern> <its wording>]
  one_line "$1" "$2" || return 1
  if ! printf '%s\n' "$2" | grep -qE "^(($types)(\([a-z0-9._/-]+\))?!?: ${3:+|$3})[^ ](.*[^. ])?$"; then
    echo "$1 is not '<type>(<scope>): <subject>'${4:+ or $4} (types: $types, no final period or space):" >&2
    echo "  $2" >&2
    return 1
  fi
  len=$(printf '%s' "$2" | LC_ALL=C.UTF-8 wc -m) # characters: ${#2} counts bytes in dash
  [ "$len" -le 100 ] || { echo "$1 is $len characters, 100 at most" >&2; return 1; }
}

branch() { # branch <name>
  one_line "branch name" "$1" || return 1
  version='([a-z0-9-]+-)?v?[0-9]+\.[0-9]+\.[0-9]+(-(alpha|beta|rc)\.[0-9]+)?'
  printf '%s\n' "$1" | grep -qxE "main|master|release/$version|($types)/[0-9]+-[a-z0-9]+(-[a-z0-9]+){0,4}" && return 0
  echo "branch '$1' is not '<type>/<issue>-<slug>' (types: $types; slug: 5 words at most) or 'release/<version>'" >&2
  echo "  rename it before its first push: git branch -m <type>/<issue>-<slug>" >&2
  return 1
}

case "${1:-}" in
  --pr) [ $# -eq 2 ] || usage; title "PR title" "$2" ;;
  --issue) [ $# -eq 2 ] || usage
    title "issue title" "$2" 'Epic: |story\([a-z0-9-]+\): ' "'Epic: <title>' or 'story(<feature>): <goal>'" ;;
  --branch) [ $# -eq 2 ] || usage; branch "$2" ;;
  --pre-push) # only a branch the remote does not have yet: one already pushed keeps its name
    [ $# -eq 1 ] || usage
    rc=0
    while read -r _ local_oid remote_ref remote_oid || [ -n "$local_oid" ]; do
      case "$local_oid" in *[!0]*) ;; *) continue ;; esac  # a deletion
      case "$remote_oid" in *[!0]*) continue ;; esac       # an existing ref
      case "$remote_ref" in refs/heads/*) branch "${remote_ref#refs/heads/}" || rc=1 ;; esac
    done
    exit "$rc" ;;
  *) [ $# -eq 1 ] && [ -r "$1" ] || usage
    subject=$(grep -v '^#' "$1" | sed -n '/./{s/ *$//;p;q;}') # git strips trailing spaces after this hook
    case "$subject" in
      'Merge '*|'Revert "'*|'fixup! '*|'squash! '*|'amend! '*) exit 0 ;;
    esac
    title "commit-msg: subject" "$subject" ;;
esac
