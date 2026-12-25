// Actions that can't be taken back. Each always asks, in every review mode,
// hands-free included, and only runs when the person's own request asked for
// it (see ../intent.js). Everything else stays as the review mode says, so
// routine steps keep running without a question.
const consequential = ["send", "pay", "delete", "upload", "grant", "run"];

// Terminal commands that delete for good, rewrite history, give away control
// of the computer or publish. Other commands are routine.
const destructive = new RegExp(
  [
    // Deleting from a terminal skips the Trash, so any of these counts.
    String.raw`(?:^|[;&|(]\s*)(?:rm|rmdir|rd|del|erase|unlink|shred)\s+\S`,
    String.raw`\bremove-item\b|(?:^|[;&|(]\s*)ri\s+\S`,
    String.raw`\bformat(?:\.com)?\s+[a-z]:`,
    String.raw`\bformat-volume\b|\bclear-disk\b|\bdiskpart\b|\bmkfs(?:\.\w+)?\b`,
    String.raw`\bdd\s+.*\bof=/dev/`,
    String.raw`>\s*/dev/(?:sd|nvme|disk)`,
    String.raw`\bgit\s+push\b.*\s(?:-f|--force(?:-with-lease)?)\b`,
    String.raw`\bgit\s+reset\s+--hard\b`,
    String.raw`\bgit\s+clean\s+-\w*f`,
    String.raw`\bgit\s+branch\s+-D\b`,
    String.raw`\bgit\s+(?:checkout|restore)\s+(?:--\s+)?\.(?:\s|$)`,
    String.raw`\b(?:drop|truncate)\s+(?:database|table|schema)\b`,
    String.raw`\b(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b.*\|\s*(?:sudo\s+)?(?:sh|bash|zsh|iex|invoke-expression|python3?)\b`,
    String.raw`\b(?:iex|invoke-expression)\b`,
    String.raw`^\s*sudo\b|[;&|]\s*sudo\b`,
    String.raw`\bch(?:mod|own)\s+-\w*R`,
    String.raw`\b(?:shutdown|reboot|halt|poweroff|stop-computer|restart-computer)\b`,
    String.raw`\breg(?:\.exe)?\s+delete\b|\bbcdedit\b|\bcipher\s+/w\b`,
    String.raw`\b(?:npm|yarn|pnpm|cargo|gem|twine)\s+publish\b`,
    String.raw`\bkubectl\s+delete\b|\bterraform\s+destroy\b|\bdocker\s+(?:system\s+prune|rm\s+-f|rmi\s+-f|volume\s+rm)\b`,
  ].join("|"),
  "i",
);
function destructiveCommand(line) {
  return typeof line === "string" && destructive.test(line);
}

// What this step would do that can't be taken back, or null. `kind` is what
// cost() found from the control, the app and the key; `step.effect` is what
// the model declared. Either one is enough to count. `command` is the line a
// Return in a terminal would run, when Jiwa typed it.
function consequence(step, kind, { command } = {}) {
  if (step.action === "attach_file") return "upload";
  const found = [kind, step.effect];
  if (found.includes("pay")) return "pay";
  if (found.includes("delete")) return "delete";
  if (found.includes("run")) {
    const line = command ?? (step.action === "type" ? step.text : "");
    if (destructiveCommand(line)) return "run";
  }
  if (found.includes("send")) return "send";
  if (found.includes("agree")) return "grant";
  return null;
}

// Deletes that skip the Trash or Bin, or clear everything at once.
const forever =
  /forever|permanent|empty (?:the )?(?:trash|bin|recycle bin)|(?:delete|clear|remove) (?:all|everything)|wipe|destroy|हमेशा के लिए|स्थायी|永久|영구/i;
function permanent(step, item) {
  if (step.action === "press") return /(?:^|\+)shift\+delete$|^shift\+delete$/i.test(step.text || "");
  return forever.test(item?.name || "") || forever.test(step.target || "");
}

// "go" when the request asked for it and a question would only get in the
// way: hands-free, for a delete that goes to the Trash or Bin. "ask" for
// everything else that was asked for, or when there is no request to go by
// (a saved workflow, which always asks). "block" when it wasn't asked for,
// or was refused. A block holds for the whole request: retries and other
// routes land here too.
function decide(lasting, scope, { handsFree = false, step, item } = {}) {
  if (!lasting) return { decision: "allow" };
  if (!scope) return { decision: "ask" };
  const answer = scope.allows(lasting);
  if (answer !== "yes") return { decision: "block", why: answer };
  if (handsFree && lasting === "delete" && !(step && permanent(step, item)))
    return { decision: "go" };
  return { decision: "ask" };
}

const verbs = {
  send: "send",
  pay: "pay or buy",
  delete: "delete",
  upload: "upload",
  grant: "give permission",
  run: "run that command",
};
// The person sees one short line. The model hears why, and that it must not
// look for another way.
function blocked(lasting, why) {
  const verb = verbs[lasting];
  const refused = why === "refused";
  return Object.assign(
    Error(
      refused
        ? `Didn’t ${verb}: you said not to.`
        : `Didn’t ${verb}: you didn’t ask to.`,
    ),
    {
      blocked: lasting,
      recover: `Jiwa blocked this step and nothing was done: it would ${verb}, and the user ${refused ? "said not to" : "did not ask to"} in this request. Do not try to ${verb} another way for this request, and skip any remaining step that would. Tell the user in one short line, in their language, that you did not ${verb} yet, and that they can say so if they want it. This block is only for this request: as soon as the user asks you to ${verb}, do it right away, without asking again.`,
    },
  );
}

module.exports = {
  permanent,
  consequential,
  consequence,
  decide,
  blocked,
  destructiveCommand,
};
