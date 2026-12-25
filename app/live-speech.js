const { Worker } = require("node:worker_threads");
const { join } = require("node:path");
const { existsSync } = require("node:fs");
const { parseNavigation } = require("./live-navigation");
const { isLoud } = require("./speech");

// At most one outstanding decode. On overload, skip this utterance instead
// of acting on an old prefix or starting in the middle of dictation.
class LiveSpeech {
  constructor(worker, receive) {
    this.worker = worker;
    this.receive = receive;
    this.generation = 0;
    this.reset();
    worker.on("message", (result) => {
      if (this.closed) return;
      this.loaded = true;
      this.ready = true;
      if (this.generation === result.generation && !this.skip) {
        this.observe(result.texts);
      }
      this.flush();
    });
    worker.once("error", (error) => {
      console.warn(
        "[voice] Local streaming unavailable",
        error.code || error.name,
      );
      if (process.env.JIWA_DEBUG) console.warn(error.stack);
      this.close();
    });
    worker.once("exit", () => {
      this.closed = true;
    });
    worker.unref();
  }
  reset() {
    this.generation++;
    this.blocks = [];
    this.previous = [];
    this.skip = false;
    this.frames = 0;
    this.voiced = 0;
    this.candidate = null;
    this.silence = 0;
    this.active = false;
  }
  push(bytes) {
    if (this.closed || bytes.length !== 640) return;
    const loud = isLoud(bytes);
    if (loud) this.voiced++;
    this.silence = loud ? 0 : this.silence + 1;
    if (!this.active && !loud) {
      if (this.blocks.length >= 8) this.blocks.shift();
      this.blocks.push(bytes);
      return;
    }
    this.active = true;
    if (this.silence >= 45) {
      this.skip = true;
      this.blocks = [];
      return;
    }
    if (this.skip) return;
    if (++this.frames > 600 || this.blocks.length >= (this.loaded ? 40 : 80)) {
      this.skip = true;
      this.generation++;
      this.blocks = [];
      return;
    }
    this.blocks.push(bytes);
    this.flush();
  }
  flush() {
    if (
      !this.ready ||
      this.closed ||
      !this.active ||
      this.skip ||
      this.blocks.length < 6
    )
      return;
    this.ready = false;
    this.worker.postMessage({
      generation: this.generation,
      pcm: Buffer.concat(this.blocks),
    });
    this.blocks = [];
  }
  observe(texts) {
    const next = texts.map(parseNavigation);
    const previous = this.previous;
    this.previous = next;
    if (this.silence > 12 || this.blocks.length > 15) return;
    const candidates = next.filter(Boolean);
    if (!candidates.length) {
      this.candidate = null;
      if (previous.some(Boolean)) this.receive(null);
      return;
    }
    const longest = candidates.reduce((a, b) =>
      a.steps.length > b.steps.length ? a : b,
    );
    if (
      candidates.some(
        (c) =>
          c.refused || c.steps.some((s, i) => s.name !== longest.steps[i].name),
      )
    ) {
      this.candidate = null;
      this.receive(null);
      return;
    }
    const key = longest.steps.map((s) => s.name).join(",");
    if (this.candidate?.key !== key)
      this.candidate = { key, voiced: this.voiced };
    // Two consecutive decodes must agree on the opening command. The
    // second language may lag, so keep the longest consistent reading.
    const stable = next
      .filter(
        (c, i) =>
          c &&
          previous[i] &&
          c.steps.every((step, n) => previous[i].steps[n]?.name === step.name),
      )
      .sort((a, b) => b.steps.length - a.steps.length)[0];
    if (!stable || stable.steps.length !== longest.steps.length) return;
    if (
      !stable.rest &&
      stable.steps.at(-1).name !== "google" &&
      this.voiced - this.candidate.voiced >= 12
    )
      this.receive({ ...stable, continued: true });
    else if (stable.continued || stable.steps.length > 1) this.receive(stable);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.reset();
    this.worker.postMessage({ stop: true });
  }
}
function startLiveSpeech(receive) {
  const root = join(__dirname, "../vendor/stream-speech");
  if (
    process.platform !== "win32" ||
    process.arch !== "x64" ||
    !existsSync(join(root, "vosk", "libvosk.dll"))
  )
    return;
  try {
    return new LiveSpeech(
      new Worker(require.resolve("./live-speech-worker"), { workerData: root }),
      receive,
    );
  } catch {
    return undefined;
  }
}
module.exports = { LiveSpeech, startLiveSpeech };
