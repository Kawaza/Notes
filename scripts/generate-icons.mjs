/**
 * Build tray/window/favicon PNG icons from the brand logo icon.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

const logoSvgPath = path.join(root, 'src', 'assets', 'brand', 'logo-icon.svg');
const logoSvg = fs.readFileSync(logoSvgPath);
const publicDir = path.join(root, 'public');
const iconsDir = path.join(root, 'electron', 'icons');
const buildDir = path.join(root, 'build');

fs.mkdirSync(publicDir, { recursive: true });
fs.mkdirSync(iconsDir, { recursive: true });
fs.mkdirSync(buildDir, { recursive: true });

async function prepareSource(invert = false) {
  let pipeline = sharp(logoSvg, { density: 400 }).trim({ threshold: 12 });
  if (invert) {
    pipeline = pipeline.negate({ alpha: false });
  }
  return pipeline.png().toBuffer();
}

async function writeIcon(source, outPath, size) {
  await sharp(source)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(outPath);
}

// TikTok-style app icon: pure black tile + white logo.
const HOME_SCREEN_BG = { r: 0, g: 0, b: 0 };
const MASTER_ICON_SIZE = 1024;

/** Render one high-res master, then downscale — sharper on iOS home screen than tiny direct exports. */
async function renderOpaqueIconMaster(
  source,
  size = MASTER_ICON_SIZE,
  logoScale = 0.4,
  bg = HOME_SCREEN_BG,
) {
  const logoSize = Math.round(size * logoScale);
  const offset = Math.round((size - logoSize) / 2);
  const logo = await sharp(source)
    .resize(logoSize, logoSize, {
      fit: 'contain',
      background: { ...bg, alpha: 1 },
      kernel: sharp.kernel.lanczos3,
    })
    .flatten({ background: bg })
    .removeAlpha()
    .toBuffer();

  return sharp({
    create: {
      width: size,
      height: size,
      channels: 3,
      background: bg,
    },
  })
    .composite([{ input: logo, left: offset, top: offset }])
    .flatten({ background: bg })
    .removeAlpha()
    .png()
    .toBuffer();
}

async function writeOpaqueIconFromMaster(master, outPath, size) {
  await sharp(master)
    .resize(size, size, { kernel: sharp.kernel.lanczos3 })
    .removeAlpha()
    .png({ compressionLevel: 9, palette: false })
    .toFile(outPath);

  const meta = await sharp(outPath).metadata();
  if (meta.hasAlpha) {
    throw new Error(`${outPath} must not have an alpha channel`);
  }
  if (meta.width !== size || meta.height !== size) {
    throw new Error(`${outPath} must be exactly ${size}x${size}`);
  }
}

const lightSource = await prepareSource(false);
const darkSource = await prepareSource(true);

/** ICO entries are often embedded PNGs; sharp cannot read .ico directly. */
function largestPngFromIco(icoPath) {
  const buffer = fs.readFileSync(icoPath);
  const count = buffer.readUInt16LE(4);
  let best = null;
  let bestArea = 0;
  for (let i = 0; i < count; i++) {
    const entry = 6 + i * 16;
    const width = buffer[entry] === 0 ? 256 : buffer[entry];
    const height = buffer[entry + 1] === 0 ? 256 : buffer[entry + 1];
    const bytesInRes = buffer.readUInt32LE(entry + 8);
    const imageOffset = buffer.readUInt32LE(entry + 12);
    const imageData = buffer.subarray(imageOffset, imageOffset + bytesInRes);
    const area = width * height;
    if (area >= bestArea) {
      bestArea = area;
      best = imageData;
    }
  }
  if (!best) throw new Error(`No images in ${icoPath}`);
  return best;
}

const taskbarIcoSource = path.join(root, 'taskbar-icon-fern-moss.ico');
if (!fs.existsSync(taskbarIcoSource)) {
  throw new Error('Missing taskbar-icon-fern-moss.ico in project root');
}

const taskbarMaster = await sharp(largestPngFromIco(taskbarIcoSource))
  .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer();

fs.copyFileSync(taskbarIcoSource, path.join(buildDir, 'icon.ico'));
fs.copyFileSync(taskbarIcoSource, path.join(buildDir, 'desktop-icon.ico'));
fs.copyFileSync(taskbarIcoSource, path.join(iconsDir, 'taskbar.ico'));
await writeIcon(taskbarMaster, path.join(iconsDir, 'taskbar-16.png'), 16);
await writeIcon(taskbarMaster, path.join(iconsDir, 'taskbar-32.png'), 32);
await writeIcon(taskbarMaster, path.join(iconsDir, 'taskbar-256.png'), 256);
await writeIcon(taskbarMaster, path.join(iconsDir, 'icon.png'), 256);
await writeIcon(taskbarMaster, path.join(buildDir, 'icon.png'), 512);
await writeIcon(taskbarMaster, path.join(iconsDir, 'window-icon.png'), 256);

console.log('Desktop/taskbar icons from taskbar-icon-fern-moss.ico');
await writeIcon(lightSource, path.join(publicDir, 'favicon.png'), 512);
await writeIcon(darkSource, path.join(publicDir, 'favicon-dark.png'), 512);
await writeIcon(lightSource, path.join(publicDir, 'logo-icon.png'), 512);

// One 1024px master → all sizes (white logo on black, like TikTok-style tiles).
const iconMaster = await renderOpaqueIconMaster(darkSource, MASTER_ICON_SIZE);

const homeScreenSizes = [
  { size: 1024, name: 'apple-touch-icon-1024.png' },
  { size: 512, name: 'apple-touch-icon-512.png' },
  { size: 180, name: 'apple-touch-icon.png' },
  { size: 167, name: 'apple-touch-icon-167.png' },
  { size: 152, name: 'apple-touch-icon-152.png' },
  { size: 120, name: 'apple-touch-icon-120.png' },
];

for (const { size, name } of homeScreenSizes) {
  await writeOpaqueIconFromMaster(iconMaster, path.join(publicDir, name), size);
}

// Manifest icons for "Open as Web App" — use same high-res assets (not 192px).
await writeOpaqueIconFromMaster(iconMaster, path.join(publicDir, 'pwa-icon-512.png'), 512);
await writeOpaqueIconFromMaster(iconMaster, path.join(publicDir, 'pwa-icon-1024.png'), 1024);

console.log('Generated app icons from brand SVG');
