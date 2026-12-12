# Music Video Vending Machine (mvvm)

Turn a song and a story into an editable narrative music video.

## Stack

- Rust (Axum) coordinator API
- Self-hosted Convex
- RustFS object storage
- Svelte web client
- Python operator probes and ComfyUI workflow definitions for local SwarmUI/ComfyUI (Qwen Image, MiniMax H3)

## Status

Under construction. Not production-ready.

The approved [PRD](docs/PRD.md), [implementation backlog](docs/implementation-plan.md), and [build status](docs/build-status.md) define acceptance. Existing research is preserved under docs/research. Implementation PRs merge only with required CI green and review findings addressed.

![Music Video Vending Machine song treatment and analysis](docs/images/music-video-workspace.png)

## Development

Requirements: Rust stable, Bun, FFmpeg/FFprobe, a private self-hosted Convex deployment, and RustFS. The coordinator binds to 127.0.0.1:5199; web development uses 127.0.0.1:5198 with strict port binding.

The `convex/` schema and internal functions live in this repository. Self-hosted Convex, RustFS, Essentia, and private deployment URLs are configured through environment variables (see `.env.example`; set values in `.env.local`, git-ignored). Infrastructure runbooks and credential-name inventories stay in the operator's private repos, not in git. Media and large analysis payloads use a scoped object-storage bucket. See [migration evidence and remaining gates](docs/convex-migration-status.md).

Install backend dependencies with `bun install --frozen-lockfile`. Copy `.env.example` to `.env.local` for local values, or inject the same variable names through your private secret manager, then run:

```powershell
$env:MVVM_DEV_LOCAL = '1'
cargo run -p mvvm-coordinator --locked
```

Convex URL/admin credentials and RustFS configuration are required in both modes. The coordinator never falls back to PostgreSQL or local asset files. It does not load `.env` automatically. Local mode permits only loopback binding; private deployment requires an operator bootstrap token and bounded operator sessions.

In another terminal:

```powershell
cd apps/web
bun install --frozen-lockfile
bun run dev
```

Without the backend, open the dev server with `?sample` to load a built-in sample song (dev only, saves nothing). Add `?perf` for a frame-time readout and `?renderer=2d` to compare the song map's Canvas 2D fallback with WebGPU.

## Verification

```powershell
cargo fmt --all -- --check
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
node scripts/generate-contract.mjs --check
# Docker-backed acceptance: fresh local Convex, fake providers, no homelab credentials.
bun install --frozen-lockfile
bun run check:convex
bunx vitest run scripts/convex-migration.test.ts scripts/convex-persistence.test.ts
node --test scripts/migration-payloads.test.mjs scripts/convex-backup.test.mjs
node scripts/test-convex-http.mjs
cd apps/web
bun run check
bun run test
bun run build
```

Health: /api/v1/health. OpenAPI: /api/v1/openapi.json, or `cargo run -p mvvm-coordinator -- --openapi` without service credentials.

No generation or final export is presented as available until its real integration gates pass. Current intake caps each request at 128 MiB; aligned audio stems and lyric wording references are supported; MIDI intake remains unavailable.

## Design and feasibility

Dark mode is the user-confirmed default. UI changes use the pinned [Impeccable workflow](docs/ui-design-workflow.md) alongside Svelte checks and real browser verification.

Local service/model feasibility probes live in `scripts/probe-*.py`; these are operator tools, not the production worker. Their receipts distinguish generated output from inspected acceptance and retain uncertain submissions without automatic retries. See [capability evidence](docs/evidence/2026-09-25-capabilities.md) for pinned workflows, measured results and remaining gates.

The [private storage and recovery evidence](docs/evidence/2026-09-25-private-recovery.md) covers scoped RustFS credentials, authenticated API restart checks and a cold fixture restored into a separate database and fresh object keys. That PostgreSQL evidence and `scripts/verify-local-recovery.py` are retained historical rollback material. Current Convex/RustFS backup and isolated restore evidence is in the migration record; scheduled/off-host retention remains pending.

Run deterministic probe guard tests without contacting providers:

```powershell
uv run --python 3.12 python -m unittest discover -s scripts -p 'test_probe*.py' -v
```
