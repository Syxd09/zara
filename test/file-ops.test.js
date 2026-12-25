const test = require("node:test");
const assert = require("node:assert/strict");
const { parseRenameCommand, executeRename, validItemName } = require("../app/file-ops");

test("parses natural Windows rename requests including Hinglish", () => {
  const a = parseRenameCommand(
    "go to files then d drive and change an folder name called vervix to vervix.com",
    "win32",
  );
  assert.equal(a.dir, "D:\\");
  assert.equal(a.oldName, "vervix");
  assert.equal(a.newName, "vervix.com");
  assert.equal(a.from, "D:\\vervix");
  assert.equal(a.to, "D:\\vervix.com");
  assert.equal(a.openAfter, true);

  const b = parseRenameCommand(
    "d drive mein vervix folder ka naam vervix.com kar do",
    "win32",
  );
  assert.equal(b.dir, "D:\\");
  assert.equal(b.oldName, "vervix");
  assert.equal(b.newName, "vervix.com");

  const c = parseRenameCommand("rename D:\\vervix to vervix.com", "win32");
  assert.equal(c.from, "D:\\vervix");
  assert.equal(c.to, "D:\\vervix.com");

  const d = parseRenameCommand(
    "change the name of the folder vervix to vervix.com in d drive",
    "win32",
  );
  assert.equal(d.from, "D:\\vervix");
  assert.equal(d.to, "D:\\vervix.com");

  const e = parseRenameCommand(
    "in d drive rename vervix folder to vervix dot com",
    "win32",
  );
  assert.equal(e.from, "D:\\vervix");
  assert.equal(e.to, "D:\\vervix.com");

  const f = parseRenameCommand(
    "go to d drive in files and change an folder which is as vervix change it to vervix.com",
    "win32",
  );
  assert.equal(f.from, "D:\\vervix");
  assert.equal(f.to, "D:\\vervix.com");
});

test("rejects unsafe, protected, traversal, and invalid rename targets", () => {
  assert.equal(parseRenameCommand("rename C:\\Windows to WinOld", "win32"), null);
  assert.equal(parseRenameCommand("in d drive rename ..\\secret to safe", "win32"), null);
  assert.equal(parseRenameCommand("in d drive rename foo to CON", "win32"), null);
  assert.equal(validItemName("bad/name"), false);
  assert.equal(validItemName("trailing."), false);
  assert.equal(validItemName("vervix.com"), true);
});

test("executeRename renames safely and blocks overwriting existing target", () => {
  const existing = new Set(["D:\\vervix"]);
  const mockFs = {
    existsSync: (p) => existing.has(p),
    renameSync: (from, to) => {
      existing.delete(from);
      existing.add(to);
    },
  };
  const task = parseRenameCommand("in d drive rename vervix to vervix.com", "win32");
  assert.equal(
    executeRename(task, mockFs),
    'Renamed "vervix" to "vervix.com" in D:\\.',
  );
  assert.equal(existing.has("D:\\vervix.com"), true);

  existing.add("D:\\vervix");
  assert.throws(() => executeRename(task, mockFs), /already exists/);
  assert.throws(
    () => executeRename({ ...task, from: "D:\\missing" }, mockFs),
    /Could not find/,
  );
});
