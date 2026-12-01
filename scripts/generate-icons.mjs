/**
 * Build tray/window/favicon PNG icons from the brand logo icon.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import toIco from 'to-ico';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

const PALETTE_PRIMARY = {
  default: { light: '#6366f1', dark: '#818cf8' },
  ocean: { light: '#0ea5e9', dark: '#38bdf8' },
  forest: { light: '#22c55e', dark: '#4ade80' },
  sunset: { light: '#f97316', dark: '#fb923c' },
  rose: { light: '#f43f5e', dark: '#fb7185' },
  pink: { light: '#ec4899', dark: '#f472b6' },
  pastel: { light: '#4ade80', dark: '#86efac' },
  sky: { light: '#60a5fa', dark: '#93c5fd' },
  yellow: { light: '#eab308', dark: '#facc15' },
};

const logoSvgPath = path.join(root, 'src', 'assets', 'brand', 'logo-icon.svg');
const desktopIconSource = path.join(root, 'src', 'assets', 'brand', 'desktop icon.png');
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

/** `light` files = bright glyph (dark taskbars); `dark` files = dark glyph (light taskbars). */
function brandSourceForFileTheme(theme) {
  return theme === 'light' ? darkSource : lightSource;
}

async function writeTaskbarIco(source, outPath) {
  const sizes = [16, 32, 48, 256];
  const bufs = await Promise.all(
    sizes.map((size) =>
      sharp(source)
        .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer(),
    ),
  );
  fs.writeFileSync(outPath, await toIco(bufs));
}

for (const palette of Object.keys(PALETTE_PRIMARY)) {
  for (const theme of Object.keys(PALETTE_PRIMARY[palette])) {
    const source = brandSourceForFileTheme(theme);
    const base = path.join(iconsDir, `${palette}-${theme}`);
    await writeIcon(source, `${base}-16.png`, 16);
    await writeIcon(source, `${base}-32.png`, 32);
    await writeIcon(source, `${base}-256.png`, 256);
    await writeTaskbarIco(source, `${base}.ico`);
  }
}

await writeIcon(lightSource, path.join(iconsDir, 'icon.png'), 256);
await writeIcon(darkSource, path.join(buildDir, 'icon.png'), 512);
await writeIcon(darkSource, path.join(iconsDir, 'window-icon.png'), 256);
await writeTaskbarIco(darkSource, path.join(buildDir, 'icon-light.ico'));
await writeTaskbarIco(lightSource, path.join(buildDir, 'icon-dark.ico'));
fs.copyFileSync(path.join(buildDir, 'icon-light.ico'), path.join(buildDir, 'icon.ico'));

const vendorDir = path.join(root, 'electron', 'vendor');
const rceditSrc = path.join(root, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe');
if (fs.existsSync(rceditSrc)) {
  fs.mkdirSync(vendorDir, { recursive: true });
  fs.copyFileSync(rceditSrc, path.join(vendorDir, 'rcedit-x64.exe'));
}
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

/** Keep source padding; use transparent background so uneven margins don't become black lines. */
async function renderDesktopIcon(size) {
  return sharp(desktopIconSource)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

if (fs.existsSync(desktopIconSource)) {
  const desktopIcoSizes = await Promise.all([256, 48, 32, 16].map((size) => renderDesktopIcon(size)));
  fs.writeFileSync(path.join(buildDir, 'desktop-icon.ico'), await toIco(desktopIcoSizes));
  console.log('Generated app icons from brand SVG + desktop shortcut icon');
} else {
  console.log('Generated app icons from brand SVG');
}
