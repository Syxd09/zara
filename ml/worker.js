const { parentPort, workerData } = require("node:worker_threads");
const { load } = require("./inference");

async function start() {
  const engine = await load(workerData.root);
  parentPort.on("message", async ({ revision, blocks, reset, text }) => {
    try {
      if (reset) engine.reset();
      const speech = await engine.speech(blocks);
      const start = performance.now();
      const prediction = text ? await engine.predict(text) : null;
      // No raw transcript, entity values or samples in the response.
      parentPort.postMessage({
        revision,
        windows: speech.length,
        voiced: speech.filter((p) => p >= 0.5).length,
        prediction: prediction && {
          intent: prediction.intent,
          state: prediction.state,
          routing: prediction.routing,
          slots: prediction.entities.map((e) => e.kind),
          ms: Math.round(performance.now() - start),
        },
      });
    } catch {
      parentPort.postMessage({ failed: true });
    }
  });
  parentPort.postMessage({ ready: true });
}
start().catch(() => parentPort.postMessage({ failed: true }));
