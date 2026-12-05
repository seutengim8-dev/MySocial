"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("pg-connection-string");
const { databasePoolConfig, databaseSslOption } = require("../lib/database-ssl");

test("database TLS validates the server certificate by default", () => {
  assert.deepEqual(databaseSslOption(undefined), { rejectUnauthorized: true });
  assert.deepEqual(databaseSslOption("verify-full"), { rejectUnauthorized: true });
});

test("database TLS can only be disabled explicitly", () => {
  assert.equal(databaseSslOption("disable"), false);
});

test("database URL sslmode cannot weaken the default TLS verification", () => {
  const config = databasePoolConfig(
    "postgresql://user:password@db.example.test/app?sslmode=no-verify",
    undefined
  );
  assert.equal(parse(config.connectionString).sslmode, "verify-full");
  assert.deepEqual(config.ssl, { rejectUnauthorized: true });
});

test("database TLS disable mode is explicit in the normalized connection URL", () => {
  const config = databasePoolConfig(
    "postgresql://user:password@db.example.test/app?sslmode=verify-full",
    "disable"
  );
  assert.equal(parse(config.connectionString).sslmode, "disable");
  assert.equal(config.ssl, false);
});
