// What the person's own request lets Jiwa do that can't be taken back.
// It is read on this computer, from the words typed or heard, never from the
// model or the screen. Anything not clearly asked for is not allowed: a
// misreading blocks an action and never lets one through.
const { romanize } = require("./hinglish");

// Each kind: words that ask for it. English, Hinglish in Latin letters, and
// Hindi in Devanagari (romanize spells some Hindi loosely, so both are read).
const asks = {
  send: [
    "(?:re)?send(?:s|ing)?",
    "sent",
    "repl(?:y|ies|ied|ying)",
    "respond(?:s|ing)?",
    "forward(?:s|ed|ing)?",
    "post(?:s|ed|ing)?",
    "tweet",
    "submit(?:s|ted|ting)?",
    "shar(?:e|es|ed|ing)",
    "publish(?:es|ed|ing)?",
    "bhej\\w*",
    "(?:e-?mail|mail|message|msg|text|sms|whatsapp|dm|reply|forward|post)\\s+(?:kar\\w*|de\\w*|daal\\w*)",
    "भेज\\S*",
    "जवाब\\s+(?:दे\\S*|भेज\\S*)",
    "रिप्लाई",
    "फॉरवर्ड",
    "पोस्ट",
    "शेयर",
  ],
  pay: [
    "pay(?:s|ing)?",
    "paid",
    "payment",
    "buy(?:s|ing)?",
    "bought",
    "purchas(?:e|es|ed|ing)",
    "order",
    "check ?out",
    "subscribe",
    "donate",
    "transfer",
    "recharge",
    "book",
    "kharid\\w*",
    "bhugtan",
    "pement",
    "paise\\s+(?:bhej\\w*|de\\w*|transfer\\w*)",
    "खरीद\\S*",
    "भुगतान",
    "पेमेंट",
    "ऑर्डर",
    "बुक",
  ],
  delete: [
    "delet(?:e|es|ed|ing)",
    "remov(?:e|es|ed|ing)",
    "trash(?:es|ed|ing)?",
    "eras(?:e|es|ed|ing)",
    "discard(?:s|ed|ing)?",
    "empty",
    "uninstall",
    "hata\\w*",
    "mita\\w*",
    "uda\\s+d\\w*",
    "nikal\\s+d\\w*",
    "हटा\\S*",
    "मिटा\\S*",
    "डिलीट",
  ],
  upload: [
    "upload(?:s|ed|ing)?",
    "attach(?:es|ed|ing)?",
    "attachment",
    "atta?ch\\s+kar\\w*",
    "अपलोड",
    "अटैच",
  ],
  grant: [
    "allow",
    "permit",
    "grant",
    "approve",
    "authori[sz]e",
    "install",
    "accept",
    "agree",
    "enable",
    "anum(?:a)?ti",
    "ijazat",
    "अनुमति",
    "इजाज़?त",
    "इंस्टॉल",
  ],
  run: [
    "run",
    "execute",
    "chala\\w*",
    "command",
    "चला\\S*",
  ],
};
const kinds = Object.keys(asks);

// “mat bhejna”, “bhejna mat”, “don't send”, “send nahi karna”, “bina bheje”.
// One word may sit in between: “abhi mat bhejo”, “don't actually send”.
// After the verb “na” asks nicely (“bhej na”), so only before it does it refuse.
const no = "(?:mat|na|nahi|nahin|nhi|don['’]?t|do not|never|not|without|bina|मत|ना|नहीं|बिना)";
const notAfter = "(?:mat|nahi|nahin|nhi|मत|नहीं)";
const boundary = (s) => "(?<![\\p{L}\\p{N}\\p{M}])(?:" + s + ")(?![\\p{L}\\p{N}\\p{M}])";
const wanted = {},
  refused = {};
for (const kind of kinds) {
  const verb = "(?:" + asks[kind].join("|") + ")";
  wanted[kind] = new RegExp(boundary(verb), "giu");
  // A comma or a full stop ends the thought: “nahi, bhej do” sends.
  const gap = "\\s+(?:[^\\s,.;:!?।]+\\s+)?";
  refused[kind] = new RegExp(
    boundary(no + gap + verb) + "|" + boundary(verb + gap + notAfter),
    "giu",
  );
}
// Uploading is part of sending a file: “ye PDF Riya ko bhej do”.
const fileWords = boundary(
  "file|files|pdf|photo|photos|image|images|picture|screenshot|document|doc|attachment|फ़ाइल|फाइल|फोटो|पीडीएफ",
);

