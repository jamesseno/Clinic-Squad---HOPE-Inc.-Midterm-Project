#!/usr/bin/env bash
set -euo pipefail
unset SUPABASE_YES

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
wrapper="$repo_root/scripts/db-push.sh"
temp_dir=$(mktemp -d)
trap 'rm -rf "$temp_dir"' EXIT

mkdir "$temp_dir/bin"
cat > "$temp_dir/bin/npx" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$@" > "$DB_PUSH_MOCK_LOG"
MOCK
chmod +x "$temp_dir/bin/npx"

export DB_PUSH_MOCK_LOG="$temp_dir/cli-args"
export PATH="$temp_dir/bin:$PATH"
project_ref=abcdefghijklmnopqrst

fail() {
  printf 'FAIL: %s\n' "$1" >&2
  exit 1
}

assert_rejected_without_cli() {
  local label=$1
  shift
  if bash "$wrapper" "$@" >"$temp_dir/stdout" 2>"$temp_dir/stderr"; then
    fail "$label was accepted"
  fi
  [[ ! -e $DB_PUSH_MOCK_LOG ]] || fail "$label invoked the CLI"
}

assert_rejected_without_cli 'missing project ref'
assert_rejected_without_cli 'invalid project ref' 'invalid-ref'
if grep -Fq 'invalid-ref' "$temp_dir/stderr"; then
  fail 'invalid project ref was echoed'
fi
assert_rejected_without_cli 'bare --remote override' "$project_ref" '--remote'
assert_rejected_without_cli 'valued --remote override' "$project_ref" '--remote=zyxwvutsrqponmlkjihg'
assert_rejected_without_cli 'bare --project-ref override' "$project_ref" '--project-ref'
assert_rejected_without_cli 'valued --project-ref override' "$project_ref" '--project-ref=zyxwvutsrqponmlkjihg'
assert_rejected_without_cli 'bare --db-url override' "$project_ref" '--db-url'
assert_rejected_without_cli 'valued --db-url override' "$project_ref" '--db-url=postgresql://example.invalid/database'
assert_rejected_without_cli 'bare --linked override' "$project_ref" '--linked'
assert_rejected_without_cli 'bare --local override' "$project_ref" '--local'
assert_rejected_without_cli 'Supabase confirmation override' "$project_ref" '--yes'
assert_rejected_without_cli 'Supabase confirmation override with value' "$project_ref" '--yes=true'
assert_rejected_without_cli 'password flag' "$project_ref" '--password'
assert_rejected_without_cli 'password flag with value' "$project_ref" '--password=do-not-echo'
assert_rejected_without_cli 'short password flag' "$project_ref" '-p'
assert_rejected_without_cli 'attached short password flag' "$project_ref" '-pdo-not-echo'
if grep -Fq 'do-not-echo' "$temp_dir/stderr"; then
  fail 'password value was echoed'
fi
if SUPABASE_YES=1 bash "$wrapper" "$project_ref" >"$temp_dir/stdout" 2>"$temp_dir/stderr"; then
  fail 'SUPABASE_YES was accepted'
fi
[[ ! -e $DB_PUSH_MOCK_LOG ]] || fail 'SUPABASE_YES invoked the CLI'

bash "$wrapper" "$project_ref" --dry-run
expected=$(printf '%s\n' --yes supabase@latest db push "--remote=$project_ref" --dry-run)
actual=$(<"$DB_PUSH_MOCK_LOG")
[[ $actual == "$expected" ]] || fail "valid project ref selected unexpected CLI arguments: $actual"

printf 'PASS: db push target validation and CLI selection\n'
