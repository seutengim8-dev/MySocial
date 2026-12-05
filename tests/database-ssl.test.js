"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Client } = require("pg");
const { databasePoolConfig, databaseSslOption, resolveDatabaseSslMode } = require("../lib/database-ssl");

test("Render requires TLS even when stale SSL mode or CA settings are present", () => {
  assert.equal(resolveDatabaseSslMode(undefined, true), "require");
  assert.equal(resolveDatabaseSslMode("", true), "require");
  assert.equal(resolveDatabaseSslMode("verify-full", true), "require");
  assert.equal(resolveDatabaseSslMode("disable", true), "require");
  assert.equal(resolveDatabaseSslMode(undefined, false), undefined);

  const config = databasePoolConfig(
    "postgresql://user:password@db.example.test/app",
    resolveDatabaseSslMode("verify-full", true)
  );
  assert.equal(new Client(config).connectionParameters.ssl.rejectUnauthorized, false);
});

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
  assert.deepEqual(new Client(config).connectionParameters.ssl, { rejectUnauthorized: true });
});

test("database TLS can only be disabled by the explicit environment setting", () => {
  const config = databasePoolConfig(
    "postgresql://user:password@db.example.test/app?sslmode=verify-full",
    "disable"
  );
  assert.equal(new Client(config).connectionParameters.ssl, false);
});

test("database TLS require mode keeps TLS but allows Render's self-signed certificate", () => {
  const config = databasePoolConfig(
    "postgresql://user:password@db.example.test/app?sslmode=verify-full",
    "require"
  );
  assert.deepEqual(new Client(config).connectionParameters.ssl, {
    rejectUnauthorized: false,
  });
});

test("database TLS require mode ignores a configured CA", () => {
  assert.deepEqual(databaseSslOption("require", { ca: "invalid-ca" }, "provider-ca"), {
    rejectUnauthorized: false,
  });
});

test("database TLS accepts a configured provider CA without disabling verification", () => {
  const ca = "-----BEGIN CERTIFICATE-----\\ntrusted-provider-root\\n-----END CERTIFICATE-----";
  const config = databasePoolConfig(
    "postgresql://user:password@db.example.test/app?sslmode=require",
    undefined,
    ca
  );
  assert.deepEqual(new Client(config).connectionParameters.ssl, {
    ca: ca.replace(/\\n/g, "\n"),
    rejectUnauthorized: true,
  });
});
