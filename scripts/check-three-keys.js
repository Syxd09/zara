// Read-only health check for the 3 API keys in .env.local (never prints secrets).
const fs = require("node:fs");
const path = require("node:path");

const envFile = path.resolve(__dirname, "..", ".env.local");
if (fs.existsSync(envFile)) {
  for (const raw of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim();
    if (!(k in process.env)) process.env[k] = v;
  }
}

async function check(label, fn) {
  try {
    const detail = await fn();
    console.log(`✓ ${label}: ${detail}`);
  } catch (err) {
    console.log(`✗ ${label}: ${err.message}`);
  }
}

(async () => {
  await check("Google Gemini (Live + Vision)", async () => {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(process.env.GEMINI_LIVE_MODEL || "gemini-4-live")}`,
      { headers: { "x-goog-api-key": process.env.GEMINI_API_KEY || "" } },
    );
    if (!res.ok) throw Error(`HTTP ${res.status}`);
    const data = await res.json();
    return `${data.name} ready`;
  });

  await check("OpenRouter Key", async () => {
    const res = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY || ""}` },
    });
    if (!res.ok) throw Error(`HTTP ${res.status}`);
    const { data } = await res.json();
    return `valid (free_tier=${data.is_free_tier}, usage=${data.usage})`;
  });

  await check("OpenRouter Text Model (INTELLECT-4 free)", async () => {
    const model = process.env.OPENROUTER_MODEL || "prime-intellect/intellect-4:free";
    const res = await fetch("https://openrouter.ai/api/v1/models");
    if (!res.ok) throw Error(`HTTP ${res.status}`);
    const { data } = await res.json();
    const found = data.find((m) => m.id === model);
    if (!found) throw Error(`Model not found: ${model}`);
    const vision = (found.architecture?.input_modalities || []).includes("image");
    return `${found.id} (ctx=${found.context_length}, vision=${vision}, tools=${found.supported_parameters?.includes("tools")})`;
  });

  await check("OpenRouter Vision Model (free fallback)", async () => {
    const model = process.env.OPENROUTER_VISION_MODEL || "nvidia/nemotron-3.5-super-vl:free";
    const res = await fetch("https://openrouter.ai/api/v1/models");
    if (!res.ok) throw Error(`HTTP ${res.status}`);
    const { data } = await res.json();
    const found = data.find((m) => m.id === model);
    if (!found) throw Error(`Model not found: ${model}`);
    const vision = (found.architecture?.input_modalities || []).includes("image");
    return `${found.id} (ctx=${found.context_length}, vision=${vision}, tools=${found.supported_parameters?.includes("tools")})`;
  });

  await check("Groq (Fast Text + Whisper STT)", async () => {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY || ""}` },
    });
    if (!res.ok) throw Error(`HTTP ${res.status}`);
    const { data } = await res.json();
    const hasWhisper = data.some((m) => m.id === "whisper-large-v3-turbo");
    return `${data.length} models (whisper-large-v3-turbo=${hasWhisper})`;
  });
})();
