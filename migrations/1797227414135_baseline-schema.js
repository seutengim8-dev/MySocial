"use strict";

/*
 * Baseline: db.js의 ensureSchema()가 만들어 온 현재 스키마를 그대로 옮긴 것.
 *
 * - 모든 문장이 IF NOT EXISTS라서, 이미 테이블이 있는 운영 DB에 migrate:up을 실행해도
 *   스키마/데이터가 바뀌지 않고 "이미 적용됨"으로만 기록된다.
 * - mysocial_sessions(connect-pg-simple), mysocial_otp_attempts(라이브러리 lazy 생성)는
 *   각 라이브러리가 관리하므로 여기서는 다루지 않는다.
 */

exports.up = (pgm) => {
  pgm.sql(`
CREATE TABLE IF NOT EXISTS ms_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());

CREATE TABLE IF NOT EXISTS "ms_users" (
  "id" TEXT, "email" TEXT, "password_hash" TEXT, "display_name" TEXT, "role" TEXT,
  "suspended" BOOLEAN NOT NULL DEFAULT false, "email_verified" BOOLEAN NOT NULL DEFAULT false,
  "admin_granted_by" TEXT, "terms_version" TEXT, "terms_agreed_at" TIMESTAMPTZ, "created_at" TIMESTAMPTZ,
  "profile" JSONB, "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_messages" (
  "id" TEXT, "from_user" TEXT, "to_user" TEXT, "content" TEXT, "file" JSONB, "reactions" JSONB,
  "created_at" TIMESTAMPTZ, "read_at" TIMESTAMPTZ, "edited_at" TIMESTAMPTZ, "deleted_at" TIMESTAMPTZ,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_friends" (
  "id" TEXT, "from_user" TEXT, "to_user" TEXT, "status" TEXT,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_groups" (
  "id" TEXT, "name" TEXT, "owner" TEXT, "members" TEXT[] NOT NULL DEFAULT '{}', "created_at" TIMESTAMPTZ,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_group_messages" (
  "id" TEXT, "group_id" TEXT, "sender" TEXT, "content" TEXT, "reactions" JSONB, "created_at" TIMESTAMPTZ,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_reports" (
  "id" TEXT, "reporter" TEXT, "reported" TEXT, "reel_id" TEXT, "reason" TEXT, "status" TEXT,
  "handled_by" TEXT, "handled_at" TIMESTAMPTZ, "created_at" TIMESTAMPTZ,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_blocks" (
  "owner" TEXT, "target" TEXT,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("owner","target")
);

CREATE TABLE IF NOT EXISTS "ms_reels" (
  "id" TEXT, "user_id" TEXT, "url" TEXT, "caption" TEXT, "likes" TEXT[] NOT NULL DEFAULT '{}', "created_at" TIMESTAMPTZ,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_self_messages" (
  "id" TEXT, "user_id" TEXT, "content" TEXT, "created_at" TIMESTAMPTZ,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_alarms" (
  "id" TEXT, "user_id" TEXT, "label" TEXT, "fire_at" TIMESTAMPTZ,
  "repeat" BOOLEAN NOT NULL DEFAULT false, "created_at" TIMESTAMPTZ,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_push_subscriptions" (
  "id" TEXT, "user_id" TEXT, "subscription" JSONB, "created_at" TIMESTAMPTZ,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_device_tokens" (
  "id" TEXT, "user_id" TEXT, "platform" TEXT, "token" TEXT, "voip_token" TEXT,
  "created_at" TIMESTAMPTZ, "updated_at" TIMESTAMPTZ,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_trusted_devices" (
  "id" TEXT, "user_id" TEXT, "token_hash" TEXT, "created_at" TIMESTAMPTZ, "expires_at" TIMESTAMPTZ,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ms_admin_logs" (
  "id" TEXT, "actor" TEXT, "actor_name" TEXT, "action" TEXT, "target" TEXT, "details" JSONB,
  "created_at" TIMESTAMPTZ,
  "extra" JSONB, "seq" BIGSERIAL, PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS ms_messages_pair_idx ON ms_messages (from_user, to_user, seq);
CREATE INDEX IF NOT EXISTS ms_messages_to_idx ON ms_messages (to_user, seq);
CREATE INDEX IF NOT EXISTS ms_messages_from_idx ON ms_messages (from_user, seq);
CREATE INDEX IF NOT EXISTS ms_messages_file_url_idx ON ms_messages ((file->>'url'));
CREATE INDEX IF NOT EXISTS ms_friends_from_idx ON ms_friends (from_user);
CREATE INDEX IF NOT EXISTS ms_friends_to_idx ON ms_friends (to_user);
CREATE INDEX IF NOT EXISTS ms_groups_members_idx ON ms_groups USING GIN (members);
CREATE INDEX IF NOT EXISTS ms_group_messages_group_idx ON ms_group_messages (group_id, seq);
CREATE INDEX IF NOT EXISTS ms_group_messages_sender_idx ON ms_group_messages (sender);
CREATE INDEX IF NOT EXISTS ms_reports_status_idx ON ms_reports (status);
CREATE INDEX IF NOT EXISTS ms_reels_user_idx ON ms_reels (user_id);
CREATE INDEX IF NOT EXISTS ms_self_messages_user_idx ON ms_self_messages (user_id);
CREATE INDEX IF NOT EXISTS ms_alarms_user_idx ON ms_alarms (user_id);
CREATE INDEX IF NOT EXISTS ms_alarms_fire_idx ON ms_alarms (fire_at);
CREATE INDEX IF NOT EXISTS ms_push_subscriptions_user_idx ON ms_push_subscriptions (user_id);
CREATE INDEX IF NOT EXISTS ms_device_tokens_user_idx ON ms_device_tokens (user_id);
CREATE INDEX IF NOT EXISTS ms_device_tokens_token_idx ON ms_device_tokens (platform, token);

-- db.js와 동일하게: 이메일 중복 데이터가 있으면 유니크 인덱스 대신 일반 인덱스를 쓴다.
DO $$
BEGIN
  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS ms_users_email_uniq ON ms_users (lower(email));
  EXCEPTION WHEN unique_violation THEN
    CREATE INDEX IF NOT EXISTS ms_users_email_idx ON ms_users (lower(email));
  END;
END $$;
`);
};

exports.down = () => {
  // baseline을 되돌리려면 모든 ms_* 테이블을 DROP해야 하므로(데이터 소실 위험) 의도적으로 비워 둔다.
};
