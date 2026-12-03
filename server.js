/* one-shot restore: downloads last good server.js and replaces this file */
const fs = require("fs");
const https = require("https");
const { spawn } = require("child_process");
const url = "https://raw.githubusercontent.com/seutengim8-dev/MySocial/cc346c0b067c0f713727be4fd87148539e26e8dc/server.js";
console.log("[restore] downloading good server.js ...");
https.get(url, (res) => {
  if (res.statusCode !== 200) {
    console.error("[restore] bad status", res.statusCode);
    process.exit(1);
  }
  const chunks = [];
  res.on("data", (c) => chunks.push(c));
  res.on("end", () => {
    const body = Buffer.concat(chunks);
    if (body.length < 10000 || !body.includes(Buffer.from("express"))) {
      console.error("[restore] downloaded file looks invalid", body.length);
      process.exit(1);
    }
    fs.writeFileSync(__filename, body);
    console.log("[restore] server.js restored (" + body.length + " bytes). starting...");
    const child = spawn(process.argv[0], [__filename, ...process.argv.slice(2)], { stdio: "inherit" });
    child.on("exit", (code) => process.exit(code == null ? 1 : code));
  });
}).on("error", (e) => {
  console.error("[restore] download failed", e.message);
  process.exit(1);
});
