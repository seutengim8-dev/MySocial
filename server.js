const fs = require("fs");
const path = require("path");
const partsDir = path.join(__dirname, ".restore");
const parts = [0, 1, 2].map((i) => fs.readFileSync(path.join(partsDir, "part" + i + ".txt"), "utf8"));
const body = Buffer.from(parts.join(""), "base64");
if (body.length < 10000 || !body.includes(Buffer.from("express"))) {
  console.error("[restore] payload invalid", body.length);
  process.exit(1);
}
const target = path.join(__dirname, "server.js");
fs.writeFileSync(target, body);
console.log("[restore] server.js restored (" + body.length + " bytes)");
delete require.cache[require.resolve("./server.js")];
require("./server.js");
