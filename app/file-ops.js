const fs = require("node:fs");
const path = require("node:path");

const INVALID_NAME = /[<>:"/\\|?*\x00-\x1f]/;
const RESERVED = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i;
const PROTECTED = new Set([
  "windows",
  "program files",
  "program files (x86)",
  "programdata",
  "users",
  "system32",
  "syswow64",
  "recovery",
  "$recycle.bin",
  "system volume information",
]);

function cleanName(raw) {
  return String(raw || "")
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’.,!?।]+$/g, "")
    .replace(/\s+dot\s+/gi, ".")
    .replace(/\s+in\s+[a-zA-Z]\s*(?::\\?|drive)\s*$/i, "")
    .replace(/\s+(?:folder|file|item)$/i, "")
    .replace(/^(?:of\s+)?(?:the\s+)?(?:a\s+|an\s+)?(?:folder|file|item)(?:\s+(?:name|called|named))*\s+/i, "")
    .replace(/^(?:name\s+(?:of\s+)?(?:the\s+)?(?:folder|file|item)\s+)/i, "")
    .trim();
}

function validItemName(name) {
  return (
    !!name &&
    name.length <= 200 &&
    name !== "." &&
    name !== ".." &&
    !INVALID_NAME.test(name) &&
    !RESERVED.test(name) &&
    !name.endsWith(" ") &&
    !name.endsWith(".")
  );
}

// Parse natural English / Hinglish rename commands such as:
// - "go to files then d drive and change folder name called vervix to vervix.com"
// - "in d drive rename vervix to vervix.com"
// - "d drive mein vervix folder ka naam vervix.com kar do"
// - "rename D:\vervix to vervix.com"
function parseRenameCommand(input, platform = process.platform) {
  if (platform !== "win32" || typeof input !== "string") return null;
  const text = input
    .trim()
    .replace(/^(?:(?:hey )?zara|please|bhai|now)[, ]+/i, "")
    .replace(/\s+/g, " ");
  if (!text || text.length > 320) return null;

  // Explicit full path: "rename D:\vervix to vervix.com"
  const full =
    /^(?:rename|change(?: the name of)?)\s+(?:the\s+)?(?:folder|file|item)?\s*["']?([a-zA-Z]:\\[^"'<>|?*]+?)["']?\s+(?:to|as|into)\s+["']?([^"'<>|?*]+?)["']?[.!?।]?$/i.exec(
      text,
    );
  if (full) {
    const from = path.win32.resolve(full[1].trim());
    const dir = path.win32.dirname(from);
    const oldName = path.win32.basename(from);
    const newName = cleanName(full[2]);
    if (
      !oldName ||
      dir === from ||
      !validItemName(oldName) ||
      !validItemName(newName) ||
      PROTECTED.has(oldName.toLowerCase())
    )
      return null;
    return {
      kind: "rename",
      dir,
      from,
      to: path.win32.join(dir, newName),
      oldName,
      newName,
      openAfter: false,
    };
  }

  // Drive mention anywhere before the rename phrase
  const driveMatch = /\b([a-zA-Z])\s*(?::\\?|drive)\b/i.exec(text);
  if (!driveMatch) return null;
  const drive = driveMatch[1].toUpperCase() + ":\\";
  const openAfter = /\b(?:open|go to)\s+(?:the\s+)?(?:files|file explorer|explorer)\b/i.test(
    text,
  );

  // English patterns (match the last rename/change clause when phrased twice)
  const en =
    /.*\b(?:rename|change)(?:\s+(?:a|an|the))?(?:\s+folder|\s+file|\s+item)?(?:\s+name)?(?:\s+(?:called|named))?\s+["']?([^\s"'][^"']*?)["']?\s+(?:to|as|into)\s+["']?([^\s"'][^"']*?)["']?[.!?।]?$/i.exec(
      text,
    );
  // Hinglish patterns: "vervix folder ka naam vervix.com kar do"
  const hi =
    /["']?([^\s"']+)["']?\s+(?:folder|file)\s+ka\s+(?:naam|name)\s+["']?([^\s"']+)["']?\s+(?:kar do|kar de|rakh do|rakh de|karo|change kar do|change karo)[.!?।]?$/i.exec(
      text,
    );
  const m = en || hi;
  if (!m) return null;

  let oldName = cleanName(m[1]).replace(/^(?:folder|file|item)\s+/i, "");
  const newName = cleanName(m[2]);
  if (/^(?:it|this|that|the\s+folder|the\s+file)$/i.test(oldName)) {
    const ref =
      /(?:folder|file|item)(?:\s+name)?(?:\s+(?:which\s+is|that\s+is|is))?(?:\s+(?:called|named|as))?\s+["']?([^\s"'.,!?]+)["']?/i.exec(
        text,
      );
    if (ref) oldName = cleanName(ref[1]);
  }
  if (
    !validItemName(oldName) ||
    !validItemName(newName) ||
    oldName.toLowerCase() === newName.toLowerCase() ||
    PROTECTED.has(oldName.toLowerCase())
  )
    return null;

  return {
    kind: "rename",
    dir: drive,
    from: path.win32.join(drive, oldName),
    to: path.win32.join(drive, newName),
    oldName,
    newName,
    openAfter,
  };
}

function executeRename(task, fsImpl = fs) {
  if (!task || task.kind !== "rename") throw Error("Invalid rename task.");
  if (!fsImpl.existsSync(task.from)) {
    throw Error(`Could not find "${task.oldName}" in ${task.dir}.`);
  }
  if (fsImpl.existsSync(task.to)) {
    throw Error(`"${task.newName}" already exists in ${task.dir}.`);
  }
  fsImpl.renameSync(task.from, task.to);
  return `Renamed "${task.oldName}" to "${task.newName}" in ${task.dir}.`;
}

module.exports = { parseRenameCommand, executeRename, validItemName };
