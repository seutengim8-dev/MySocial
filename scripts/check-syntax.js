const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const files = ['server.js', 'db.js'];
for (const dir of ['lib', 'scripts', 'public']) {
  for (const name of fs.readdirSync(path.join(root, dir))) {
    if (name.endsWith('.js')) files.push(path.join(dir, name));
  }
}

let failed = false;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { cwd: root, stdio: 'pipe' });
  } catch (err) {
    failed = true;
    console.error(`Syntax error in ${file}\n${err.stderr}`);
  }
}
if (failed) process.exit(1);
console.log(`Checked ${files.length} files`);
