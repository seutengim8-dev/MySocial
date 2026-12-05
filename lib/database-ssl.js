"use strict";

const { parse } = require("pg-connection-string");

function databaseSslOption(mode, parsedSsl, ca) {
  if (mode === "disable") return false;
  const ssl = parsedSsl && typeof parsedSsl === "object" ? { ...parsedSsl } : {};
  if (typeof ca === "string" && ca.trim()) ssl.ca = ca.trim().replace(/\\n/g, "\n");
  ssl.rejectUnauthorized = true;
  return ssl;
}

function databasePoolConfig(connectionString, mode, ca) {
  const url = new URL(connectionString);
  url.searchParams.set("sslmode", mode === "disable" ? "disable" : "verify-full");
  const config = parse(url.toString());
  config.ssl = databaseSslOption(mode, config.ssl, ca);
  return config;
}

module.exports = { databasePoolConfig, databaseSslOption };
