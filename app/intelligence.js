const { Worker } = require("node:worker_threads");
const { existsSync } = require("node:fs");
const { join } = require("node:path");

// Bound pending 20 ms blocks even during cold start. Losing any block
// invalidates the recurrent VAD state for the next batch.
class AudioRing {
  constructor() {
    this.slots = Array(25);
    this.clear();
  }
  clear() {
    this.slots.fill(undefined);
    this.head = this.size = 0;
    this.gap = true;
  }
  push(block) {
    if (this.size === this.slots.length) {
      this.head = (this.head + 1) % this.slots.length;
      this.size--;
      this.gap = true;
    }
    this.slots[(this.head + this.size++) % this.slots.length] =
      Buffer.from(block);
  }
  drain() {
    const blocks = Array.from(
      { length: this.size },
      (_, i) => this.slots[(this.head + i) % this.slots.length],
    );
    const reset = this.gap;
    this.clear();
    this.gap = false;
    return { blocks, reset };
  }
}

// One running inference and one replaceable transcript. Predictions
// never modify desktop actions, permissions, or the original transcript.
class Shadow {
  constructor(worker, report) {
    this.worker = worker;
    this.report = report;
    this.audio = new AudioRing();
    this.revision = 0;
    this.clear();
    worker.on("message", (result) => {
      if (this.closed) return;
      if (result.failed) return this.close();
      this.busy = false;
      this.ready = true;
      if (result.revision === this.revision) this.report(result);
      this.flush();
    });
    worker.once("error", () => this.close());
    worker.once("exit", () => this.close());
    worker.unref();
  }
  clear() {
    this.audio.clear();
    this.text = "";
    this.revision++;
  }
  update(text) {
    if (this.closed) return;
    this.revision++;
    this.text = typeof text === "string" && text.length <= 420 ? text : "";
    this.flush();
  }
  push(bytes) {
    if (this.closed || bytes.byteLength !== 640) return;
    this.audio.push(bytes);
    this.flush();
  }
  flush() {
    if (!this.ready || this.busy || (!this.text && this.audio.size < 2)) return;
    this.busy = true;
    this.worker.postMessage({
      revision: this.revision,
      text: this.text,
      ...this.audio.drain(),
    });
    this.text = "";
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.clear();
    void this.worker.terminate();
  }
}

function startShadow(report) {
  const root = join(__dirname, "../vendor/jiwa-ml");
  if (!existsSync(join(root, "heads.json"))) return;
  try {
    return new Shadow(
      new Worker(join(__dirname, "../ml/worker.js"), {
        workerData: { root },
      }),
      report,
    );
  } catch {
    return;
  }
}
module.exports = { AudioRing, Shadow, startShadow };
