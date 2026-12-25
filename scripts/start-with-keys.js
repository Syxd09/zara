// Loads gitignored .env.local into the child process env and starts Jiwa.
// Never logs or commits any API keys.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const envFile = path.join(root, ".env.local");

function loadEnvFile(filePath, target) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    if (!(key in target)) target[key] = val;
  }
}

const env = { ...process.env };
loadEnvFile(envFile, env);

// Summary without printing secrets
const status = (name) => (env[name] ? "loaded" : "missing");
console.log(
  `[Jiwa] Keys from .env.local → Gemini: ${status("GEMINI_API_KEY")}, OpenRouter: ${status("OPENROUTER_API_KEY")}, Groq/Custom: ${status("OPENSKY_CUSTOM_API_KEY")}`,
);
console.log(
  `[Jiwa] OpenRouter text: ${env.OPENROUTER_MODEL || "default"} | vision: ${env.OPENROUTER_VISION_MODEL || "default"}`,
);

const distExe = path.join(root, "node_modules", "electron", "dist", "electron.exe");
const cachedExe = path.join(root, "vendor", "electron-41", "electron.exe");
const useCached =
  process.platform === "win32" &&
  !fs.existsSync(distExe) &&
  fs.existsSync(cachedExe);

delete env.ELECTRON_RUN_AS_NODE;
const cmd = useCached ? cachedExe : process.execPath;
const args = useCached
  ? [process.argv[2] || ".", ...process.argv.slice(3)]
  : [path.join(__dirname, "start.js"), ...process.argv.slice(2)];
if (useCached)
  console.log("[Jiwa] Using cached local Electron binary (vendor/electron-41)");

const child = spawn(cmd, args, {
  cwd: root,
  env,
  stdio: "inherit",
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
