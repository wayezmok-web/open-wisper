'use strict';

/**
 * Draws the OpenWisper app, tray, Android launcher, and splash icons with
 * plain Node (no image libraries).
 * Run with: npm run desktop:icons
 */

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const OUT_DIR = path.resolve(__dirname, '..', 'electron', 'assets');
const ANDROID_RES = path.resolve(__dirname, '..', 'android', 'app', 'src', 'main', 'res');

/* ---------- PNG encoding ---------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- Raster helpers ---------- */

function createCanvas(width, height = width) {
  return { width, height, data: Buffer.alloc(width * height * 4) };
}

function blendPixel(canvas, x, y, color, coverage) {
  if (coverage <= 0) return;
  const index = (y * canvas.width + x) * 4;
  const dst = canvas.data;
  const dstA = dst[index + 3] / 255;
  const outA = coverage + dstA * (1 - coverage);
  if (outA <= 0) return;
  dst[index] = Math.round((color[0] * coverage + dst[index] * dstA * (1 - coverage)) / outA);
  dst[index + 1] = Math.round((color[1] * coverage + dst[index + 1] * dstA * (1 - coverage)) / outA);
  dst[index + 2] = Math.round((color[2] * coverage + dst[index + 2] * dstA * (1 - coverage)) / outA);
  dst[index + 3] = Math.round(outA * 255);
}

/** Fill a shape inside a bounding box with supersampling. */
function fillRect(canvas, x0, y0, x1, y1, inside, colorAt, samples = 4) {
  const left = Math.max(0, Math.floor(x0));
  const top = Math.max(0, Math.floor(y0));
  const right = Math.min(canvas.width, Math.ceil(x1));
  const bottom = Math.min(canvas.height, Math.ceil(y1));
  const total = samples * samples;
  const fixed = typeof colorAt === 'function' ? null : colorAt;

  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      let hits = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;
          if (inside(px, py)) hits += 1;
        }
      }
      if (hits === 0) continue;
      const color = fixed || colorAt(x + 0.5, y + 0.5);
      blendPixel(canvas, x, y, color, hits / total);
    }
  }
}

function fillShape(canvas, inside, colorAt, samples = 4) {
  fillRect(canvas, 0, 0, canvas.width, canvas.height, inside, colorAt, samples);
}

function roundedRectSdf(x, y, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(x - cx) - (halfW - radius);
  const qy = Math.abs(y - cy) - (halfH - radius);
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius
  );
}

function mix(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

/* ---------- Icons ---------- */

const CREAM = [245, 240, 229];
const CORAL = [234, 90, 50];
const BUTTER = [242, 209, 132];
const INK_TOP = [43, 48, 39];
const INK_BOTTOM = [20, 23, 19];

/** Paint the OpenWisper mark centered at (centerX, centerY). */
function paintAppIcon(canvas, iconSize, centerX, centerY, samples = 4) {
  const u = iconSize / 512;
  const left = centerX - iconSize / 2;
  const top = centerY - iconSize / 2;
  const box = [left - 4 * u, top - 4 * u, left + iconSize + 4 * u, top + iconSize + 4 * u];

  // Rounded dark square with a soft top-left coral glow.
  fillRect(
    canvas,
    ...box,
    (x, y) => roundedRectSdf(x, y, centerX, centerY, 236 * u, 236 * u, 112 * u) <= 0,
    (x, y) => {
      const base = mix(INK_TOP, INK_BOTTOM, (y - top) / iconSize);
      const lx = x - left;
      const ly = y - top;
      const dx = lx - 118 * u;
      const dy = ly - 96 * u;
      const glow = Math.exp(-(dx * dx + dy * dy) / (2 * (150 * u) ** 2)) * 0.34;
      return mix(base, [234, 100, 58], glow);
    },
    samples,
  );

  // Subtle inner border.
  fillRect(
    canvas,
    ...box,
    (x, y) => {
      const d = roundedRectSdf(x, y, centerX, centerY, 236 * u, 236 * u, 112 * u);
      return d <= 0 && d >= -3 * u;
    },
    [255, 255, 255],
    samples,
  );

  const borderLeft = Math.max(0, Math.floor(left));
  const borderRight = Math.min(canvas.width, Math.ceil(left + iconSize));
  const borderTop = Math.max(0, Math.floor(top));
  const borderBottom = Math.min(canvas.height, Math.ceil(top + iconSize));
  for (let y = borderTop; y < borderBottom; y += 1) {
    for (let x = borderLeft; x < borderRight; x += 1) {
      const d = roundedRectSdf(x + 0.5, y + 0.5, centerX, centerY, 236 * u, 236 * u, 112 * u);
      if (d <= 0 && d >= -3.2 * u) {
        const index = (y * canvas.width + x) * 4;
        canvas.data[index] = Math.min(255, canvas.data[index] + 10);
        canvas.data[index + 1] = Math.min(255, canvas.data[index + 1] + 10);
        canvas.data[index + 2] = Math.min(255, canvas.data[index + 2] + 10);
      }
    }
  }

  // Waveform bars.
  const bars = [
    { dx: -102, height: 92, color: CORAL },
    { dx: -51, height: 158, color: CORAL },
    { dx: 0, height: 222, color: BUTTER },
    { dx: 51, height: 136, color: CORAL },
    { dx: 102, height: 76, color: CORAL },
  ];
  for (const bar of bars) {
    const cx = centerX + bar.dx * u;
    const cy = centerY + 8 * u;
    const halfW = 17 * u;
    const halfH = (bar.height / 2) * u;
    fillRect(
      canvas,
      cx - halfW - 2 * u,
      cy - halfH - 2 * u,
      cx + halfW + 2 * u,
      cy + halfH + 2 * u,
      (x, y) => roundedRectSdf(x, y, cx, cy, halfW, halfH, halfW) <= 0,
      bar.color,
      samples,
    );
  }
}

function drawAppIcon(canvasSize, iconSize = canvasSize) {
  const canvas = createCanvas(canvasSize);
  paintAppIcon(canvas, iconSize, canvasSize / 2, canvasSize / 2, canvasSize <= 192 ? 4 : 3);
  return canvas;
}

function drawTrayIcon(size) {
  const canvas = createCanvas(size);
  const u = size / 32;

  fillShape(
    canvas,
    (x, y) => roundedRectSdf(x, y, size / 2, size / 2, 15 * u, 15 * u, 8 * u) <= 0,
    CORAL,
  );

  const bars = [
    { dx: -8.4, height: 7 },
    { dx: -4.2, height: 12 },
    { dx: 0, height: 17 },
    { dx: 4.2, height: 10 },
    { dx: 8.4, height: 6 },
  ];
  for (const bar of bars) {
    const cx = size / 2 + bar.dx * u;
    const cy = size / 2;
    const halfW = 1.45 * u;
    const halfH = (bar.height / 2) * u;
    fillShape(
      canvas,
      (x, y) => roundedRectSdf(x, y, cx, cy, halfW, halfH, halfW) <= 0,
      CREAM,
      size >= 256 ? 2 : 4,
    );
  }

  return canvas;
}

function drawTrayTemplate(size) {
  const canvas = createCanvas(size);
  const u = size / 32;
  const bars = [
    { dx: -8.2, height: 8 },
    { dx: -4.1, height: 15 },
    { dx: 0, height: 22 },
    { dx: 4.1, height: 12 },
    { dx: 8.2, height: 7 },
  ];
  for (const bar of bars) {
    const cx = size / 2 + bar.dx * u;
    const cy = size / 2;
    const halfW = 1.6 * u;
    const halfH = (bar.height / 2) * u;
    fillShape(
      canvas,
      (x, y) => roundedRectSdf(x, y, cx, cy, halfW, halfH, halfW) <= 0,
      [0, 0, 0],
      4,
    );
  }
  return canvas;
}

function drawSplash(width, height) {
  const canvas = createCanvas(width, height);
  const radius = Math.min(width, height) * 0.62;
  const glowX = width * 0.2;
  const glowY = height * 0.16;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const base = mix(INK_TOP, INK_BOTTOM, y / height);
      const dx = x - glowX;
      const dy = y - glowY;
      const glow = Math.exp(-(dx * dx + dy * dy) / (2 * radius * radius)) * 0.32;
      const color = mix(base, [234, 100, 58], glow);
      const index = (y * width + x) * 4;
      canvas.data[index] = color[0];
      canvas.data[index + 1] = color[1];
      canvas.data[index + 2] = color[2];
      canvas.data[index + 3] = 255;
    }
  }

  const iconSize = Math.round(Math.min(width, height) * 0.34);
  paintAppIcon(canvas, iconSize, width / 2, height / 2, 2);
  return canvas;
}

