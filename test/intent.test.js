const test = require("node:test");
const assert = require("node:assert/strict");
const { scope } = require("../app/intent");

const reads = (text, kind) => scope(text).allows(kind);

test("no request means nothing to go by, not permission", () => {
  for (const text of ["", "   ", null, undefined, 5]) assert.equal(scope(text), null);
});

test("editing a draft never allows sending", () => {
  for (const text of [
    "is draft mein ye line change karo",
    "इस ड्राफ्ट में ये लाइन बदलो",
    "Change the subject line",
    "draft mein Riya ka naam theek karo",
    "is mail ka tone thoda polite kar do",
    "spelling check karo",
  ])
    assert.equal(reads(text, "send"), "no", text);
});

test("asking to send allows sending, in English, Hinglish and Hindi", () => {
  for (const text of [
    "send it",
    "Riya ko mail bhej do",
    "bhej na yaar",
    "bhejo",
    "भेज दो",
    "ईमेल भेजो",
    "reply kar do",
    "mail kar do Rahul ko",
    "forward this to the team",
    "WhatsApp kar do mummy ko",
    "जवाब दे दो",
  ])
    assert.equal(reads(text, "send"), "yes", text);
});

test("saying not to send refuses it, before or after the verb", () => {
  for (const text of [
    "mat bhejna",
    "bhejna mat",
    "abhi mat bhejo",
    "send mat karna",
    "send nahi karna",
    "don't send it yet",
    "do not send",
    "write it without sending",
    "मत भेजना",
    "भेजना नहीं है",
  ])
    assert.equal(reads(text, "send"), "refused", text);
});

test("each kind of lasting action needs its own words", () => {
  assert.equal(reads("Amazon pe ye kharid lo", "pay"), "yes");
  assert.equal(reads("पेमेंट कर दो", "pay"), "yes");
  assert.equal(reads("pement kar do", "pay"), "yes");
  assert.equal(reads("price check karo", "pay"), "no");
  assert.equal(reads("purane mails hata do", "delete"), "yes");
  assert.equal(reads("इसे हटा दो", "delete"), "yes");
  assert.equal(reads("mails dikhao", "delete"), "no");
  assert.equal(reads("isko delete mat karna", "delete"), "refused");
  assert.equal(reads("अनुमति दो", "grant"), "yes");
  assert.equal(reads("allow camera", "grant"), "yes");
  assert.equal(reads("rm -rf build chalao", "run"), "yes");
  // Sending is not deleting, paying or uploading.
  for (const kind of ["pay", "delete", "upload", "grant"])
    assert.equal(reads("Riya ko mail bhej do", kind), "no", kind);
});

test("sending a file allows the upload it needs", () => {
  assert.equal(reads("ye PDF Riya ko bhej do", "upload"), "yes");
  assert.equal(reads("screenshot mail kar do", "upload"), "yes");
  assert.equal(reads("file attach karo", "upload"), "yes");
  assert.equal(reads("Riya ko mail bhej do", "upload"), "no");
  assert.equal(reads("PDF bhejo par upload mat karna", "upload"), "refused");
});

test("the last thing said wins, and a comma ends a “no”", () => {
  assert.equal(reads("draft likho, mat bhejna. nahi nahi, bhej do", "send"), "yes");
  assert.equal(reads("मत भेजना, अच्छा भेज दो", "send"), "yes");
  assert.equal(reads("bhej do... nahi ruko, mat bhejna", "send"), "refused");
  assert.equal(reads("send it. actually, don't send it", "send"), "refused");
  assert.equal(reads("don't send it yet. ok now send it", "send"), "yes");
});
