#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if (($# == 0)); then
  printf 'Usage: %s <20-letter-project-ref> [db-push options]\n' "$0" >&2
  exit 2
fi

project_ref=$1
shift

if [[ ! $project_ref =~ ^[a-z]{20}$ ]]; then
  printf 'Invalid Supabase project ref (expected 20 lowercase letters)\n' >&2
  exit 2
fi

for arg in "$@"; do
  case "$arg" in
    --remote|--remote=*|--project-ref|--project-ref=*|--db-url|--db-url=*|--linked|--local|--yes|--yes=*|-p|-p*|--password|--password=*)
      printf 'Target or confirmation overrides are not allowed\n' >&2
      exit 2
      ;;
  esac
done

if [[ -n ${SUPABASE_YES:-} ]]; then
  printf 'SUPABASE_YES is not allowed for this wrapper\n' >&2
  exit 2
fi

exec npx --yes supabase@latest db push "--remote=$project_ref" "$@"
