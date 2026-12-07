import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const assetsDir = path.resolve(__dirname, '../assets');

// CRC32 table for PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderIconRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const pad = size * 0.06;
  const radius = size * 0.22;
  const half = size / 2;
  const innerHalf = half - pad - radius;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;

      // Signed distance to rounded square
      const dx = Math.abs(px - half) - innerHalf;
      const dy = Math.abs(py - half) - innerHalf;
      const outsideDist = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
      const insideDist = Math.min(Math.max(dx, dy), 0);
      const sd = outsideDist + insideDist - radius;

      const alphaMask = Math.max(0, Math.min(1, 0.5 - sd));
      if (alphaMask <= 0) continue;

      // Diagonal indigo -> sky blue gradient
      const t = Math.max(0, Math.min(1, (px + py) / (2 * size)));
      let r = Math.round(79 + (56 - 79) * t);
      let g = Math.round(70 + (189 - 70) * t);
      let b = Math.round(229 + (248 - 229) * t);

      // Subtle dark inner border
      if (sd > -size * 0.025) {
        r = Math.round(r * 0.85);
        g = Math.round(g * 0.85);
        b = Math.round(b * 0.85);
      }

      // Draw crisp white viewfinder corners + center 4-point AI sparkle
      const nx = (px - half) / size;
      const ny = (py - half) / size;
      const ax = Math.abs(nx);
      const ay = Math.abs(ny);

      const stroke = 0.048;
      const boxOuter = 0.30;
      const boxInner = boxOuter - stroke;
      const cornerCut = 0.14;

      const inViewfinder =
        ax <= boxOuter &&
        ay <= boxOuter &&
        (ax >= boxInner || ay >= boxInner) &&
        (ax >= cornerCut || ay >= cornerCut);

      // 4-point AI star in the center: |x|^0.65 + |y|^0.65 <= 0.19^0.65
      const starMetric = Math.pow(ax, 0.65) + Math.pow(ay, 0.65);
      const inStar = starMetric <= Math.pow(0.185, 0.65);

      if (inViewfinder || inStar) {
        r = 255;
        g = 255;
        b = 255;
      }

      const idx = (y * size + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = Math.round(alphaMask * 255);
    }
  }

  return rgba;
}

function encodeIco(pngBuffers, sizes) {
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (let i = 0; i < count; i += 1) {
    const size = sizes[i];
    const png = pngBuffers[i];
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngBuffers]);
}

fs.mkdirSync(assetsDir, { recursive: true });

const sizes = [16, 32, 48, 256];
const pngs = sizes.map((s) => encodePng(s, s, renderIconRgba(s)));

fs.writeFileSync(path.join(assetsDir, 'icon.png'), pngs[pngs.length - 1]);
fs.writeFileSync(path.join(assetsDir, 'tray-icon.png'), pngs[1]); // 32x32 crisp tray icon
fs.writeFileSync(path.join(assetsDir, 'icon.ico'), encodeIco(pngs, sizes));

console.log('Generated assets/icon.png, assets/tray-icon.png, and assets/icon.ico');
