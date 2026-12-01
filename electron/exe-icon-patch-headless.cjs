/**
 * Headless Node entry (ELECTRON_RUN_AS_NODE=1). Patches Dino.exe after the main process exits.
 * argv: [thisFile, targetExe, icoPath, logDir]
 */
const fs = require('fs');
const path = require('path');

const targetExe = process.argv[2];
const icoPath = process.argv[3];
const logDir = process.argv[4] || path.dirname(targetExe || __dirname);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function log(line) {
  try {
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, 'taskbar-icon-patch.log'), `${new Date().toISOString()} ${line}\n`);
  } catch {
    /* ignore */
  }
}

async function main() {
  if (!targetExe || !icoPath) {
    log('missing args');
    process.exit(1);
  }
  if (!fs.existsSync(icoPath)) {
    log(`ico missing: ${icoPath}`);
    process.exit(1);
  }
  let rceditFn;
  try {
    ({ rcedit: rceditFn } = require('rcedit'));
  } catch (err) {
    log(`rcedit load failed: ${err}`);
    process.exit(1);
  }
  for (let i = 0; i < 80; i++) {
    try {
      await rceditFn(targetExe, { icon: icoPath });
      log(`ok exe=${targetExe} ico=${icoPath}`);
      const relaunch = process.env.DINO_RELAUNCH_AFTER_PATCH === '1';
      if (relaunch && fs.existsSync(targetExe)) {
        const { spawn } = require('child_process');
        spawn(targetExe, [], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      }
      process.exit(0);
    } catch (err) {
      if (i === 79) log(`rcedit failed: ${err}`);
      await sleep(500);
    }
  }
  process.exit(1);
}

main();