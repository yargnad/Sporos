#!/usr/bin/env node
/**
 * Generates the baked 16-bit SNES-style Overworld art pack for examples/genesis/theme/
 * using pure Node.js built-ins (zero dependencies).
 *
 * Outputs:
 *   - palette.json     (locked 16-color twilight archipelago palette)
 *   - sprites.json     (32x32 landmark sprite atlas index)
 *   - parallax_bg.png  (320x180 twilight ocean & distant ridge backdrop)
 *   - tileset.png      (256x16 — 16 classic 4-bit bitmask auto-tiles, 16x16 each)
 *   - sprites.png      (320x32 — 10 bespoke 32x32 pixel-art landmarks)
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { crc32 } from './sporos.mjs';

const THEME_DIR = path.resolve('examples/genesis/theme');
fs.mkdirSync(THEME_DIR, { recursive: true });

// Locked 16-color SNES-inspired warm twilight archipelago palette
const PALETTE = {
  name: 'Twilight Archipelago (16-Color)',
  background: '#0d1a26',
  oceanDeep: '#102536',
  oceanMid: '#18374e',
  oceanWave: '#27536e',
  sandDark: '#9e7c52',
  sandLight: '#d8b47b',
  grassDark: '#2f6b4b',
  grassMid: '#458f5e',
  grassBright: '#72b86e',
  stoneDark: '#474f5c',
  stoneLight: '#8590a1',
  wood: '#7a4b2a',
  amber: '#e8a848',
  gold: '#f7d674',
  coral: '#d96b43',
  cream: '#f4ecd8',
};

function hexToRgba(hex, a = 255) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
}

// Minimal RGBA PNG encoder
function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter type 0 (None)
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  function chunk(type, data) {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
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
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeCanvas(w, h) {
  const buf = Buffer.alloc(w * h * 4, 0);
  const set = (x, y, rgba) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    buf[i] = rgba[0];
    buf[i + 1] = rgba[1];
    buf[i + 2] = rgba[2];
    buf[i + 3] = rgba[3];
  };
  const rect = (x0, y0, rw, rh, hex, a = 255) => {
    const c = hexToRgba(hex, a);
    for (let y = y0; y < y0 + rh; y++) {
      for (let x = x0; x < x0 + rw; x++) set(x, y, c);
    }
  };
  const px = (x, y, hex, a = 255) => set(x, y, hexToRgba(hex, a));
  return { buf, set, rect, px };
}

// 1. parallax_bg.png (320x180 twilight ocean with gentle dithered sky, horizon stars & waves)
function buildParallaxBg() {
  const W = 320, H = 180;
  const c = makeCanvas(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const bayer = ((x & 1) ^ (y & 1)) === 0;
      let col = PALETTE.oceanDeep;
      if (y < 28) {
        col = PALETTE.background;
      } else if (y < 42) {
        col = (y < 35 && bayer) ? PALETTE.background : PALETTE.oceanDeep;
      } else if (y < 110) {
        col = (y > 92 && bayer) ? PALETTE.oceanMid : PALETTE.oceanDeep;
      } else {
        col = PALETTE.oceanMid;
      }
      c.px(x, y, col);
    }
  }

  // Distant 16-bit twilight mountain silhouette along top horizon
  for (let x = 0; x < W; x++) {
    const ridge = Math.floor(
      36 + Math.sin(x * 0.035) * 8 + Math.sin(x * 0.09 + 1.2) * 4 + Math.cos(x * 0.015) * 5
    );
    for (let y = ridge; y < 52; y++) {
      c.px(x, y, y === ridge ? PALETTE.oceanWave : '#132a3c');
    }
  }

  // Subtle stars in the upper twilight band
  const stars = [
    [22, 10], [54, 18], [91, 8], [132, 16], [178, 11],
    [215, 20], [260, 9], [298, 15], [148, 25], [75, 24],
  ];
  for (const [sx, sy] of stars) {
    c.px(sx, sy, PALETTE.cream);
    if ((sx + sy) % 3 === 0) c.px(sx + 1, sy, PALETTE.gold, 180);
  }

  // Animated-style tiled ocean wave crests
  for (let row = 64; row < H; row += 18) {
    for (let x = (row % 36 === 0 ? 8 : 22); x < W - 12; x += 44) {
      c.rect(x, row, 7, 1, PALETTE.oceanWave);
      c.rect(x + 2, row - 1, 3, 1, '#326887');
    }
  }

  return encodePng(W, H, c.buf);
}

// 2. tileset.png (256x16 — 16 Wang/bitmask 16x16 island tiles)
// Bitmask order: bit0=North(1), bit1=East(2), bit2=South(4), bit3=West(8)
// Each bit = 1 means that neighbor is ALSO land; 0 means shoreline/coast!
function buildTileset() {
  const T = 16;
  const W = T * 16;
  const H = T;
  const c = makeCanvas(W, H);

  for (let mask = 0; mask < 16; mask++) {
    const ox = mask * T;
    const hasN = (mask & 1) !== 0;
    const hasE = (mask & 2) !== 0;
    const hasS = (mask & 4) !== 0;
    const hasW = (mask & 8) !== 0;

    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        // Compute distance from exposed ocean edges
        const dN = hasN ? 99 : y;
        const dS = hasS ? 99 : (T - 1 - y);
        const dW = hasW ? 99 : x;
        const dE = hasE ? 99 : (T - 1 - x);
        const minEdge = Math.min(dN, dS, dW, dE);

        // Round outer corners slightly when two adjacent sides face ocean
        const cornerCut =
          (!hasN && !hasW && x + y < 2) ||
          (!hasN && !hasE && (T - 1 - x) + y < 2) ||
          (!hasS && !hasW && x + (T - 1 - y) < 2) ||
          (!hasS && !hasE && (T - 1 - x) + (T - 1 - y) < 2);

        if (cornerCut) continue; // transparent ocean shows through

        if (minEdge === 0) {
          c.px(ox + x, y, PALETTE.oceanWave); // foam edge
        } else if (minEdge === 1) {
          c.px(ox + x, y, (x + y) % 2 === 0 ? PALETTE.sandLight : PALETTE.sandDark);
        } else if (minEdge === 2) {
          c.px(ox + x, y, PALETTE.grassDark);
        } else {
          // Textured meadow interior
          const hash = ((x * 37 + y * 17 + mask * 13) & 15);
          const col = hash === 0 ? PALETTE.grassBright : hash < 4 ? PALETTE.grassDark : PALETTE.grassMid;
          c.px(ox + x, y, col);
        }
      }
    }
  }
  return encodePng(W, H, c.buf);
}

// 3. sprites.png (320x32 — 10 bespoke 32x32 pixel-art landmarks)
const SPRITE_NAMES = [
  'seed_shrine',
  'compass_tower',
  'lantern_puck',
  'vault_crate',
  'archive_library',
  'signal_beacon',
  'pixel_island',
  'prism_lens',
  'forge_anvil',
  'camp_flag',
];

function drawShadow(c, ox) {
  c.rect(ox + 6, 26, 20, 3, '#0b151f', 150);
  c.rect(ox + 9, 25, 14, 5, '#0b151f', 120);
}

function buildSprites() {
  const S = 32;
  const c = makeCanvas(S * SPRITE_NAMES.length, S);

  // 0: seed_shrine — glowing golden seed nestled on stone plinth with sprout
  {
    const ox = 0 * S;
    drawShadow(c, ox);
    c.rect(ox + 8, 22, 16, 5, PALETTE.stoneDark);
    c.rect(ox + 10, 21, 12, 2, PALETTE.stoneLight);
    // Golden seed body
    c.rect(ox + 11, 11, 10, 10, PALETTE.amber);
    c.rect(ox + 13, 9, 6, 12, PALETTE.gold);
    c.rect(ox + 14, 12, 3, 4, PALETTE.cream);
    // Sprout leaves
    c.rect(ox + 15, 5, 2, 4, PALETTE.grassDark);
    c.rect(ox + 11, 4, 4, 3, PALETTE.grassBright);
    c.rect(ox + 17, 5, 4, 3, PALETTE.grassMid);
  }

  // 1: compass_tower — stone lookout with amber compass spire
  {
    const ox = 1 * S;
    drawShadow(c, ox);
    c.rect(ox + 10, 14, 12, 13, PALETTE.stoneDark);
    c.rect(ox + 12, 15, 8, 11, PALETTE.stoneLight);
    c.rect(ox + 14, 21, 4, 6, PALETTE.wood);
    c.rect(ox + 8, 11, 16, 3, PALETTE.coral);
    c.rect(ox + 12, 7, 8, 4, PALETTE.amber);
    c.rect(ox + 15, 3, 2, 4, PALETTE.gold);
    c.rect(ox + 14, 17, 4, 2, PALETTE.gold);
  }

  // 2: lantern_puck — Heinzel matte bedside puck with tiny e-ink ripple (zero LEDs!)
  {
    const ox = 2 * S;
    drawShadow(c, ox);
    c.rect(ox + 5, 16, 22, 9, PALETTE.stoneDark);
    c.rect(ox + 7, 13, 18, 8, '#5a6370');
    c.rect(ox + 9, 14, 14, 6, PALETTE.cream); // passive matte e-ink face
    c.rect(ox + 12, 16, 8, 2, PALETTE.stoneDark); // ambient glyph
    c.rect(ox + 15, 15, 2, 4, PALETTE.stoneDark);
    c.rect(ox + 13, 11, 6, 2, PALETTE.amber); // single tactile top button
  }

  // 3: vault_crate — banded wooden & brass archival chest
  {
    const ox = 3 * S;
    drawShadow(c, ox);
    c.rect(ox + 6, 12, 20, 14, PALETTE.wood);
    c.rect(ox + 7, 10, 18, 4, '#96613a');
    c.rect(ox + 6, 15, 20, 2, PALETTE.stoneDark);
    c.rect(ox + 9, 10, 2, 16, PALETTE.amber);
    c.rect(ox + 21, 10, 2, 16, PALETTE.amber);
    c.rect(ox + 14, 15, 4, 4, PALETTE.gold);
    c.rect(ox + 15, 16, 2, 2, PALETTE.stoneDark);
  }

  // 4: archive_library — classical columned pavilion
  {
    const ox = 4 * S;
    drawShadow(c, ox);
    c.rect(ox + 5, 23, 22, 4, PALETTE.stoneDark);
    c.rect(ox + 7, 13, 3, 10, PALETTE.cream);
    c.rect(ox + 14, 13, 4, 10, PALETTE.cream);
    c.rect(ox + 22, 13, 3, 10, PALETTE.cream);
    c.rect(ox + 10, 14, 12, 9, PALETTE.stoneDark);
    c.rect(ox + 14, 13, 4, 10, PALETTE.cream);
    c.rect(ox + 5, 10, 22, 3, PALETTE.stoneLight);
    c.rect(ox + 8, 7, 16, 3, PALETTE.amber);
    c.rect(ox + 12, 5, 8, 2, PALETTE.gold);
  }

  // 5: signal_beacon — classroom LAN radio tower emitting crisp pixel waves
  {
    const ox = 5 * S;
    drawShadow(c, ox);
    c.rect(ox + 10, 22, 12, 5, PALETTE.stoneDark);
    c.rect(ox + 13, 12, 6, 10, PALETTE.stoneLight);
    c.rect(ox + 15, 6, 2, 7, PALETTE.cream);
    c.rect(ox + 14, 4, 4, 3, PALETTE.coral);
    // Signal arcs
    c.rect(ox + 9, 5, 2, 4, PALETTE.gold);
    c.rect(ox + 21, 5, 2, 4, PALETTE.gold);
    c.rect(ox + 6, 4, 2, 6, PALETTE.amber);
    c.rect(ox + 24, 4, 2, 6, PALETTE.amber);
  }

  // 6: pixel_island — miniature floating biome island with tiny palm/tree
  {
    const ox = 6 * S;
    drawShadow(c, ox);
    c.rect(ox + 6, 18, 20, 4, PALETTE.sandLight);
    c.rect(ox + 8, 22, 16, 3, PALETTE.sandDark);
    c.rect(ox + 8, 15, 16, 4, PALETTE.grassMid);
    c.rect(ox + 10, 14, 12, 2, PALETTE.grassBright);
    c.rect(ox + 15, 9, 2, 6, PALETTE.wood);
    c.rect(ox + 11, 6, 10, 4, PALETTE.grassBright);
    c.rect(ox + 13, 5, 6, 2, PALETTE.gold);
  }

  // 7: prism_lens — glass-box crystal observatory / X-Ray lens
  {
    const ox = 7 * S;
    drawShadow(c, ox);
    c.rect(ox + 9, 22, 14, 5, PALETTE.stoneDark);
    c.rect(ox + 11, 19, 10, 3, PALETTE.stoneLight);
    // Diamond crystal
    c.rect(ox + 13, 6, 6, 13, '#6ba3be');
    c.rect(ox + 10, 9, 12, 7, '#6ba3be');
    c.rect(ox + 13, 8, 4, 6, PALETTE.cream);
    c.rect(ox + 16, 12, 3, 4, PALETTE.gold);
  }

  // 8: forge_anvil — human + AI craft anvil with glowing spark
  {
    const ox = 8 * S;
    drawShadow(c, ox);
    c.rect(ox + 8, 23, 16, 4, PALETTE.wood);
    c.rect(ox + 11, 18, 10, 5, PALETTE.stoneDark);
    c.rect(ox + 5, 14, 22, 5, PALETTE.stoneLight);
    c.rect(ox + 5, 13, 18, 2, PALETTE.cream);
    // Sparks
    c.rect(ox + 15, 9, 2, 2, PALETTE.gold);
    c.rect(ox + 19, 7, 2, 2, PALETTE.coral);
    c.rect(ox + 11, 8, 2, 2, PALETTE.amber);
  }

  // 9: camp_flag — dynamic student Whiteboard Draft Spore signpost/flag
  {
    const ox = 9 * S;
    drawShadow(c, ox);
    c.rect(ox + 13, 7, 2, 19, PALETTE.cream);
    c.rect(ox + 10, 24, 8, 3, PALETTE.wood);
    c.rect(ox + 15, 7, 11, 8, PALETTE.coral);
    c.rect(ox + 15, 9, 9, 4, PALETTE.gold);
    c.rect(ox + 13, 5, 2, 2, PALETTE.amber);
  }

  return encodePng(S * SPRITE_NAMES.length, S, c.buf);
}

fs.writeFileSync(path.join(THEME_DIR, 'palette.json'), JSON.stringify(PALETTE, null, 2) + '\n');
fs.writeFileSync(path.join(THEME_DIR, 'sprites.json'), JSON.stringify({
  tileSize: 16,
  spriteSize: 32,
  sprites: Object.fromEntries(SPRITE_NAMES.map((name, idx) => [name, { x: idx * 32, y: 0, w: 32, h: 32 }])),
}, null, 2) + '\n');
fs.writeFileSync(path.join(THEME_DIR, 'parallax_bg.png'), buildParallaxBg());
fs.writeFileSync(path.join(THEME_DIR, 'tileset.png'), buildTileset());
fs.writeFileSync(path.join(THEME_DIR, 'sprites.png'), buildSprites());

console.log('Generated 16-bit Genesis Overworld theme pack in', THEME_DIR);
