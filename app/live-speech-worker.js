// Vosk runs away from the Electron UI thread. No audio files or server.
const { parentPort, workerData: root } = require("node:worker_threads");
const { join } = require("node:path");
const koffi = require("koffi");
const libraries = [
  "libwinpthread-1",
  "libgcc_s_seh-1",
  "libstdc++-6",
  "libvosk",
].map((name) => koffi.load(join(root, "vosk", name + ".dll")));
const lib = libraries.at(-1);
lib.func("void vosk_set_log_level(int)")(-1);
const load = lib.func("void *vosk_model_new(const char *)");
const create = lib.func("void *vosk_recognizer_new(void *, float)");
const reset = lib.func("void vosk_recognizer_reset(void *)");
const feed = lib.func(
  "int vosk_recognizer_accept_waveform(void *, const char *, int)",
);
const partial = lib.func("const char *vosk_recognizer_partial_result(void *)");
const release = lib.func("void vosk_recognizer_free(void *)");
const free = lib.func("void vosk_model_free(void *)");
const streams = [];
function close() {
  for (const { rec, model } of streams.splice(0)) {
    if (rec) release(rec);
    free(model);
  }
  parentPort.close();
}
try {
  for (const language of ["hi-0.22", "en-us-0.15"]) {
    const model = load(join(root, "vosk-model-small-" + language));
    if (!model) throw Error("Missing speech model");
    const stream = { model, rec: create(model, 16000) };
    streams.push(stream);
    if (!stream.rec) throw Error("Could not start recognizer");
  }
  let current;
  parentPort.on("message", ({ generation, pcm, stop }) => {
    if (stop) return close();
    const texts = [];
    for (const stream of streams) {
      if (current !== generation) {
        reset(stream.rec);
        stream.ended = false;
      }
      // Never start parsing from the middle of a sentence after a local
      // endpoint. Gemini owns the actual turn boundary and final transcript.
      if (!stream.ended) stream.ended = feed(stream.rec, pcm, pcm.length) !== 0;
      texts.push(
        stream.ended ? "" : JSON.parse(partial(stream.rec)).partial || "",
      );
    }
    current = generation;
    parentPort.postMessage({ generation, texts });
  });
  parentPort.postMessage({ ready: true });
} catch (error) {
  close();
  throw error;
}
