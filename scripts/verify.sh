#!/usr/bin/env bash
# Run the same checks as CI's rust, contract and web jobs (.github/workflows/verify.yml),
# so a push is green before it leaves this machine. The pre-push hook in .githooks runs it.
# Skips the Docker container build and the Python probe tests; CI still runs those.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d /opt/homebrew/opt/rustup/bin ] && export PATH="/opt/homebrew/opt/rustup/bin:$PATH"

step() { printf '\n== %s\n' "$*"; }

step "rust: fmt"
cargo fmt --all -- --check
step "rust: clippy"
cargo clippy --workspace --all-targets --locked -- -D warnings
step "rust: tests"
cargo test --workspace --locked --quiet

step "convex: types"
bun run check:convex
step "contract: generated API types match Rust"
bun scripts/generate-contract.mjs --check

step "web: check, test, build"
(cd apps/web && bun run check && bun run test && bun run build)

printf '\nverify: all checks passed\n'
