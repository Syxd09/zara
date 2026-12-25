const { createHash } = require("node:crypto");
const { mkdir, readFile, writeFile } = require("node:fs/promises");
const { dirname, join } = require("node:path");
const top =
  "https://raw.githubusercontent.com/google-research-datasets/Hinglish-TOP-Dataset/fdd3998a6573130659bfa1ce4b1ebe698df2bf3a/";
const data = top + "Dataset/Human%20Annotated%20Data/";
const encoder =
  "https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/2c4055b12046f11709e9df2c122e59ffbdc2f900/";
const vad = "https://raw.githubusercontent.com/snakers4/silero-vad/v6.2/";
const files = [
  [
    "speech.wav",
    "https://raw.githubusercontent.com/ggml-org/whisper.cpp/96ec4d9823e9d0211944172da35f9f29134af990/samples/jfk.wav",
    "59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e",
  ],
  [
    "data/LICENSE.md",
    top + "LICENSE.md",
    "0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594",
  ],
  [
    "data/train.tsv",
    data + "train.tsv",
    "8bcf9a01e467a97195631f1ec9983af27ef9a752b6d8f8537764e81814102360",
  ],
  [
    "data/validation.tsv",
    data + "validation.tsv",
    "c713c7fb367713c3a5ed65b727d3d6329dd944f1032e786b06bcaedcf3cdc332",
  ],
  [
    "data/test.tsv",
    data + "test.tsv",
    "9f7bd4f80b15956143b4188a113981735264944ac825d6231b60cc2444533791",
  ],
  [
    "encoder/model_quantized.onnx",
    encoder + "onnx/model_quantized.onnx",
    "66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc",
  ],
  [
    "encoder/tokenizer.json",
    encoder + "tokenizer.json",
    "b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441",
  ],
  [
    "encoder/tokenizer_config.json",
    encoder + "tokenizer_config.json",
    "3f5961b9ac86288cccdb97f32fb848d6187c78e1603958c53f3ea1f296b7d8a2",
  ],
  [
    "LICENSE-silero",
    vad + "LICENSE",
    "2e63e9a38b6e8fc0c7bc37ce174caca1862870856c6daf5697cfb785e925520b",
  ],
  [
    "silero_vad.onnx",
    vad + "src/silero_vad/data/silero_vad.onnx",
    "1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3",
  ],
];

async function prepare() {
  for (const [name, url, expected] of files) {
    const path = join(__dirname, "../vendor/jiwa-ml", name);
    const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
    const existing = await readFile(path).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
    if (existing && hash(existing) === expected) continue;
    if (existing) throw Error("Unexpected existing file: " + name);
    const res = await fetch(url, { signal: AbortSignal.timeout(300000) });
    if (!res.ok) throw Error(name + " HTTP " + res.status);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (hash(bytes) !== expected) throw Error("Unexpected content: " + name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes, { flag: "wx" });
  }
  console.log(
    "Verified training splits, model weights, tokenizer and licenses.",
  );
}
prepare().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
