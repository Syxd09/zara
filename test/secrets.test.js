const test = require("node:test");
const assert = require("node:assert/strict");
const { secretText, handoff } = require("../app/controls/secrets");

test("cards, Aadhaar and PAN are secrets whatever the request says", () => {
  assert.equal(secretText("4111 1111 1111 1111", ""), "card");
  assert.equal(secretText("4111-1111-1111-1111", "fill the form"), "card");
  assert.equal(secretText("2345 6789 0123", ""), "aadhaar");
  assert.equal(secretText("ABCDE1234F", ""), "pan");
  // Ordinary numbers are not.
  for (const text of ["9876543210", "2024-01-15", "4111 1111 1111 1112", "1234 5678 9012", "Order 12345"])
    assert.equal(secretText(text, ""), null, text);
});

test("a password or code the person dictated is theirs to type", () => {
  assert.equal(secretText("hunter22", "mera password hunter22 daal do"), "dictated");
  assert.equal(secretText("482913", "OTP 482913 bhar do"), "dictated");
  assert.equal(secretText("482913", "ओटीपी 482913 भर दो"), "dictated");
  // Words from a request that only mentions passwords are still fine to type.
  assert.equal(secretText("See you Friday", "password reset mail ka reply likho"), null);
  assert.equal(secretText("Riya", "Riya ko mail bhej do"), null);
});

test("the handover never carries the secret", () => {
  const error = handoff("dictated");
  assert.equal(error.blocked, "secret");
  assert.match(error.recover, /Aap bhar do/);
  assert.doesNotMatch(error.message + error.recover, /hunter|\d{4}/);
});

test("a dictated email body is typed, even if it mentions a PIN or password", () => {
  const request =
    "Riya ko email likho: mera pin code 110001 hai aur password reset ho gaya, kal milte hain";
  assert.equal(secretText("mera pin code 110001 hai aur password reset ho gaya, kal milte hain", request), null);
  assert.equal(secretText("Peter Pan is on Friday", "write: Peter Pan is on Friday"), null);
  // A dictated password is still the person's to type.
  assert.equal(secretText("hunter22", "ATM pin nahi, password hunter22 daal do"), "dictated");
});
