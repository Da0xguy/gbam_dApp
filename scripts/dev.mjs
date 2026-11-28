import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
let port = process.env.PORT || "3000";
let hostname = "0.0.0.0";

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg.startsWith("--port=")) {
    port = arg.slice("--port=".length) || port;
  } else if ((arg === "-p" || arg === "--port") && args[i + 1]) {
    port = args[++i];
  } else if (arg.startsWith("--host=")) {
    hostname = arg.slice("--host=".length) || hostname;
  } else if (arg.startsWith("--hostname=")) {
    hostname = arg.slice("--hostname=".length) || hostname;
  } else if ((arg === "-H" || arg === "--host" || arg === "--hostname") && args[i + 1]) {
    hostname = args[++i];
  }
}

const lockPath = path.resolve(process.cwd(), ".next", "dev", "lock");
if (fs.existsSync(lockPath)) {
  try {
    fs.unlinkSync(lockPath);
  } catch {
    // Ignore if already removed
  }
}

const nextBin = path.resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, "dev", "-p", port, "-H", hostname], {
  stdio: "inherit",
  env: process.env,
});

const forwardSignal = (signal) => {
  if (!child.killed) {
    child.kill(signal);
  }
};

process.on("SIGINT", () => forwardSignal("SIGINT"));
process.on("SIGTERM", () => forwardSignal("SIGTERM"));

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
