"use strict";

const { parse } = require("pg-connection-string");

function resolveDatabaseSslMode(mode, isRender) {
  if (isRender) return "require";
  if (typeof mode === "string" && mode.trim()) return mode.trim();
  return undefined;
}

function databaseSslOption(mode, parsedSsl, ca) {
  if (mode === "disable") return false;
  const ssl = parsedSsl && typeof parsedSsl === "object" ? { ...parsedSsl } : {};
  if (mode === "require") delete ssl.ca;
  else if (typeof ca === "string" && ca.trim()) ssl.ca = ca.trim().replace(/\\n/g, "\n");
  ssl.rejectUnauthorized = mode !== "require";
  return ssl;
}

function databasePoolConfig(connectionString, mode, ca) {
  const url = new URL(connectionString);
  const parsedMode = mode === "disable" ? "disable" : "verify-full";
  url.searchParams.set("sslmode", parsedMode);
  const config = parse(url.toString());
  config.ssl = databaseSslOption(mode, config.ssl, ca);
  return config;
}

module.exports = { databasePoolConfig, databaseSslOption, resolveDatabaseSslMode };
