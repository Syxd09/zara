const test = require("node:test");
const assert = require("node:assert/strict");
const { expectation, verifyGoal } = require("../app/evidence");

const field = (id, x = 500, y = 300) => ({
  name: "Subject",
  role: "field",
  left: x - 50,
  top: y - 10,
  w: 100,
  h: 20,
  x,
  y,
  target: { window: "w1", control: { id } },
});
const guard = (focus, window = "front") => ({
  activeWindow: () => window,
  delay: async () => {},
  map: async () => [],
  access: { run: async (method) => (method === "focus" ? focus() : null) },
});
const signal = new AbortController().signal;

test("a click on a text field expects the cursor in that field", () => {
  const goal = expectation(
    { action: "click", x: 500, y: 300, target: "Subject" },
    null,
    [field("subject")],
  );
  assert.deepEqual(goal, { kind: "focus", id: "subject", window: "w1" });
});

test("the click counts when the cursor is in the clicked field", async () => {
  const goal = { kind: "focus", id: "subject", window: "w1" };
  const ok = await verifyGoal(
    goal,
    guard(() => ({ window: "w1", ids: ["inner", "subject"] })),
    "front",
    signal,
  );
  assert.equal(ok, true);
});

test("the cursor in another field does not confirm the click", async () => {
  const goal = { kind: "focus", id: "subject", window: "w1" };
  let reads = 0;
  const ok = await verifyGoal(
    goal,
    guard(() => {
      reads++;
      return { window: "w1", ids: ["to"] };
    }),
    "front",
    signal,
  );
  assert.equal(ok, false);
  assert.ok(reads >= 2, "waits for a slow field before giving up");
});

test("another window or no answer does not confirm the click", async () => {
  const goal = { kind: "focus", id: "subject", window: "w1" };
  assert.equal(
    await verifyGoal(
      goal,
      guard(() => ({ window: "w2", ids: ["subject"] })),
      "front",
      signal,
    ),
    false,
  );
  assert.equal(
    await verifyGoal(goal, guard(() => null), "front", signal),
    false,
  );
});

test("a click beside the field sets no focus goal", () => {
  assert.equal(
    expectation(
      { action: "click", x: 900, y: 700, target: "Subject" },
      null,
      [field("subject")],
    ),
    undefined,
  );
});
