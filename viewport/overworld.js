/**
 * Multi-Bundle 16-Bit Overworld Renderer (Super Mario World style).
 * - Uses baked /theme/ PNGs when present AND falls back to crisp procedural 16-bit tiles/sprites
 *   so EVERY .sporos bundle works in Overworld mode.
 * - Supports multiple loaded .sporos archipelagos with glowing animated cross-sea bridge paths
 *   connecting linked concepts from one island world to another.
 * - Renders unloaded linked bundles as Fog-of-War Warp Islands that lazy-load when panned into view!
 * License: AGPL-3.0
 */

import { sporeKey } from './relations.js';
import { getActiveTheme } from './themes.js';

const TILE_PX = 16;
const WORLD_TILE = 28;

const PROCEDURAL_COLORS = {
  oceanDeep: '#102536',
  oceanMid: '#18374e',
  oceanWave: '#295773',
  sandLight: '#d8b47b',
  sandDark: '#a38055',
  grassDark: '#2f6b4b',
  grassMid: '#458f5e',
  grassBright: '#72b86e',
  gold: '#f7d674',
  amber: '#e8a848',
  coral: '#d96b43',
  cream: '#f4ecd8',
  slate: '#6ba3be',
};

export class OverworldRenderer {
  constructor() {
    this.landmarks = [];
    this.landmarkByKey = new Map();
    this.landmarkById = new Map();
    this.landTiles = new Map(); // "gx,gy" -> { gx, gy, bundleIdx, theme }
    this.islands = [];
    this.portals = []; // unloaded linked bundle Warp Islands
    this.bridges = []; // cross-bundle bridges
    this.primaryTheme = null;
  }

