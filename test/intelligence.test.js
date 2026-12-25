const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { AudioRing, Shadow } = require("../app/intelligence");
const { Guard } = require("../app/controls/guard");

test("20 ms blocks wrap in order, signal gaps, and reset on mute", () => {
  const audio = new AudioRing();
  for (let i = 0; i < 27; i++) audio.push(Buffer.alloc(640, i));
  const batch = audio.drain();
  assert.equal(batch.reset, true);
  assert.deepEqual(
    batch.blocks.map((b) => b[0]),
    Array.from({ length: 25 }, (_, i) => i + 2),
  );
  audio.push(Buffer.alloc(640));
  assert.equal(audio.drain().reset, false);
  audio.push(Buffer.alloc(640));
  audio.clear();
  assert.deepEqual(audio.drain(), { reset: true, blocks: [] });
});

test("a correction replaces pending work and suppresses stale worker replies", () => {
  const sent = [],
    seen = [];
  const worker = Object.assign(new EventEmitter(), {
    postMessage: (data) => sent.push(data),
    unref() {},
    terminate() {},
  });
  const shadow = new Shadow(worker, (result) => seen.push(result));
  const reply = (data) => worker.emit("message", data);
  reply({ ready: true });
  shadow.update("send it");
  shadow.update("wait");
  shadow.update("mat bhejna");
  assert.equal(sent.length, 1);
  reply({ revision: sent[0].revision });
  assert.equal(sent[1].text, "mat bhejna");
  assert.deepEqual(seen, []);
  reply({ revision: sent[1].revision });
  assert.equal(seen.length, 1);
  shadow.update("hello");
  shadow.close();
  reply({ revision: sent[2].revision });
  assert.equal(seen.length, 1);
});

test("a Windows field verifies immediately, with no image polling or blind fallback", async () => {
  for (const focused of [true, false]) {
    const events = [];
    const guard = new Guard({
      read: async () => {
        events.push("frame");
        return "changed";
      },
      activeWindow: () => "w1",
      access: {
        close() {},
        run: async (method) => {
          events.push(method);
          return { window: "w1", ids: [focused ? "subject" : "to"] };
        },
      },
      delay: async (ms) => events.push(ms),
      patchMatches: () => false,
    });
    guard.observation = {
      window: "w1",
      frame: "before",
      map: [
        {
          role: "field",
          name: "Subject",
          left: 400,
          top: 200,
          w: 200,
          h: 100,
          target: { window: "w1", control: { id: "subject" } },
        },
      ],
    };
    await guard.after(
      { action: "click", target: "Subject", x: 500, y: 250 },
      true,
    );
    assert.equal(guard.unverifiedClick, !focused);
    assert.equal(events[0], "focus");
    if (focused) assert.deepEqual(events, ["focus", "frame"]);
  }
});
