// Local development on macOS/Linux: load the git-ignored .env.local (settings only),
// inject secrets from BWS into the coordinator process only, then run it.
// Values are never written to disk or echoed. Windows uses dev-coordinator.ps1.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { homedir } from "node:os";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = join(root, ".env.local");
if (!existsSync(envFile)) {
  console.error(`Missing ${envFile}; see .env.example for the variable names.`);
  process.exit(1);
}

const env = { ...process.env };
for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Z0-9_]+)=(.*)$/);
  if (match) env[match[1]] = match[2];
}
env.RUST_LOG ??= "mvvm_coordinator=info";
// Some launchers force colour; bws then wraps its JSON in ANSI codes and agent-secrets cannot parse it.
delete env.FORCE_COLOR;
delete env.CLICOLOR_FORCE;
env.NO_COLOR = "1";
// Launchers started outside a login shell may lack ~/.local/bin (bws) and rustup.
env.PATH = [join(homedir(), ".local/bin"), "/opt/homebrew/opt/rustup/bin", "/opt/homebrew/bin", env.PATH].join(":");

const secrets = [
  "MVVM_S3_ACCESS_KEY",
  "MVVM_S3_SECRET_KEY",
  "MVVM_CONVEX_SELF_HOSTED_ADMIN_KEY",
  "ESSENTIA_API_KEY",
  "DEEPGRAM_API_KEY",
];
const agentSecrets = process.env.AGENT_SECRETS ?? join(homedir(), ".local/bin/agent-secrets");
const args = [
  "run",
  ...secrets.map((name) => `--secret=${name}`),
  "--",
  "cargo",
  "run",
  "-p",
  "mvvm-coordinator",
  "--locked",
  ...process.argv.slice(2),
];

const child = spawn(agentSecrets, args, { cwd: root, env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
