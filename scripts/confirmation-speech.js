// Optional offline confirmation for Windows x64 source builds.
const fs = require("node:fs");
const { join } = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { model, modelDigest } = require("../app/whisper");
const root = join(__dirname, "..", "vendor", "confirmation");

async function asset(name, url, digest) {
  const file = join(root, name);
  const cached = fs.existsSync(file);
  let data;
  if (cached) data = fs.readFileSync(file);
  else {
    const response = await fetch(url);
    if (!response.ok)
      throw Error(name + " download returned " + response.status);
    data = Buffer.from(await response.arrayBuffer());
  }
  if (createHash("sha256").update(data).digest("hex") !== digest)
    throw Error("Checksum mismatch for " + name);
  if (!cached) fs.writeFileSync(file, data);
}

async function main() {
  if (process.platform !== "win32" || process.arch !== "x64")
    throw Error("The optional CLI requires Windows x64.");
  fs.mkdirSync(root, { recursive: true });
  await asset(
    model,
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/" +
      model,
    modelDigest,
  );
  await asset(
    "whisper-bin-x64.zip",
    "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
    "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
  );
  const cli = join(root, "b5907", "Release", "whisper-cli.exe");
  if (!fs.existsSync(cli))
    execFileSync(
      join(
        process.env.SystemRoot,
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      ),
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$ErrorActionPreference='Stop'; Expand-Archive -LiteralPath whisper-bin-x64.zip -DestinationPath b5907",
      ],
      { cwd: root, windowsHide: true },
    );
  if (!fs.existsSync(cli)) throw Error("Missing whisper-cli.exe");
  console.log("Offline email confirmation files are ready.");
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
