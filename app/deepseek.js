const { WhisperGateway } = require("./vercel");
const { validModel, hasCapability } = require("./providers");
const { DeepSeekTask } = require("./deepseek-task");
const { readMessage } = require("./chat-stream");
const { maxSteps } = require("./commands");

const base = "https://api.deepseek.com";
async function deepseekModels(key, request = fetch) {
  if (!key) return [];
  const response = await request(base + "/models", {
    headers: { Authorization: "Bearer " + key },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("DeepSeek model list unavailable.");
  const { data } = await response.json();
  return data
    .filter(
      (m) =>
        validModel("deepseek", m?.id) &&
        hasCapability(m.input_modalities, "image"),
    )
    .map(({ id }) => ({ id }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

class DeepSeek extends WhisperGateway {
  static stream = true;
  static label = "DeepSeek";
  static endpoint = base + "/chat/completions";
  constructor(...args) {
    super(...args);
    if (this.deepseekAudio === true) {
      this.speech.useCloudTranscription((audio, signal) =>
        this.transcribe(audio, signal),
      );
    }
  }
  async voiceReady() {
    if (!this.speech.cloud) return super.voiceReady();
  }
  async transcribe(audio, signal) {
    signal.throwIfAborted();
    const prefix = "data:audio/wav;base64,";
    if (!this.speech.cloud || !audio.startsWith(prefix))
      throw Error("Invalid voice clip.");
    const data = Buffer.from(audio.slice(prefix.length), "base64");
    if (data.length <= 44 || data.length > 44 + 120 * 32000)
      throw Error("Invalid voice clip.");
    const body = new FormData();
    body.append("file", new Blob([data], { type: "audio/wav" }), "speech.wav");
    const response = await this.request(base + "/v1/tools/asr", {
      method: "POST",
      headers: { Authorization: "Bearer " + this.key },
      body,
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    }).catch((e) => {
      throw Error(this.failure(e));
    });
    signal.throwIfAborted();
    if (!response.ok)
      throw Error(
        "DeepSeek voice recognition failed (" +
          response.status +
          "). Try typing or switch to local voice.",
      );
    const result = await response.json().catch(() => null);
    signal.throwIfAborted();
    if (typeof result?.text !== "string" || result.text.length > 5000)
      throw Error("Invalid DeepSeek transcript.");
    return result.text.trim();
  }
  createTask(text, signal) {
    return new DeepSeekTask(this, text, signal);
  }
  payload(messages, dialogue, task) {
    const body = super.payload(messages, dialogue);
    return task ? task.configure(body) : body;
  }
  read(response, signal, onText, label) {
    return readMessage(response, signal, onText, label, maxSteps);
  }
  // Fast by default. A complex desktop task opts in for the whole tool loop.
  options() {
    return { ...super.options?.(), thinking: { type: "disabled" } };
  }
}
module.exports = { DeepSeek, deepseekModels };