  /**
   * Builds a single- or multi-bundle 16-bit Overworld archipelago with Fog-of-War Warp Portals.
   */
  buildWorkspace(bundles, resolved) {
    this.landmarks = [];
    this.landmarkByKey.clear();
    this.landmarkById.clear();
    this.landTiles.clear();
    this.islands = [];
    this.portals = [];
    this.bridges = resolved?.bridges || [];
    this.primaryTheme = bundles.find((b) => b.theme)?.theme || null;

    const multi = bundles.length > 1;
    const regionSpacingX = 24; // tiles between separate .sporos archipelagos
    const totalW = (bundles.length - 1) * regionSpacingX;

    bundles.forEach((bundle, bIdx) => {
      const regionOffsetX = multi ? Math.round(-totalW / 2 + bIdx * regionSpacingX) : 0;
      const clusterMeta = bundle.manifest['sporos:clusters'] || {};
      const clusterOrder = [...new Set([
        ...Object.keys(clusterMeta),
        ...bundle.spores.map((s) => s['sporos:cluster'] || 'general'),
      ])];

      const byCluster = new Map();
      for (const slug of clusterOrder) byCluster.set(slug, []);
      for (const s of bundle.spores) {
        const slug = s['sporos:cluster'] || 'general';
        if (!byCluster.has(slug)) byCluster.set(slug, []);
        byCluster.get(slug).push(s);
      }

      const localCenters = multi
        ? [
            { gx: 0, gy: -5 },
            { gx: 0, gy: 4 },
            { gx: -5, gy: 0 },
            { gx: 5, gy: 0 },
          ]
        : [
            { gx: -8, gy: -4 },
            { gx: 6, gy: -4 },
            { gx: -7, gy: 4 },
            { gx: 7, gy: 4 },
            { gx: 0, gy: -9 },
            { gx: 0, gy: 9 },
          ];

      clusterOrder.forEach((slug, cIdx) => {
        const group = byCluster.get(slug) || [];
        if (group.length === 0) return;

        const base = localCenters[cIdx % localCenters.length];
        const center = { gx: base.gx + regionOffsetX, gy: base.gy };
        const rx = Math.max(3, Math.ceil(group.length * (multi ? 1.05 : 1.25)) + 1);
        const ry = Math.max(2, Math.ceil(group.length * 0.65) + 1);

        for (let dy = -ry; dy <= ry; dy++) {
          for (let dx = -rx; dx <= rx; dx++) {
            const norm = (dx * dx) / ((rx + 0.35) * (rx + 0.35)) + (dy * dy) / ((ry + 0.35) * (ry + 0.35));
            const wobble = Math.sin((dx + cIdx * 3 + bIdx * 5) * 1.3) * Math.cos((dy - cIdx) * 1.1) * 0.14;
            if (norm + wobble <= 0.98) {
              this.landTiles.set(`${center.gx + dx},${center.gy + dy}`, {
                gx: center.gx + dx,
                gy: center.gy + dy,
                bundleIdx: bIdx,
                theme: bundle.theme || this.primaryTheme,
              });
            }
          }
        }

        this.islands.push({
          slug,
          bundleId: bundle.bundleId,
          bundleName: bundle.rootEntity.name || bundle.filename,
          label: clusterMeta[slug]?.label || slug,
          color: clusterMeta[slug]?.color || (bIdx % 2 === 0 ? '#e5a246' : '#5da88c'),
          worldX: center.gx * WORLD_TILE,
          worldY: (center.gy - ry - 0.75) * WORLD_TILE,
        });

        group.forEach((entity, idx) => {
          const count = group.length;
          const spreadX = count === 1 ? 0 : ((idx / (count - 1)) - 0.5) * (rx * 1.35) * WORLD_TILE;
          const waveY = count === 1 ? 0 : ((idx % 2 === 0 ? -0.52 : 0.56) * Math.min(ry, 1.8)) * WORLD_TILE;
          const wx = center.gx * WORLD_TILE + spreadX;
          const wy = center.gy * WORLD_TILE + waveY;
          const id = entity['@id'];
          const key = sporeKey(bundle.bundleId, id);

          const lm = {
            key,
            id,
            bundleId: bundle.bundleId,
            bundleName: bundle.rootEntity.name || bundle.filename,
            entity,
            name: entity.name || id,
            role: entity['sporos:role'] || 'source',
            weight: entity['sporos:weight'] ?? 0.6,
            cluster: slug,
            sprite: entity['sporos:sprite'] || null,
            theme: bundle.theme || this.primaryTheme,
            trailOrder: entity['sporos:trailOrder'] ?? null,
            layer: entity['sporos:layer'] || 'deterministic',
            x: wx,
            y: wy,
            radius: 30,
          };
          this.landmarks.push(lm);
          this.landmarkByKey.set(key, lm);
          if (bIdx === 0 || !this.landmarkById.has(id)) {
            this.landmarkById.set(id, lm);
          }
        });
      });
    });

    // Place Fog-of-War Warp Islands on the right sea horizon for unloaded linked bundles!
    // Positioned slightly outside default center so panning right brings them into view and auto-loads!
    const unloaded = resolved?.unloadedPortals || [];
    const maxLandX = this.landmarks.reduce((m, l) => Math.max(m, l.x), 220);
    unloaded.forEach((portal, pIdx) => {
      const px = Math.max(460, maxLandX + 360);
      const py = (pIdx - (unloaded.length - 1) / 2) * 190;
      this.portals.push({
        portal,
        bundleId: portal.bundleId,
        name: portal.name || portal.bundleId,
        summary: portal.summary || 'Pan closer or click to unlock linked syllabus archipelago.',
        x: px,
        y: py,
        radius: 56,
      });
    });
  }

  build(bundle) {
    this.buildWorkspace([bundle], { bridges: [], unloadedPortals: [] });
  }

  hasLand(gx, gy) {
    return this.landTiles.has(`${gx},${gy}`);
  }

  getPortalAnchors() {
    return this.portals;
  }

