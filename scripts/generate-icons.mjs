import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * CRC32 計算（PNG チャンク生成用）
 */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter none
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

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', deflateSync(raw, { level: 9 })),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function renderIcon(size, maskable = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const scale = maskable ? 0.72 : 0.88;
  const diamondR = size * 0.42 * scale;
  const ballR = size * 0.22 * scale;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const t = (x + y) / (size * 2);
      // 濃紺グラデーション背景 (#0f172a -> #1e293b)
      let r = Math.round(15 + 15 * t);
      let g = Math.round(23 + 18 * t);
      let b = Math.round(42 + 17 * t);

      const dx = x - cx;
      const dy = y - cy;
      const manhattan = Math.abs(dx) + Math.abs(dy);
      const dist = Math.hypot(dx, dy);

      // エメラルドの野球ダイヤモンド
      if (manhattan <= diamondR) {
        if (manhattan >= diamondR - size * 0.032) {
          r = 16;
          g = 185;
          b = 129;
        } else {
          r = Math.round(r * 0.7 + 16 * 0.3);
          g = Math.round(g * 0.7 + 185 * 0.3);
          b = Math.round(b * 0.7 + 129 * 0.3);
        }
      }

      // 4つのベース（白ダイヤ）
      const baseOffset = diamondR * 0.76;
      const baseSize = size * 0.042 * scale;
      const bases = [
        [0, -baseOffset],
        [baseOffset, 0],
        [-baseOffset, 0],
        [0, baseOffset],
      ];
      for (const [bx, by] of bases) {
        if (Math.abs(dx - bx) + Math.abs(dy - by) <= baseSize) {
          r = 248;
          g = 250;
          b = 252;
        }
      }

      // 中央の野球ボール
      if (dist <= ballR) {
        r = 248;
        g = 250;
        b = 252;
        // 赤い縫い目カーブ（左右2本）
        const seamDistL = Math.abs(Math.hypot(dx + ballR * 1.05, dy) - ballR * 1.15);
        const seamDistR = Math.abs(Math.hypot(dx - ballR * 1.05, dy) - ballR * 1.15);
        const seamW = size * 0.018 * scale;
        if ((seamDistL < seamW || seamDistR < seamW) && Math.abs(dy) < ballR * 0.76) {
          r = 239;
          g = 68;
          b = 68;
        }
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }

  return encodePng(size, size, rgba);
}

const outDir = resolve('public/icons');
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, 'icon-192.png'), renderIcon(192, false));
writeFileSync(resolve(outDir, 'icon-512.png'), renderIcon(512, false));
writeFileSync(resolve(outDir, 'icon-maskable.png'), renderIcon(512, true));
writeFileSync(resolve(outDir, 'apple-touch-icon.png'), renderIcon(180, false));
console.log('Generated PWA icons in public/icons/');
