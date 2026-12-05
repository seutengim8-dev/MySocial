const assert = require("node:assert/strict");
const test = require("node:test");
const { ageOn, isAtLeast14, parseBirthDate } = require("../lib/age");

const NOW = new Date("2026-12-05T12:00:00Z");

test("ageOn counts the birthday as a full year", () => {
  assert.equal(ageOn("2012-12-05", NOW), 14);
  assert.equal(ageOn("2012-12-06", NOW), 13);
  assert.equal(ageOn("2012-12-04", NOW), 14);
});

test("ageOn rejects impossible or future dates", () => {
  assert.equal(ageOn("2012-02-30", NOW), null);
  assert.equal(ageOn("2027-01-01", NOW), null);
  assert.equal(ageOn("12/05/2012", NOW), null);
  assert.equal(parseBirthDate("1899-12-31"), null);
});

test("isAtLeast14 requires a real date between 14 and 120 years old", () => {
  assert.equal(isAtLeast14("2012-12-05", NOW), true);
  assert.equal(isAtLeast14("2012-12-06", NOW), false);
  assert.equal(isAtLeast14("1800-01-01", NOW), false);
  assert.equal(isAtLeast14("nope", NOW), false);
});
