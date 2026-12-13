#!/usr/bin/env bash
# Windows helper: mirror the repo into the WSL filesystem (fast builds), run a command there,
# then copy the lockfile and IDLs back. Linux and macOS users can run anchor directly.
set -euo pipefail
export PATH="$HOME/.cargo/bin:$HOME/.avm/bin:$HOME/.local/share/solana/install/active_release/bin:$HOME/.local/bin:$PATH"
SRC="$(cd "$(dirname "$0")/.." && pwd)"
DST="$HOME/drawbridge"
mkdir -p "$DST/target/deploy"
rsync -a --delete --exclude /target --exclude node_modules --exclude /.git --exclude /.agents \
  --exclude /.claude --exclude .next --exclude /secrets "$SRC/" "$DST/"
if [ -d "$SRC/secrets/program-keys" ]; then cp "$SRC"/secrets/program-keys/*.json "$DST/target/deploy/"; fi
cd "$DST"
status=0
"$@" || status=$?
[ -f Cargo.lock ] && cp Cargo.lock "$SRC/Cargo.lock"
if [ -d target/idl ]; then mkdir -p "$SRC/idl" && cp target/idl/*.json "$SRC/idl/"; fi
exit $status
