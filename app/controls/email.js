const { romanize } = require("../hinglish");

const confirmationMs = 15000;
const address = /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const token = /^[0-9a-f]{64}$/;
function phrase(text) {
  return romanize(String(text || "").normalize("NFKC"))
    .toLowerCase()
    .trim()
    .replace(/[.!]+$/, "")
    .replace(/[, ]+/g, " ");
}
// These match whole utterances only. No subjects, instructions or names can
// be added by a second utterance. A correction cancels this proposal.
function emailRequest(text) {
  return /^(?:(?:zara|please) )?(?:send (?:this |the |that )?(?:email|e-mail|mail)|(?:ye |yeh |is )?(?:email|e-mail|mail) (?:ko )?bhej (?:do|de|dena)|(?:email|mail) bhejo)(?: please)?$/.test(
    phrase(text),
  );
}
function emailAnswer(text) {
  return (
    emailRequest(text) ||
    /^(?:(?:haan|han|ha|yes) )?(?:bhej do|bhejo|send it)$/.test(phrase(text))
  );
}

function verified(draft) {
  return !!(
    draft &&
    token.test(draft.window) &&
    token.test(draft.identity) &&
    token.test(draft.fingerprint) &&
    token.test(draft.control?.id) &&
    draft.control.role === "button" &&
    typeof draft.control.name === "string" &&
    /^Send(?: \((?:Ctrl-Enter|Ctrl\+Enter)\))?$/.test(
      draft.control.name.replace(/[\u202a\u202c]/g, ""),
    ) &&
    address.test(draft.sender) &&
    Array.isArray(draft.recipients) &&
    draft.recipients.length > 0 &&
    draft.recipients.every((x) => address.test(x)) &&
    typeof draft.subject === "string" &&
    draft.subject.length < 300 &&
    !/[\p{Cc}\p{Cf}]/u.test(draft.subject)
  );
}
function sameDraft(a, b) {
  return (
    verified(a) &&
    verified(b) &&
    ["window", "identity", "fingerprint", "sender", "subject"].every(
      (k) => a[k] === b[k],
    ) &&
    ["id", "name", "x", "y", "width", "height"].every(
      (k) => a.control[k] === b.control[k],
    ) &&
    a.recipients.length === b.recipients.length &&
    a.recipients.every((r, i) => r === b.recipients[i])
  );
}

// Only opaque IDs are retained across utterances. Claim before posting the
// click so a lost acknowledgement cannot authorize a second send.
class SentDrafts {
  constructor() {
    this.used = new Set();
  }
  has(draft) {
    return this.used.has(draft.identity) || this.used.has(draft.fingerprint);
  }
  claim(draft) {
    if (!verified(draft) || this.has(draft))
      throw Error(
        "This draft may already have been sent. Check Sent before trying again.",
      );
    this.used.add(draft.identity);
    this.used.add(draft.fingerprint);
    while (this.used.size > 128)
      this.used.delete(this.used.values().next().value);
  }
}
module.exports = {
  emailRequest,
  emailAnswer,
  verified,
  sameDraft,
  SentDrafts,
  confirmationMs,
};
