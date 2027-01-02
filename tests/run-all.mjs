import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const testFiles = fs
  .readdirSync(__dirname)
  .filter((f) => f.endsWith('.test.mjs'))
  .sort();

console.log(`\nRunning ${testFiles.length} Arcane Table test suite(s)...`);

let passedSuites = 0;
let failedSuites = 0;

for (const file of testFiles) {
  const fullPath = path.join(__dirname, file);
  const res = spawnSync(process.execPath, [fullPath], { stdio: 'inherit' });
  if (res.status === 0) {
    passedSuites += 1;
  } else {
    failedSuites += 1;
  }
}

console.log(`\n========================================`);
console.log(`Test Suites: ${passedSuites} passed, ${failedSuites} failed (${testFiles.length} total)`);
console.log(`========================================\n`);

if (failedSuites > 0) {
  process.exit(1);
}