// The request as typed or heard, and again in Latin letters when it has
// Hindi in it. Each is read on its own, so word order means the same in both.
function readings(text) {
  const raw = String(text || "").normalize("NFC").toLowerCase();
  const latin = String(romanize(raw)).toLowerCase();
  return latin === raw ? [raw] : [raw, latin];
}

// The last thing said about a kind of action wins: “mat bhejna… nahi, bhej
// do” sends, “bhej do… nahi, mat bhejna” doesn't. "yes", "refused" or null.
function latest(said, kind) {
  let refusedAt = -1;
  const spans = [];
  for (const m of said.matchAll(refused[kind])) {
    spans.push([m.index, m.index + m[0].length]);
    refusedAt = Math.max(refusedAt, m.index);
  }
  let wantedAt = -1;
  for (const m of said.matchAll(wanted[kind]))
    if (!spans.some(([a, b]) => m.index >= a && m.index < b))
      wantedAt = Math.max(wantedAt, m.index);
  if (refusedAt < 0 && wantedAt < 0) return null;
  return wantedAt > refusedAt ? "yes" : "refused";
}

// A mention of Delete in a question, a file search or dictated text isn't
// permission to click it. Match the whole instruction, including the object.
// Unrecognised wording requires a fresh, explicit request.
const deletable = "(?:e?mails?|messages?|drafts?|files?|folders?|photos?|pictures?|videos?|items?|apps?|documents?|screenshots?)";
const englishDelete = new RegExp(
  "^(?:delete|remove|trash|discard|erase|uninstall) " +
  "(?:it|this|that|these|those|(?:(?:my|the|this|that|these|those|all|selected|old|current|last) )*" +
  deletable + ")$", "u",
);
const hindiDelete = new RegExp(
  "^(?:(?:(?:yeh?|is|us|wo|ye sab|purane|purani|puraane|selected|saare|sab|ये|इस|उस|पुराने|सभी) )?" +
  "(?:" + deletable + "|ईमेल|मेल|फ़?ाइल|फोटो|मैसेज)(?: ko| को)?" +
  "|ise|isse|isko|inhe|inko|use|usko|yeh?|sab|इसे|इसको|इन्हें|सब) " +
  "(?:(?:delete|remove|discard|uninstall|डिलीट) (?:kar do|kar de|karo|kardo|kar dena|कर दो|कर दे|करो)" +
  "|(?:hata|mita|uda|nikal|हटा|मिटा) (?:de|do|dena|दो|दे))$", "u",
);
const emptyTrash = /^(?:empty (?:the )?(?:trash|bin|recycle bin)|(?:trash|bin) khali (?:kar do|karo))$/u;
function deletionRequest(text) {
  const words = text.trim().replace(/\s+/gu, " ")
    .replace(/^(?:(?:hey )?zara|bhai|please|pl[sz])[, ]+/u, "")
    .replace(/[.!।]+$/u, "").replace(/ (?:please|yaar)$/u, "");
  return words.split(/\s*,\s*/u).every((part) =>
    englishDelete.test(part) || hindiDelete.test(part) || emptyTrash.test(part),
  );
}

// Returns null when there is no request to go by. Otherwise a scope that
// answers, for a kind of action: "yes", "no" (not asked for) or "refused".
function scope(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const said = readings(text);
  const allowed = new Set(),
    forbidden = new Set();
  for (const kind of kinds) {
    const answers = said.map((reading) => latest(reading, kind));
    if (answers.includes("refused")) forbidden.add(kind);
    else if (answers.includes("yes") &&
             (kind !== "delete" || said.some(deletionRequest))) allowed.add(kind);
  }
  if (
    allowed.has("send") &&
    !forbidden.has("upload") &&
    said.some((reading) => new RegExp(fileWords, "iu").test(reading))
  )
    allowed.add("upload");
  return {
    text,
    allows(kind) {
      if (forbidden.has(kind)) return "refused";
      return allowed.has(kind) ? "yes" : "no";
    },
  };
}

module.exports = { scope, kinds };
