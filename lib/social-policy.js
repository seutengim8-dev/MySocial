"use strict";

function friendshipBetween(friendships, a, b) {
  if (!a || !b || a === b) return null;
  return (friendships || []).find((f) =>
    f && ((f.from === a && f.to === b) || (f.from === b && f.to === a))
  ) || null;
}

function areFriends(friendships, a, b) {
  const f = friendshipBetween(friendships, a, b);
  return !!f && f.status === "accepted";
}

function pendingInvite(group, userId) {
  return (group && Array.isArray(group.invites) ? group.invites : [])
    .find((i) => i && i.user === userId) || null;
}

function createInvites(userIds, invitedBy, createdAt) {
  return [...new Set(userIds)].map((user) => ({ user, invited_by: invitedBy, created_at: createdAt }));
}

module.exports = { friendshipBetween, areFriends, pendingInvite, createInvites };
