const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const { compileFunction } = require("node:vm");
const { createRequire } = require("node:module");
const { Answer, spokenAnswer } = require("../app/controls/answer");
const {
  emailRequest,
  sameDraft,
  verified,
  confirmationMs,
} = require("../app/controls/email");
const { question } = require("../app/controls/question");

const words = { email: true, yes: "Send", no: "Cancel" };
const email = {
  sender: "me@example.com",
  recipients: ["riya@example.com"],
  subject: "Weekend",
  identity: "a".repeat(64),
  window: "b".repeat(64),
  fingerprint: "c".repeat(64),
  control: { name: "Send", role: "button", id: "d".repeat(64) },
};
const proposal = { step: { action: "click" }, kind: "send", email };
const tr = (t) => t;

test("a fresh, complete send instruction is required for each voice preview", () => {
  for (const t of [
    "send this email",
    "Send the email.",
    "Mail bhej do",
    "please send email",
  ])
    assert.equal(emailRequest(t), true, t);
  for (const t of [
    "haan, bhej do",
    "send it",
    "\u0939\u093e\u0902 \u092d\u0947\u091c \u0926\u094b\u0964",
  ]) {
    assert.equal(emailRequest(t), false);
    assert.equal(spokenAnswer(t, words), true);
  }
  for (const t of [
    "Allow",
    "yes",
    "haan",
    "ruko",
    "don't send",
    "send this email, wait",
    "send the email?",
    "send the email send the email",
    "send it to Riya",
    "bhej do mat bhejna",
    "edit the email",
  ]) {
    assert.equal(emailRequest(t), false, t);
    assert.equal(spokenAnswer(t, words), false, t);
  }
  assert.equal(
    spokenAnswer("send the email", { yes: "Allow", no: "Cancel" }),
    null,
  );
});

test("the preview is specific to voice-enabled email and shows the full address", () => {
  const card = question(proposal, tr, { voice: true });
  assert.match(card.details, /me@example\.com/);
  assert.match(card.details, /riya@example\.com/);
  assert.match(card.details, /Weekend/);
  assert.match(card.how, /15 seconds/);
  for (const hand of [false, true]) {
    const fallback = question({ ...proposal, hand }, tr, { voice: hand });
    assert.equal(fallback.spoken, false);
    assert.doesNotMatch(fallback.how, /bhej do/);
  }
});
test("every part of the verified draft is bound to the confirmation", () => {
  assert.equal(sameDraft(email, { ...email }), true);
  for (const changes of [
    { sender: "new@example.com" },
    { subject: "Changed" },
    { recipients: ["other@example.com"] },
    { recipients: [...email.recipients, "extra@example.com"] },
    { window: "e".repeat(64) },
    { identity: "e".repeat(64) },
    { fingerprint: "e".repeat(64) },
    { control: { ...email.control, id: "e".repeat(64) } },
  ]) {
    assert.equal(sameDraft(email, { ...email, ...changes }), false);
  }
  for (const changes of [
    { recipients: [] },
    { recipients: ["Riya"] },
    { subject: "a\u202eb" },
    { control: { ...email.control, name: undefined } },
  ])
    assert.equal(verified({ ...email, ...changes }), false);
});

function recording(transcribe) {
  const results = [];
  const listener = new Answer({
    words,
    rate: 16000,
    transcribe,
    answer: (yes) => results.push(yes),
  });
  function feed(loud, quiet) {
    for (let n = 0; n < loud + quiet; n++)
      listener.audio(Buffer.alloc(640, n < loud ? 20 : 0));
  }
  return { results, feed, listener };
}
test("audio continuing from the request cannot confirm, a separate answer can", async () => {
  const { feed, results, listener } = recording(async () => "haan, bhej do");
  feed(25, 42);
  await new Promise(setImmediate);
  assert.deepEqual(results, []);
  feed(20, 37);
  await new Promise(setImmediate);
  assert.deepEqual(results, []);
  feed(0, 1);
  await new Promise(setImmediate);
  assert.deepEqual(results, [true]);
  listener.close();
});
test("speech during decoding cancels the previous confirmation", async () => {
  let finish;
  const { feed, results } = recording(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  feed(0, 10);
  feed(20, 40);
  feed(10, 40);
  finish("send the email");
  await new Promise(setImmediate);
  assert.deepEqual(results, [false]);
});
test("an unavailable recognizer leaves the buttons usable", async () => {
  const { feed, results, listener } = recording(async () => {
    throw Error("unavailable");
  });
  feed(0, 10);
  feed(20, 40);
  await new Promise(setImmediate);
  assert.deepEqual(results, []);
  listener.close();
});

// Run the real review lifecycle with an in-memory Electron panel and clock.
function preview() {
  const ipcMain = new EventEmitter();
  const sender = new EventEmitter();
  sender.mainFrame = {};
  sender.send = sender.setWindowOpenHandler = () => {};
  class Panel extends EventEmitter {
    webContents = sender;
    isDestroyed() {
      return false;
    }
    setContentProtection() {}
    setAlwaysOnTop() {}
    setVisibleOnAllWorkspaces() {}
    setBounds() {}
    getBounds() {
      return {};
    }
    showInactive() {}
    destroy() {}
    async loadFile() {}
  }
  const module = {};
  const filename = require.resolve("../app/controls/review");
  const load = createRequire(filename);
  let now = 100,
    timer,
    heard,
    closed = 0;
  compileFunction(readFileSync(filename, "utf8"), [
    "require",
    "module",
    "__dirname",
    "performance",
    "setTimeout",
    "clearTimeout",
  ])(
    (name) =>
      name === "electron" ? { BrowserWindow: Panel, ipcMain } : load(name),
    module,
    __dirname,
    { now: () => now },
    (fn, delay) => (timer = { fn, delay }),
    () => {
      timer = null;
    },
  );
  const controller = new AbortController();
  const result = module.exports.approve(
    { ...proposal, signal: controller.signal },
    tr,
    {
      display: { workArea: { x: 0, y: 0, width: 800, height: 600 } },
      globalKeys: false,
      listen: (options) => {
        heard = options;
        return {
          close() {
            closed++;
          },
        };
      },
    },
  );
  const event = { sender, senderFrame: sender.mainFrame };
  assert.equal(heard, undefined);
  ipcMain.emit("opensky:painted", event, 230);
  assert.equal(heard.words.email, true);
  assert.equal(timer.delay, 15000);
  heard.answer(true);
  assert.equal(closed, 0);
  ipcMain.emit("opensky:read", event);
  return {
    result,
    heard,
    controller,
    expire: () => timer.fn(),
    advance: (ms) => {
      now += ms;
    },
    closed: () => closed,
  };
}
test("a preview is single-use and expires exactly 15 seconds after it appeared", async () => {
  for (const end of ["allow", "deadline", "timeout", "cancel", "abort"]) {
    const card = preview();
    card.advance(end === "deadline" ? confirmationMs : confirmationMs - 1);
    if (end === "timeout") card.expire();
    if (end === "cancel") card.heard.answer(false);
    if (end === "abort") card.controller.abort();
    card.heard.answer(true);
    card.heard.answer(true);
    assert.equal(await card.result, end === "allow", end);
    assert.equal(card.closed(), 1);
  }
});
