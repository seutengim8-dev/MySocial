"use strict";

function databaseSslOption(mode) {
  if (mode === "disable") return false;
  return { rejectUnauthorized: true };
}

function databasePoolConfig(connectionString, mode) {
  const url = new URL(connectionString);
  url.searchParams.set("sslmode", mode === "disable" ? "disable" : "verify-full");
  return {
    connectionString: url.toString(),
    ssl: databaseSslOption(mode),
  };
}

module.exports = { databasePoolConfig, databaseSslOption };
