const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { setImmediate: flush } = require("node:timers/promises");
const { parseNavigation } = require("../app/live-navigation");
const { LiveSpeech } = require("../app/live-speech");
const { Gemini } = require("../app/gemini");
const { defaults } = require("../app/providers");
const phrase = "Chrome kholo, Gmail kholo aur usmein draft karo";
const call = (id, step) => ({ id, name: "desktop", args: { steps: [step] } });
function session(t, overrides = {}) {
  const launched = [],
    actions = [],
    done = [],
    packets = [];
  const bot = new Gemini("test", {
    provider: "gemini",
    model: defaults.gemini,
    arm() {},
    cancel() {},
    status() {},
    activeTarget: () => 1,
    canNavigate: () => true,
    navigateEarly: async (s) => {
      launched.push(s.name);
    },
    act: async (steps) => {
      actions.push(steps);
      return "Executed";
    },
    done: (s) => done.push(s),
    ...overrides,
  });
  bot.ready = bot.streaming = true;
  bot.screen = {
    previous: "data:image/jpeg;base64,AAAA",
    update: async () => "BBBB",
    close() {},
  };
  bot.send = (m) => packets.push(m);
  const say = async (transcript) => {
    await bot.receive({ spoken: true, transcript });
    await flush();
  };
  t.after(() => bot.close());
  return { bot, say, launched, actions, done, packets };
}
test("leading known instructions only, keeping the original remainder", () => {
  const p = parseNavigation(phrase);
  assert.deepEqual(
    p.steps.map((s) => s.name),
    ["chrome", "gmail"],
  );
  assert.equal(p.rest, "aur usmein draft karo");
  for (const s of [
    "JiWa, Chrome khol do Gmail kholo aur draft karo",
    "Open Chrome then open Gmail and draft an email",
    "Chrome kholo aur usme Gmail kholo phir draft karo",
    "\u0915\u094d\u0930\u094b\u092e \u0916\u094b\u0932\u094b \u091c\u0940\u092e\u0947\u0932 \u0916\u094b\u0932\u094b \u0914\u0930 draft karo",
  ]) {
    assert.deepEqual(
      parseNavigation(s).steps.map((x) => x.name),
      ["chrome", "gmail"],
    );
  }
  for (const s of [
    "write open Chrome and send it",
    "tell him Chrome kholo",
    "Chrome",
    "Gmail",
    "open gmail.com and send",
    "open chrome://settings",
    "'open chrome'",
    "open terminal and run",
    "Riya ko send karo",
    "mat kholo",
    "click send",
    "pay now",
    "draft an email",
  ]) {
    assert.equal(parseNavigation(s), undefined, s);
  }
});
test("Chrome and Gmail both start while speaking, stale model proposal is replaced with a fresh observation and remaining task", async (t) => {
  const { bot, say, launched, actions, packets } = session(t);
  await bot.receive({ started: true });
  await say("Chrome");
  await say("kholo");
  assert.deepEqual(launched, []);
  await say(", Gmail");
  assert.deepEqual(launched, ["chrome"]);
  await bot.receive({
    calls: [call("stale", { action: "open", text: "chrome" })],
  });
  await say(" kholo aur");
  assert.deepEqual(launched, ["chrome", "gmail"]);
  await say(" usmein draft karo");
  await say(phrase);
  assert.deepEqual(actions, []);
  await bot.receive({ ended: true, spoken: true });
  assert.deepEqual(launched, ["chrome", "gmail"]);
  assert.deepEqual(actions, []);
  const answer = packets.at(-1).toolResponse.functionResponses[0];
  assert.match(answer.response.output, /aur usmein draft karo/);
  assert.equal(answer.parts[0].inlineData.data, "BBBB");
  await bot.receive({
    calls: [
      call("tail", { action: "click", x: 111, y: 222, target: "Compose" }),
    ],
  });
  assert.equal(actions[0][0].target, "Compose");
});
test("local recognizer gets a head start even with no provider text or activity marker", async (t) => {
  const { bot, say, launched, actions, done } = session(t);
  bot.localPrefix(parseNavigation("open chrome then"));
  await flush();
  assert.deepEqual(launched, ["chrome"]);
  await bot.receive({ started: true });
  bot.localPrefix(parseNavigation("open chrome then open gmail and"));
  await flush();
  assert.deepEqual(launched, ["chrome", "gmail"]);
  await say("open chrome then open gmail");
  await bot.receive({ spoken: true, ended: true });
  await bot.receive({ calls: [call("late", { action: "click", x: 1, y: 1 })] });
  assert.equal(done.length, 1);
  assert.deepEqual(launched, ["chrome", "gmail"]);
  assert.deepEqual(actions, []);
});
test("one full transcript with done continues from the exact unconsumed request", async (t) => {
  const { bot, launched, packets } = session(t);
  bot.localPrefix(parseNavigation("Chrome kholo Gmail"));
  await flush();
  await bot.receive({ spoken: true, transcript: phrase, done: true });
  assert.deepEqual(launched, ["chrome", "gmail"]);
  assert.match(JSON.stringify(packets.at(-1)), /usmein draft karo/);
});
test("a correction while Chrome starts drops queued Gmail, a barge-in drops the entire queue", async (t) => {
  for (const interrupt of [false, true]) {
    const gate = Promise.withResolvers();
    const calls = [];
    const { bot, say, actions } = session(t, {
      navigateEarly: async (s) => {
        calls.push(s.name);
        await gate.promise;
      },
    });
    await bot.receive({ started: true });
    await say(phrase);
    assert.deepEqual(calls, ["chrome"]);
    if (interrupt) await bot.receive({ interrupted: true });
    else await say(" nahi ruko");
    gate.resolve();
    await flush();
    if (!interrupt) await bot.receive({ spoken: true, ended: true });
    assert.deepEqual(calls, ["chrome"]);
    assert.deepEqual(actions, []);
  }
});
test("early navigation cannot run model actions or infer a Send approval", async (t) => {
  const { bot, say, actions, launched } = session(t);
  await bot.receive({ started: true });
  await say("open Chrome and send the email");
  await bot.receive({
    calls: [call("unsafe", { action: "click", target: "Send" })],
  });
  await say(" actually wait");
  await bot.receive({ spoken: true, ended: true });
  assert.deepEqual(launched, ["chrome"]);
  assert.deepEqual(actions, []);
});
test("an explicit replacement opens only after the correction is complete", async (t) => {
  const { bot, say, launched } = session(t);
  await say("Chrome kholo, Gmail kholo aur");
  await say(" nahi, Edge kholo");
  assert.ok(!launched.includes("edge"));
  await bot.receive({ spoken: true, ended: true });
  assert.ok(!launched.includes("edge"), "ambiguous correction must stop");
  const newer = session(t);
  await newer.say("Chrome kholo");
  newer.bot.ready = true;
  newer.bot.ws = { bufferedAmount: 0, readyState: 0, close() {} };
  for (let n = 0; n < 25; n++) newer.bot.audio(Buffer.alloc(640));
  await flush();
  assert.deepEqual(newer.launched, []);
  for (let n = 0; n < 12; n++) newer.bot.audio(Buffer.alloc(640, 20));
  await flush();
  assert.deepEqual(newer.launched, ["chrome"]);
  await newer.say(", nahi, Edge kholo");
  assert.deepEqual(newer.launched, ["chrome"]);
  await newer.bot.receive({ spoken: true, ended: true });
  assert.deepEqual(newer.launched, ["chrome", "edge"]);
});
test("a tab change during dictation stops the handoff", async (t) => {
  const { bot, say, actions, done, packets } = session(t, {
    navigateEarly: async () => async () => false,
  });
  await say(phrase);
  await bot.receive({
    spoken: true,
    ended: true,
    calls: [call("old", { action: "click", target: "Compose" })],
  });
  assert.match(done[0], /tab or window changed/);
  assert.deepEqual(actions, []);
  assert.doesNotMatch(JSON.stringify(packets), /draft karo/);
});
test("a cumulative update adding a comma does not replay the opening clause", async (t) => {
  const { bot, say, launched, packets } = session(t);
  await say("Chrome kholo");
  await say(phrase);
  await bot.receive({ done: true });
  assert.deepEqual(launched, ["chrome", "gmail"]);
  assert.match(JSON.stringify(packets.at(-1)), /usmein draft karo/);
});
test("an interrupted or failed launch never retries", async (t) => {
  const { bot, say, done, actions } = session(t, {
    navigateEarly: async () => {
      throw Error("Window changed");
    },
  });
  await say(phrase);
  await bot.receive({ ended: true, spoken: true });
  assert.deepEqual(done, ["Window changed"]);
  assert.deepEqual(actions, []);
});
test("ordinary single commands and stricter review modes never use early execution", async (t) => {
  for (const enabled of [false, true]) {
    const { say, launched } = session(t, { canNavigate: () => enabled });
    await say(enabled ? "Open Chrome" : phrase);
    assert.deepEqual(launched, []);
  }
});
test("the local stream needs consistent revisions, ignores stale generations and caps its backlog", () => {
  const worker = new EventEmitter();
  worker.postMessage = () => {};
  worker.unref = () => {};
  const heard = [];
  const local = new LiveSpeech(worker, (p) => heard.push(p));
  function ready(generation = local.generation) {
    worker.emit("message", { generation, texts: ["chrome kholo gmail", ""] });
  }
  ready();
  assert.equal(heard.length, 0);
  ready();
  assert.equal(heard.length, 1);
  const old = local.generation;
  local.reset();
  ready(old);
  ready(old);
  worker.emit("message", { ready: true });
  for (let i = 0; i < 110; i++) local.push(Buffer.alloc(640, 20));
  assert.equal(local.skip, true);
  ready(old);
  assert.equal(heard.length, 1);
  local.close();
});
