// Install the optional streaming speech models for local Windows x64 builds.
// Pin the upstream Windows wheel and both model archives before extraction.
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { join } = require("node:path");
const fs = require("node:fs");
const root = join(__dirname, "../vendor/stream-speech");
async function asset(file, url, hash) {
  const path = join(root, file);
  const cached = fs.existsSync(path);
  let data;
  if (cached) data = fs.readFileSync(path);
  else {
    const response = await fetch(url);
    if (!response.ok) throw Error(file + " returned HTTP " + response.status);
    data = Buffer.from(await response.arrayBuffer());
  }
  if (createHash("sha256").update(data).digest("hex") !== hash)
    throw Error("Checksum mismatch for " + file);
  if (!cached) fs.writeFileSync(path, data);
  const tar = join(process.env.SystemRoot, "System32", "tar.exe");
  const entries = execFileSync(tar, ["-tf", file], {
    cwd: root,
    windowsHide: true,
    encoding: "utf8",
  })
    .trim()
    .split(/\r?\n/);
  const missing = entries.filter(
    (s) => !s.endsWith("/") && !fs.existsSync(join(root, s)),
  );
  if (missing.length)
    execFileSync(tar, ["-xf", file, ...missing], {
      cwd: root,
      windowsHide: true,
    });
}
async function main() {
  if (process.platform !== "win32" || process.arch !== "x64")
    throw Error("Windows x64 is required.");
  fs.mkdirSync(root, { recursive: true });
  await asset(
    "vosk-win.whl",
    "https://files.pythonhosted.org/packages/c0/4c/deb0861f7da9696f8a255f1731bb73e9412cca29c4b3888a3fcb2a930a59/vosk-0.3.45-py3-none-win_amd64.whl",
    "6994ddc68556c7e5730c3b6f6bad13320e3519b13ce3ed2aa25a86724e7c10ac",
  );
  for (const [lang, hash] of [
    [
      "hi-0.22",
      "7c50a10866889f0ac21d912c20537a055a597ed09fc1d3e5bcd798f9f0017e48",
    ],
    [
      "en-us-0.15",
      "30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498",
    ],
  ]) {
    const file = "vosk-model-small-" + lang + ".zip";
    await asset(file, "https://alphacephei.com/vosk/models/" + file, hash);
  }
  console.log("Streaming recognition files verified and installed.");
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
