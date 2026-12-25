const { WhisperGateway } = require("./vercel");
const { validModel } = require("./providers");

const base = "https://api.aimlapi.com/v1";

// The catalogue is public and covers images, video and speech too. Keep chat
// models that see the screen, call tools and stream.
async function aimlapiModels(request = fetch) {
  const response = await request(base + "/models?include=all", {
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("AI/ML API model list unavailable.");
  const data = (await response.json())?.data;
  if (!Array.isArray(data)) throw Error("AI/ML API model list unavailable.");
  const ids = new Set(
    data
      .filter(
        (model) =>
          model?.type === "openai/chat-completions" &&
          validModel("aimlapi", model.id) &&
          Array.isArray(model.modalities?.input) &&
          Array.isArray(model.modalities?.output) &&
          Array.isArray(model.capabilities) &&
          model.modalities.input.includes("image") &&
          model.modalities.output.includes("text") &&
          model.capabilities.includes("tools") &&
          model.capabilities.includes("streaming"),
      )
      .map(({ id }) => id),
  );
  return [...ids].sort((a, b) => a.localeCompare(b)).map((id) => ({ id }));
}

class AIMLAPI extends WhisperGateway {
  static stream = true;
  static label = "AI/ML API";
  static endpoint = base + "/chat/completions";
}

module.exports = { AIMLAPI, aimlapiModels };
