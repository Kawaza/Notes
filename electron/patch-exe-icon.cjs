/**
 * Patches the installed Dino.exe icon after the app quits (Windows).
 * Spawned with ELECTRON_RUN_AS_NODE=1 — not an Electron GUI process.
 */
const { rcedit } = require('rcedit');

const exePath = process.argv[2];
const icoPath = process.argv[3];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  if (!exePath || !icoPath) {
    process.exit(1);
  }
  for (let i = 0; i < 50; i++) {
    try {
      await rcedit(exePath, { icon: icoPath });
      process.exit(0);
    } catch {
      await sleep(400);
    }
  }
  process.exit(1);
}

main();