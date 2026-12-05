"use strict";

function parseBirthDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  if (year < 1900 || date.getTime() > Date.now()) return null;
  return { year, month, day };
}

function ageOn(birthDate, now = new Date()) {
  const parts = parseBirthDate(birthDate);
  if (!parts) return null;
  let age = now.getUTCFullYear() - parts.year;
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  if (month < parts.month || (month === parts.month && day < parts.day)) age -= 1;
  return age >= 0 ? age : null;
}

function isAtLeast14(birthDate, now) {
  const age = ageOn(birthDate, now);
  return age !== null && age >= 14 && age <= 120;
}

module.exports = { parseBirthDate, ageOn, isAtLeast14 };