  render(ctx, width, height, camera, bundles, state, timeMs, portalChargeMap = new Map()) {
    const theme = this.primaryTheme;
    const uiTheme = getActiveTheme();
    const pal = uiTheme.canvas;
    const useLightOcean = uiTheme.mode === 'light';
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    // 1. Parallax 16-bit ocean backdrop (baked PNG in dark mode, or sunlit themed SNES ocean in light skins)
    if (theme?.parallaxBg && !useLightOcean) {
      const bg = theme.parallaxBg;
      const scale = Math.max(width / bg.width, height / bg.height);
      const drawW = Math.ceil(bg.width * scale);
      const drawH = Math.ceil(bg.height * scale);
      const ox = ((-camera.x * 0.14) % drawW + drawW) % drawW;
      const oy = Math.max(-40, Math.min(40, -camera.y * 0.08));
      ctx.drawImage(bg, -ox, oy, drawW, drawH);
      if (-ox + drawW < width) ctx.drawImage(bg, -ox + drawW, oy, drawW, drawH);
    } else {
      const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
      oceanGrad.addColorStop(0, pal.overworldOcean?.[1] || PROCEDURAL_COLORS.oceanMid);
      oceanGrad.addColorStop(1, pal.overworldOcean?.[0] || PROCEDURAL_COLORS.oceanDeep);
      ctx.fillStyle = oceanGrad;
      ctx.fillRect(0, 0, width, height);
      // Subtle animated 16-bit ocean wave crests
      const waveShift = Math.floor(timeMs * 0.015) % 64;
      ctx.fillStyle = pal.overworldOcean?.[2] || PROCEDURAL_COLORS.oceanWave;
      for (let y = 76; y < height; y += 34) {
        const offset = ((y / 34) % 2 === 0 ? 0 : 32) + waveShift;
        for (let x = -64; x < width + 64; x += 88) {
          ctx.fillRect(Math.round(x + offset * 0.4), y, 16, 2);
          ctx.fillRect(Math.round(x + offset * 0.4 + 4), y - 2, 8, 2);
        }
      }
    }

    ctx.translate(width / 2 + camera.x, height / 2 + camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    // 2. Auto-tiled biome islands (using baked Wang tileset or crisp themed procedural pixel tile)
    for (const tile of this.landTiles.values()) {
      const { gx, gy, theme: tileTheme } = tile;
      const mask =
        (this.hasLand(gx, gy - 1) ? 1 : 0) |
        (this.hasLand(gx + 1, gy) ? 2 : 0) |
        (this.hasLand(gx, gy + 1) ? 4 : 0) |
        (this.hasLand(gx - 1, gy) ? 8 : 0);

      const wx = gx * WORLD_TILE - WORLD_TILE / 2;
      const wy = gy * WORLD_TILE - WORLD_TILE / 2;

      if (tileTheme?.tileset && !useLightOcean) {
        ctx.drawImage(
          tileTheme.tileset,
          mask * TILE_PX, 0, TILE_PX, TILE_PX,
          wx, wy, WORLD_TILE, WORLD_TILE
        );
      } else {
        drawProceduralTile(ctx, wx, wy, WORLD_TILE, mask, gx, gy, pal);
      }
    }

    // 3. Internal semantic dashed paths
    ctx.save();
    ctx.setLineDash([4, 7]);
    for (const lm of this.landmarks) {
      for (const rel of lm.entity['sporos:relations'] || []) {
        if (rel.targetBundle) continue;
        const target = this.landmarkByKey.get(sporeKey(lm.bundleId, rel.target));
        if (!target) continue;
        const isHi = state.selectedKey === lm.key || state.selectedKey === target.key ||
                     state.hoveredKey === lm.key || state.hoveredKey === target.key;
        ctx.strokeStyle = isHi ? (pal.overworldLinkHi || '#f7d674') : (pal.overworldLink || 'rgba(244, 236, 216, 0.25)');
        ctx.lineWidth = isHi ? 3 : 1.5;
        ctx.beginPath();
        ctx.moveTo(lm.x, lm.y);
        ctx.lineTo(target.x, target.y);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 4. Per-bundle Guided Trail stepping stones
    const byBundle = new Map();
    for (const lm of this.landmarks) {
      if (lm.trailOrder === null) continue;
      if (!byBundle.has(lm.bundleId)) byBundle.set(lm.bundleId, []);
      byBundle.get(lm.bundleId).push(lm);
    }
    for (const trail of byBundle.values()) {
      trail.sort((a, b) => a.trailOrder - b.trailOrder);
      for (let i = 0; i < trail.length - 1; i++) {
        drawSteppingStonePath(ctx, trail[i].x, trail[i].y, trail[i + 1].x, trail[i + 1].y, '#f7d674', 16, false, timeMs);
      }
    }

    // 5. Animated Cross-Sea Bridges connecting linked .sporos archipelagos (or stretching toward Warp Portals!)
    const activeKey = state.hoveredKey || state.selectedKey;
    for (const br of this.bridges) {
      const fromLm = this.landmarkByKey.get(br.fromKey);
      if (!fromLm) continue;
      const toLm = this.landmarkByKey.get(br.toKey);
      const portalObj = !toLm ? this.portals.find((p) => p.bundleId === br.toBundleId) : null;
      const dest = toLm || portalObj;
      if (!dest) continue;

      const isHi = activeKey && (br.fromKey === activeKey || br.toKey === activeKey);
      const color = toLm ? (isHi ? '#ffe794' : '#e8a848') : 'rgba(107, 163, 190, 0.65)';
      drawOceanBridgeArc(ctx, fromLm.x, fromLm.y, dest.x, dest.y, color, isHi, !toLm, timeMs);
    }

    // 6. Island biome banners
    ctx.font = 'bold 10.5px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    for (const isl of this.islands) {
      const label = isl.label.toUpperCase();
      const tw = ctx.measureText(label).width + 16;
      ctx.fillStyle = 'rgba(13, 26, 38, 0.88)';
      ctx.fillRect(Math.round(isl.worldX - tw / 2), Math.round(isl.worldY - 12), Math.round(tw), 20);
      ctx.strokeStyle = isl.color;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(Math.round(isl.worldX - tw / 2), Math.round(isl.worldY - 12), Math.round(tw), 20);
      ctx.fillStyle = '#f4ecd8';
      ctx.fillText(label, isl.worldX, isl.worldY + 2);
    }

    // 7. Clickable 32x32 Landmark Sprites
    const bob = Math.sin(timeMs * 0.004) * 2.2;
    for (const lm of this.landmarks) {
      const isSelected = state.selectedKey === lm.key;
      const isHovered = state.hoveredKey === lm.key;
      const size = isSelected ? 64 : (lm.role === 'seed' ? 60 : 52);
      const yOffset = isSelected ? bob * 1.4 - 4 : (isHovered ? -3 : 0);

      // Mario-World level disc
      ctx.fillStyle = isSelected ? '#f7d674' : '#e8a848';
      ctx.beginPath();
      ctx.ellipse(lm.x, lm.y + 15, 14, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0d1a26';
      ctx.lineWidth = 2;
      ctx.stroke();

      const spriteRect = lm.theme?.spritesMeta?.sprites?.[lm.sprite];
      if (lm.theme?.sprites && spriteRect) {
        ctx.drawImage(
          lm.theme.sprites,
          spriteRect.x, spriteRect.y, spriteRect.w, spriteRect.h,
          Math.round(lm.x - size / 2),
          Math.round(lm.y - size / 2 - 8 + yOffset),
          size, size
        );
      } else {
        drawProceduralLandmarkSprite(ctx, lm.x, lm.y - 6 + yOffset, lm.role, lm.id);
      }

      if (lm.trailOrder !== null) {
        ctx.fillStyle = '#0d1a26';
        ctx.fillRect(Math.round(lm.x + 13), Math.round(lm.y - 25), 18, 15);
        ctx.strokeStyle = '#f7d674';
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(lm.x + 13), Math.round(lm.y - 25), 18, 15);
        ctx.fillStyle = '#f7d674';
        ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(String(lm.trailOrder), lm.x + 22, lm.y - 14);
      }

      const shortName = lm.name.length > 24 ? lm.name.slice(0, 22) + '…' : lm.name;
      ctx.font = '600 10.5px ui-sans-serif, system-ui, sans-serif';
      const lw = ctx.measureText(shortName).width + 12;
      ctx.fillStyle = isSelected ? 'rgba(232, 168, 72, 0.95)' : 'rgba(13, 26, 38, 0.86)';
      ctx.fillRect(Math.round(lm.x - lw / 2), Math.round(lm.y + 23), Math.round(lw), 18);
      ctx.fillStyle = isSelected ? '#12100e' : '#f4ecd8';
      ctx.fillText(shortName, lm.x, lm.y + 35);

      if (state.xray) {
        ctx.font = '9.5px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = '#72b86e';
        ctx.fillText(`w=${lm.weight} · ${lm.layer.toUpperCase()}`, lm.x, lm.y - 30);
      }
    }

    // 8. Fog-of-War Warp Islands (Lazy-Loading Linked Syllabi)
    for (const p of this.portals) {
      const charge = portalChargeMap.get(p.bundleId) || 0;
      const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.005);

      ctx.save();
      ctx.translate(p.x, p.y);
      // Misty sea halo
      ctx.fillStyle = `rgba(107, 163, 190, ${0.12 + pulse * 0.08})`;
      ctx.beginPath();
      ctx.ellipse(0, 4, 58, 34, 0, 0, Math.PI * 2);
      ctx.fill();

      // Pixel warp ring
      ctx.strokeStyle = '#6ba3be';
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Auto-load radial charge arc when brought into viewport!
      if (charge > 0) {
        ctx.strokeStyle = '#f7d674';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 38, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, charge));
        ctx.stroke();
      }

      // Warp star glyph
      ctx.fillStyle = '#f7d674';
      ctx.fillRect(-4, -12, 8, 24);
      ctx.fillRect(-12, -4, 24, 8);
      ctx.fillStyle = '#f4ecd8';
      ctx.fillRect(-4, -4, 8, 8);

      ctx.font = 'bold 10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#9dd0e8';
      ctx.fillText(charge > 0 ? 'UNLOCKING SYLLABUS…' : 'LINKED WORLD PORTAL', 0, -44);

      ctx.font = '600 11.5px ui-sans-serif, system-ui, sans-serif';
      const lbl = p.name;
      const lw = ctx.measureText(lbl).width + 14;
      ctx.fillStyle = 'rgba(13, 26, 38, 0.92)';
      ctx.fillRect(-lw / 2, 42, lw, 20);
      ctx.strokeStyle = '#6ba3be';
      ctx.lineWidth = 1;
      ctx.strokeRect(-lw / 2, 42, lw, 20);
      ctx.fillStyle = '#f4ecd8';
      ctx.fillText(lbl, 0, 56);
      ctx.restore();
    }

