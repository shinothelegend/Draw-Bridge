#!/usr/bin/env bash
# Local validator with the five compiled programs loaded at their declared addresses.
# Linux/WSL. Run `anchor build` first. Ctrl-C to stop.
set -euo pipefail
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"
cd "${1:-$(dirname "$0")/..}"
args=()
for so in target/deploy/*.so; do
  name=$(basename "$so" .so)
  id=$(solana address -k "target/deploy/$name-keypair.json")
  args+=(--bpf-program "$id" "$so")
done
exec solana-test-validator --reset --ledger /tmp/drawbridge-ledger "${args[@]}"
