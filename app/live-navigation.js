// A partial transcript can only open a fixed application or visit a fixed
// site. Keep offsets into the original text for the normal, guarded request.
const { romanize } = require("./hinglish");
const apps = new Set([
  "chrome",
  "edge",
  "brave",
  "firefox",
  "notepad",
  "calculator",
  "paint",
]);
const sites = new Set([
  "gmail",
  "youtube",
  "google",
  "github",
  "calendar",
  "drive",
  "docs",
  "maps",
]);
const labels = new Map([
  ["google chrome", "chrome"],
  ["microsoft edge", "edge"],
  ["google drive", "drive"],
  ["google maps", "maps"],
  ["google calendar", "calendar"],
  ["google docs", "docs"],
  ["g mail", "gmail"],
  ["ji mel", "gmail"],
  ["ji mail", "gmail"],
  ["jimel", "gmail"],
  ["you tube", "youtube"],
  ["git hub", "github"],
  ["krom", "chrome"],
]);
const joiner = /^(?:and|then|aur|phir|fir|next)$/;
const correction =
  /(?:^| )(?:no|never|not|dont|don t|nahi|nahin|mat|ruko|ruk|stop|cancel|wait|actually|instead|sorry|or|ya|unless|except|agar|if|without|but|lekin)(?: |$)/;
function destination(name) {
  if (apps.has(name)) return "app";
  if (sites.has(name)) return "site";
}
function parseNavigation(text) {
  if (!text || text.length > 4096 || /^\s*["“'‘]/.test(text)) return;
  const tokens = Array.from(text.matchAll(/[\p{L}\p{N}\p{M}]+/gu));
  const words = tokens.map((m) => romanize(m[0]).toLowerCase());
  let i = 0;
  const consume = (re) => (re.test(words[i] || "") ? (++i, true) : false);
  while (consume(/^(?:jiwa|bhai|please|zara|um|uh)$/)) {}
  const steps = [];
  while (i < words.length && steps.length < 4) {
    if (steps.length) {
      while (consume(joiner)) {}
      if (words[i] === "uske" && words[i + 1] === "baad") i += 2;
      consume(/^(?:usme|usmein|isme|ismein|wahan|there)$/);
      consume(/^please$/);
    }
    const english = consume(/^(?:open|launch|start)$/);
    if (english) consume(/^(?:the|my)$/);
    const pair = words[i + 1] && labels.get(words.slice(i, i + 2).join(" "));
    const name = pair || labels.get(words[i]) || words[i];
    const kind = destination(name);
    if (
      !kind ||
      (kind === "site" &&
        steps.length &&
        steps[0].name !== "chrome" &&
        steps[0].kind === "app")
    )
      break;
    i += pair ? 2 : 1;
    if (!english) {
      consume(/^ko$/);
      if (consume(/^(?:khol|open)$/)) {
        if (!consume(/^(?:do|lo|de|karo)$/)) break;
      } else if (!consume(/^kholo$/)) break;
    }
    const end = tokens[i - 1].index + tokens[i - 1][0].length;
    const gap = text.slice(end, tokens[i]?.index);
    if (/^[?/"“”'’:@\\-]/.test(gap) || /^\.[a-z0-9]/i.test(text.slice(end)))
      break;
    if (steps.some((s) => s.name === name)) break;
    steps.push({ name, kind, end, after: i });
  }
  if (!steps.length) return;
  const last = steps.at(-1);
  const rest = text.slice(last.end).replace(/^[\s.,;!\u0964]+/u, "");
  const following = words[last.after];
  // Only cross a clause boundary indicated by actual words. A timer or
  // confidence score alone never turns an incomplete phrase into an action.
  const continued =
    !!following &&
    (joiner.test(following) ||
      /^(?:open|launch|usme|usmein|isme|ismein|uske|wahan|there|draft|compose|write|type|search|scroll|click|send|create|make|please)$/.test(
        following,
      ) ||
      !!destination(labels.get(following) || following) ||
      labels.has(words.slice(last.after, last.after + 2).join(" ")));
  // A negative sentence in dictated text is part of the draft. Explicit
  // stop words before dictation still revoke queued navigation.
  const instructions = words
    .join(" ")
    .split(
      /\b(?:type|dictate|likho|saying|that says|draft karo ki|draft this|write this)\b/,
    )[0];
  const refused = correction.test(instructions);
  return { steps, rest, continued, refused };
}
// A correction can replace queued work only after the entire utterance.
// Accept only a fresh, complete opening command, never arbitrary text.
function correctedDestination(text) {
  const words = romanize(text || "")
    .toLowerCase()
    .replace(/[,.!]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (
    /\b(?:write|draft|type|likho|dictate|send|message|cancel|stop|ruko)\b/.test(
      words,
    )
  )
    return;
  const match = /^(.+?) (?:actually|instead|no|nahi|nahin) (.+)$/.exec(words);
  if (!match) return;
  const before = parseNavigation(match[1]);
  const after = parseNavigation(match[2].replace(/ instead$/, ""));
  if (
    !before ||
    before.refused ||
    before.rest ||
    !after ||
    after.refused ||
    after.rest ||
    after.steps.length !== 1
  )
    return;
  return after;
}
function follows(a, b) {
  return a.every((s, i) => s.name === b[i]?.name);
}

class Navigation {
  constructor(run, signal) {
    this.run = run;
    this.signal = signal;
    this.started = [];
    this.pending = Promise.resolve();
    this.version = 0;
  }
  update(parsed, final = false) {
    if (this.signal.aborted || this.failed) return;
    const version = ++this.version;
    if (!parsed || parsed.refused || !follows(this.started, parsed.steps)) {
      if (this.started.length && (final || parsed?.refused))
        this.changed = true;
      return;
    }
    if (this.changed) return;
    const count = parsed.steps.length - (final || parsed.continued ? 0 : 1);
    if (count <= this.started.length) return;
    this.pending = this.pending
      .then(async () => {
        while (
          this.started.length < count &&
          !this.failed &&
          !this.signal.aborted &&
          this.version === version
        ) {
          const step = parsed.steps[this.started.length];
          // Claim before starting: no replay after a timeout or partial failure.
          this.started.push(step);
          await this.run(step, this.signal);
        }
      })
      .catch((error) => {
        this.failed = error.message || "Could not verify the opened window.";
      });
  }
}
module.exports = {
  Navigation,
  parseNavigation,
  destination,
  correctedDestination,
};