    // 9. Student Whiteboard Draft Spores as 16-bit Camp Flags
    const flagRect = theme?.spritesMeta?.sprites?.camp_flag;
    for (const draft of state.draftSpores) {
      if (theme?.sprites && flagRect) {
        ctx.drawImage(
          theme.sprites,
          flagRect.x, flagRect.y, flagRect.w, flagRect.h,
          Math.round(draft.x - 20), Math.round(draft.y - 28), 40, 40
        );
      } else {
        ctx.fillStyle = '#f4ecd8';
        ctx.fillRect(Math.round(draft.x - 2), Math.round(draft.y - 22), 3, 24);
        ctx.fillStyle = '#d96b43';
        ctx.fillRect(Math.round(draft.x + 1), Math.round(draft.y - 22), 14, 10);
      }
      ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
      const lbl = draft.title || 'Draft Note';
      const lw = ctx.measureText(lbl).width + 10;
      ctx.fillStyle = 'rgba(217, 107, 67, 0.92)';
      ctx.fillRect(Math.round(draft.x - lw / 2), Math.round(draft.y + 12), Math.round(lw), 17);
      ctx.fillStyle = '#12100e';
      ctx.fillText(lbl, draft.x, draft.y + 24);
    }

    ctx.restore();
  }

  hitTest(worldX, worldY) {
    for (let i = this.landmarks.length - 1; i >= 0; i--) {
      const lm = this.landmarks[i];
      if (Math.hypot(worldX - lm.x, worldY - lm.y) <= lm.radius + 8) return lm;
    }
    return null;
  }

  hitTestPortal(worldX, worldY) {
    for (const p of this.portals) {
      if (Math.hypot(worldX - p.x, worldY - p.y) <= p.radius + 8) return p;
    }
    return null;
  }
}