/* ---------- Output ---------- */

function writePng(file, canvas) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodePng(canvas.width, canvas.height, canvas.data));
  console.log(`wrote ${path.relative(process.cwd(), file)} (${canvas.width}x${canvas.height})`);
}

function writeIcon(name, canvas) {
  writePng(path.join(OUT_DIR, name), canvas);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
writeIcon('icon.png', drawAppIcon(512));
writeIcon('tray.png', drawTrayIcon(32));
writeIcon('tray@2x.png', drawTrayIcon(64));
writeIcon('trayTemplate.png', drawTrayTemplate(32));
writeIcon('trayTemplate@2x.png', drawTrayTemplate(64));

if (fs.existsSync(ANDROID_RES)) {
  const densities = {
    mdpi: { launcher: 48, foreground: 108 },
    hdpi: { launcher: 72, foreground: 162 },
    xhdpi: { launcher: 96, foreground: 216 },
    xxhdpi: { launcher: 144, foreground: 324 },
    xxxhdpi: { launcher: 192, foreground: 432 },
  };

  for (const [density, sizes] of Object.entries(densities)) {
    const dir = path.join(ANDROID_RES, `mipmap-${density}`);
    const legacy = drawAppIcon(sizes.launcher);
    writePng(path.join(dir, 'ic_launcher.png'), legacy);
    writePng(path.join(dir, 'ic_launcher_round.png'), drawAppIcon(sizes.launcher));
    const foregroundSize = Math.round(sizes.foreground * (72 / 108));
    writePng(
      path.join(dir, 'ic_launcher_foreground.png'),
      drawAppIcon(sizes.foreground, foregroundSize),
    );
  }

  const splashes = {
    'drawable/splash.png': [480, 320],
    'drawable-port-mdpi/splash.png': [320, 480],
    'drawable-port-hdpi/splash.png': [480, 800],
    'drawable-port-xhdpi/splash.png': [720, 1280],
    'drawable-port-xxhdpi/splash.png': [960, 1600],
    'drawable-port-xxxhdpi/splash.png': [1280, 1920],
    'drawable-land-mdpi/splash.png': [480, 320],
    'drawable-land-hdpi/splash.png': [800, 480],
    'drawable-land-xhdpi/splash.png': [1280, 720],
    'drawable-land-xxhdpi/splash.png': [1600, 960],
    'drawable-land-xxxhdpi/splash.png': [1920, 1280],
  };
  for (const [relative, [width, height]] of Object.entries(splashes)) {
    const file = path.join(ANDROID_RES, relative);
    if (fs.existsSync(file)) writePng(file, drawSplash(width, height));
  }
}
