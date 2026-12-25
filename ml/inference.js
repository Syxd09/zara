const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const ort = require("onnxruntime-node");
const { Tokenizer } = require("@huggingface/tokenizers");
const { scope, kinds } = require("../app/intent");

function classify(head, vector) {
  const norm = Math.sqrt(vector.reduce((n, v) => n + v * v, 0)) || 1;
  const scores = head.weight.map(
    (row, i) =>
      head.bias[i] + row.reduce((sum, w, j) => sum + w * vector[j], 0) / norm,
  );
  const top = Math.max(...scores);
  return {
    label: head.classes[scores.indexOf(top)],
    score: 1 / scores.reduce((n, v) => n + Math.exp(v - top), 0),
  };
}

async function load(root) {
  const json = (file) => JSON.parse(readFileSync(join(root, file), "utf8"));
  const heads = json("heads.json");
  const cues = heads.cues.map((pattern) => new RegExp(pattern, "i"));
  const tokenizer = new Tokenizer(
    json("encoder/tokenizer.json"),
    json("encoder/tokenizer_config.json"),
  );
  const open = (name, threads) =>
    ort.InferenceSession.create(join(root, name), {
      executionProviders: ["cpu"],
      intraOpNumThreads: threads,
      interOpNumThreads: 1,
    });
  const encoder = await open("encoder/model_quantized.onnx", 2);
  const vad = await open("silero_vad.onnx", 1);
  const int64 = (values, dims) =>
    new ort.Tensor("int64", BigInt64Array.from(values, BigInt), dims);

  async function predict(raw) {
    const text = raw.normalize("NFC").trim().replace(/\s+/gu, " ");
    if (!text || text.length > 420) return null;
    const { ids, tokens } = tokenizer.encode(text);
    if (ids.length > 64 || ids.length < 3) return null;
    const input = (values) => int64(values, [1, ids.length]);
    const { last_hidden_state: hidden } = await encoder.run({
      input_ids: input(ids),
      attention_mask: input(ids.map(() => 1)),
      token_type_ids: input(ids.map(() => 0)),
    });
    const width = hidden.dims[2];
    const pooled = new Float32Array(width);
    const entities = [];
    let current;
    for (let i = 0; i < ids.length; i++) {
      const v = hidden.data.subarray(i * width, (i + 1) * width);
      for (let j = 0; j < width; j++) pooled[j] += v[j];
      if (i === 0 || i === ids.length - 1) continue;
      const [tag, kind] = classify(heads.slots, v).label.split("-");
      if (tag === "O") current = null;
      else if (tag === "B" || current?.kind !== kind) {
        current = { kind, start: i, end: i + 1 };
        entities.push(current);
      } else current.end = i + 1;
    }
    const norm = Math.hypot(...pooled) || 1;
    const features = [
      ...pooled.map((value) => value / norm),
      ...cues.map((re) => (re.test(text) ? 0.45 : 0)),
    ];
    // A model can miss negation. Preserve explicit refusals independently
    // even when the text classifier returns a confident positive prediction.
    const request = scope(raw);
    const forbidden = kinds.filter(
      (kind) => request?.allows(kind) === "refused",
    );
    const intent = classify(heads.intent, features);
    const state = classify(heads.state, features);
    return {
      forbidden,
      routing:
        forbidden.length ||
        state.label !== "complete" ||
        intent.label === "wait" ||
        state.score < 0.95 ||
        intent.score < 0.95
          ? "hold"
          : intent.label === "scroll"
            ? "localCandidate"
            : "standard",
      intent,
      state,
      entities: entities.map(({ kind, start, end }) => ({
        kind,
        value: tokens.slice(start, end).join("").replaceAll("▁", " ").trim(),
      })),
    };
  }

  // Silero at 16 kHz expects 512 samples plus 64 preceding samples.
  // Reset the recurrent state whenever a capture gap drops audio.
  let memory, used;
  const window = new Float32Array(576);
  function reset() {
    window.fill(0);
    used = 64;
    memory = new ort.Tensor("float32", new Float32Array(256), [2, 1, 128]);
  }
  reset();
  async function speech(blocks) {
    const probabilities = [];
    for (const bytes of blocks) {
      const view = new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
      );
      for (let i = 0; i < view.byteLength; i += 2) {
        window[used++] = view.getInt16(i, true) / 32768;
        if (used !== 576) continue;
        const result = await vad.run({
          input: new ort.Tensor("float32", window, [1, 576]),
          state: memory,
          sr: int64([16000], []),
        });
        memory = result.stateN;
        probabilities.push(result.output.data[0]);
        window.copyWithin(0, 512);
        used = 64;
      }
    }
    return probabilities;
  }
  return { predict, speech, reset };
}
module.exports = { load };