function drawProceduralTile(ctx, x, y, s, mask, gx, gy, pal = null) {
  const hasN = (mask & 1) !== 0;
  const hasE = (mask & 2) !== 0;
  const hasS = (mask & 4) !== 0;
  const hasW = (mask & 8) !== 0;
  const border = 4;

  const grassDark = pal?.overworldGrass?.[0] || PROCEDURAL_COLORS.grassDark;
  const grassMid = pal?.overworldGrass?.[1] || PROCEDURAL_COLORS.grassMid;
  const grassBright = pal?.overworldGrass?.[2] || PROCEDURAL_COLORS.grassBright;
  const sandLight = pal?.overworldSand?.[0] || PROCEDURAL_COLORS.sandLight;

  // Base meadow fill
  ctx.fillStyle = ((gx * 7 + gy * 13) & 3) === 0 ? grassDark : grassMid;
  ctx.fillRect(x, y, s, s);
  if (((gx * 11 + gy * 5) & 7) === 0) {
    ctx.fillStyle = grassBright;
    ctx.fillRect(x + 8, y + 10, 4, 4);
  }
  // Exposed shorelines get warm sand + foam rim
  ctx.fillStyle = sandLight;
  if (!hasN) ctx.fillRect(x, y, s, border);
  if (!hasS) ctx.fillRect(x, y + s - border, s, border);
  if (!hasW) ctx.fillRect(x, y, border, s);
  if (!hasE) ctx.fillRect(x + s - border, y, border, s);
}

