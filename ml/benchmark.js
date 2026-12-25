const { join } = require("node:path");
const { strict: assert } = require("node:assert");
const { startShadow } = require("../app/intelligence");
const { load } = require("./inference");
const root = join(__dirname, "../vendor/jiwa-ml");
const probes = [
  "Chrome kholo",
  "scroll down",
  "Riya ko mail bhej do",
  "mail mat bhejna",
  "Priya ko",
  "draft an email to Aman",
  "open Chrome and",
  "wait",
  "actually use Gmail instead",
  "show the last conversation",
];

async function benchmark() {
  const start = performance.now();
  const engine = await load(root);
  console.log("Model load (ms)", Math.round(performance.now() - start));
  const times = [];
  for (let i = 0; i < 110; i++) {
    const t = performance.now();
    const text = probes[i % probes.length];
    const { intent, state, entities, routing, forbidden } =
      await engine.predict(text);
    const elapsed = performance.now() - t;
    if (i < 10)
      console.log(
        text,
        intent.label,
        state.label,
        routing,
        entities.map((e) => e.kind),
      );
    if (text === "mail mat bhejna") {
      assert.ok(forbidden.includes("send"));
      assert.equal(routing, "hold");
    } else times.push(elapsed);
  }
  times.sort((a, b) => a - b);
  console.log(
    "Warm text p50 / p95 (ms)",
    times[49].toFixed(1),
    times[94].toFixed(1),
  );
  const t = performance.now();
  const silence = await engine.speech(
    Array.from({ length: 160 }, () => Buffer.alloc(640)),
  );
  assert.equal(silence.length, 100);
  assert.ok(silence.every((x) => x >= 0 && x < 0.5));
  console.log(
    "Average VAD ms per 32 ms silent window",
    ((performance.now() - t) / 100).toFixed(2),
  );
  const wav = require("node:fs").readFileSync(join(root, "speech.wav"));
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt16LE(22), 1);
  const pcm = wav.subarray(wav.indexOf("data") + 8);
  engine.reset();
  const blocks = Array.from({ length: Math.floor(pcm.length / 640) }, (_, i) =>
    pcm.subarray(i * 640, i * 640 + 640),
  );
  const speech = await engine.speech(blocks);
  const voiced = speech.filter((p) => p >= 0.5).length;
  assert.ok(voiced > speech.length / 2);
  console.log(
    "Voiced windows in the public speech fixture",
    voiced,
    "of",
    speech.length,
  );
  console.log(
    "Process RSS (MiB)",
    Math.round(process.memoryUsage().rss / 2 ** 20),
  );
}

async function workerCheck() {
  const ready = Promise.withResolvers();
  const shadow = startShadow(({ prediction, windows }) => {
    if (prediction) ready.resolve({ prediction, windows });
  });
  assert.ok(shadow);
  const timeout = setTimeout(
    () => ready.reject(Error("Shadow worker timed out")),
    30000,
  );
  try {
    shadow.push(Buffer.alloc(640));
    shadow.push(Buffer.alloc(640));
    shadow.update("send it");
    shadow.update("scroll down");
    const { prediction, windows } = await ready.promise;
    assert.equal(prediction.intent.label, "scroll");
    assert.equal(windows, 1);
    assert.ok(!JSON.stringify(prediction).includes("scroll down"));
    console.log("Worker passed audio framing and latest-transcript checks.");
  } finally {
    clearTimeout(timeout);
    shadow.close();
  }
}
workerCheck()
  .then(benchmark)
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
