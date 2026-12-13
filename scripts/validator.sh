#!/usr/bin/env bash
# Local validator with the five compiled programs loaded at their declared addresses
# (read from Anchor.toml, so no program keypairs are needed).
# Linux/WSL. Run `anchor build --ignore-keys` first. Ctrl-C to stop.
set -euo pipefail
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"
cd "${1:-$(dirname "$0")/..}"
args=()
for so in target/deploy/*.so; do
  name=$(basename "$so" .so)
  id=$(grep -m1 -E "^$name = " Anchor.toml | cut -d'"' -f2)
  args+=(--bpf-program "$id" "$so")
done
exec solana-test-validator --reset --ledger /tmp/drawbridge-ledger "${args[@]}"