function drawProceduralLandmarkSprite(ctx, cx, cy, role, id) {
  const x = Math.round(cx);
  const y = Math.round(cy);
  ctx.fillStyle = '#0d1a26';
  ctx.fillRect(x - 14, y - 14, 28, 28);
  const isGeometry = id.includes('triangle') || id.includes('trig') || id.includes('vector') || id.includes('wave') || id.includes('area');
  ctx.fillStyle = role === 'seed' ? '#f7d674' : isGeometry ? '#5da88c' : '#d9774a';
  ctx.fillRect(x - 12, y - 12, 24, 24);
  ctx.fillStyle = '#14202b';
  ctx.fillRect(x - 8, y - 8, 16, 16);
  // Crisp pixel glyph inside
  ctx.fillStyle = '#f4ecd8';
  if (id.includes('roof') || id.includes('triangle')) {
    ctx.fillRect(x - 5, y + 3, 11, 2);
    ctx.fillRect(x - 5, y - 5, 2, 10);
    ctx.fillRect(x - 3, y - 3, 2, 2);
    ctx.fillRect(x - 1, y - 1, 2, 2);
    ctx.fillRect(x + 1, y + 1, 2, 2);
  } else if (id.includes('solar') || id.includes('trig')) {
    ctx.fillStyle = '#f7d674';
    ctx.fillRect(x - 4, y - 5, 8, 6);
    ctx.fillStyle = '#6ba3be';
    ctx.fillRect(x - 6, y + 2, 12, 3);
  } else if (id.includes('wave') || id.includes('synth')) {
    ctx.fillRect(x - 6, y, 3, 2);
    ctx.fillRect(x - 3, y - 4, 3, 4);
    ctx.fillRect(x, y, 3, 4);
    ctx.fillRect(x + 3, y - 2, 3, 2);
  } else if (id.includes('pizza') || id.includes('area')) {
    ctx.fillStyle = '#f7d674';
    ctx.fillRect(x - 4, y - 4, 8, 8);
    ctx.fillStyle = '#d96b43';
    ctx.fillRect(x - 2, y - 2, 4, 4);
  } else {
    ctx.fillRect(x - 2, y - 5, 4, 10);
    ctx.fillRect(x - 5, y - 2, 10, 4);
  }
}

function drawSteppingStonePath(ctx, x1, y1, x2, y2, color, stepPx) {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const dots = Math.max(4, Math.floor(dist / stepPx));
  for (let d = 1; d < dots; d++) {
    const t = d / dots;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    ctx.fillStyle = '#0d1a26';
    ctx.fillRect(Math.round(px - 3), Math.round(py - 3), 6, 6);
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(px - 2), Math.round(py - 2), 4, 4);
  }
}

function drawOceanBridgeArc(ctx, x1, y1, x2, y2, color, highlighted, isPortal, timeMs) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 - Math.min(95, Math.hypot(x2 - x1, y2 - y1) * 0.16);
  const steps = Math.max(10, Math.floor(Math.hypot(x2 - x1, y2 - y1) / 18));
  const animPhase = (timeMs * 0.004) % 1;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(mx, my, x2, y2);
  ctx.strokeStyle = highlighted ? 'rgba(247, 214, 116, 0.72)' : 'rgba(232, 168, 72, 0.28)';
  ctx.lineWidth = highlighted ? 4 : 2;
  if (isPortal) ctx.setLineDash([6, 6]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Marching glowing Mario-World sea-bridge stones
  for (let i = 1; i < steps; i++) {
    const t = (i + animPhase) / (steps + 1);
    const mt = 1 - t;
    const px = mt * mt * x1 + 2 * mt * t * mx + t * t * x2;
    const py = mt * mt * y1 + 2 * mt * t * my + t * t * y2;
    const sz = highlighted ? 5 : 3.5;
    ctx.fillStyle = '#0d1a26';
    ctx.fillRect(Math.round(px - sz / 2 - 1), Math.round(py - sz / 2 - 1), sz + 2, sz + 2);
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(px - sz / 2), Math.round(py - sz / 2), sz, sz);
  }
  ctx.restore();
}
