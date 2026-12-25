// Jiwa never types a secret itself. A password, OTP, PIN, card number,
// Aadhaar or PAN is the person's to enter: Jiwa hands the field over, waits,
// and carries on once it's filled. It never says the secret either.

// Words that say the request carries a secret. “pin” and “pan” alone are
// everyday words (a pin code, a frying pan), so they need company.
const secretWords =
  /(?<![\p{L}\p{N}])(?:password|passcode|passwd|pass ?word|otp|one[- ]time (?:password|code)|verification code|security code|cvv|cvc|card number|aadhaa?r|pan (?:card|number)|(?:atm|upi|card|bank|debit|credit|mpin) pin|pin number|mpin|पासवर्ड|ओटीपी|आधार|पैन (?:कार्ड|नंबर)|पिन नंबर)(?![\p{L}\p{N}])/iu;

function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

// Text that is a secret whatever the request says.
function looksSecret(text) {
  const compact = text.replace(/[\s-]/g, "");
  // A payment card: 13 to 19 digits that pass the card checksum.
  if (/^\d{13,19}$/.test(compact) && luhn(compact)) return "card";
  // Aadhaar: 12 digits, written whole or in groups of four.
  if (/^\d{4}[\s-]?\d{4}[\s-]?\d{4}$/.test(text.trim()) && !/^[01]/.test(compact))
    return "aadhaar";
  // PAN: five letters, four digits, one letter.
  if (/^[A-Z]{5}\d{4}[A-Z]$/i.test(text.trim())) return "pan";
  return null;
}

// Why typing this text would type a secret, or null. `request` is the
// person's own words: a password or code they dictated is still theirs to type.
function secretText(text, request) {
  if (typeof text !== "string" || !text.trim()) return null;
  const kind = looksSecret(text);
  if (kind) return kind;
  if (typeof request !== "string" || !secretWords.test(request)) return null;
  const typed = text.trim();
  // A dictated password or code is one word: a message or an email body
  // that happens to mention a password is not a secret.
  if (/\s/.test(typed) || typed.length < 3 || typed.length > 64) return null;
  if (request.includes(typed)) return "dictated";
  return null;
}

// The person sees one line. The model hears that Jiwa won't type it and
// must ask the person to, without repeating the secret.
function handoff(why) {
  return Object.assign(Error("This is yours to type: Jiwa never types passwords or codes."), {
    blocked: "secret",
    recover: `Jiwa did not type this: ${why === "field" ? "the focused field is a password field" : "it is a password, code or ID number"}, and Jiwa never types or says secrets. Do not type it another way and never repeat it. Ask the user in one short line, in their language, to type it themselves (for example “Aap bhar do”), then wait for them and continue the task after they say it's done.`,
  });
}

module.exports = { secretText, looksSecret, handoff };
