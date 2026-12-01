/**
 * Headless patcher (ELECTRON_RUN_AS_NODE=1). argv: [thisFile, targetExe, icoPath, logDir]
 * Uses bundled rcedit-x64.exe — not the ESM rcedit npm package (breaks inside asar).
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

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

function findRceditBinary() {
  const resources = path.join(path.dirname(process.execPath), 'resources');
  const candidates = [
    path.join(resources, 'app.asar.unpacked', 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe'),
    path.join(resources, 'app.asar.unpacked', 'electron', 'vendor', 'rcedit-x64.exe'),
    path.join(__dirname, '..', 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe'),
    path.join(__dirname, 'vendor', 'rcedit-x64.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function tryPatch(rceditBin, exe, ico) {
  const result = spawnSync(rceditBin, [exe, '--set-icon', ico], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (result.status === 0) return { ok: true };
  const detail = [result.stderr, result.stdout, result.error?.message].filter(Boolean).join(' ');
  return { ok: false, detail };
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
  const rceditBin = findRceditBinary();
  if (!rceditBin) {
    log('rcedit-x64.exe not found');
    process.exit(1);
  }
  for (let i = 0; i < 80; i++) {
    const { ok, detail } = tryPatch(rceditBin, targetExe, icoPath);
    if (ok) {
      log(`ok exe=${targetExe} ico=${icoPath}`);
      process.exit(0);
    }
    if (i === 79) log(`rcedit failed: ${detail || 'unknown'}`);
    await sleep(500);
  }
  process.exit(1);
}

main();