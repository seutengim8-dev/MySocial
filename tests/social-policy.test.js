const assert = require("node:assert/strict");
const test = require("node:test");
const { areFriends, createInvites, friendshipBetween } = require("../lib/social-policy");

const friends = [
  { id: "f1", from: "a", to: "b", status: "accepted" },
  { id: "f2", from: "c", to: "d", status: "pending" },
  { id: "f3", from: "e", to: "f", status: "rejected" },
];

test("areFriends only accepts an accepted friendship in either direction", () => {
  assert.equal(areFriends(friends, "a", "b"), true);
  assert.equal(areFriends(friends, "b", "a"), true);
  assert.equal(areFriends(friends, "c", "d"), false);
  assert.equal(areFriends(friends, "e", "f"), false);
  assert.equal(areFriends(friends, "a", "c"), false);
});

test("friendship lookup ignores self friendships and malformed entries", () => {
  assert.equal(friendshipBetween(friends, "a", "a"), null);
  assert.equal(friendshipBetween([null, { from: "x" }], "x", "y"), null);
});

test("createInvites removes duplicates and stamps the inviter", () => {
  const invites = createInvites(["b", "b", "c"], "a", "2026-12-05T00:00:00.000Z");
  assert.deepEqual(invites, [
    { user: "b", invited_by: "a", created_at: "2026-12-05T00:00:00.000Z" },
    { user: "c", invited_by: "a", created_at: "2026-12-05T00:00:00.000Z" },
  ]);
});
