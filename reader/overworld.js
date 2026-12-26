/**
 * 16-Bit Overworld Renderer (Super Mario World style).
 * Deterministically converts manifest clusters into 4-bit Wang/bitmask auto-tiled islands,
 * draws baked parallax backdrops and 32x32 pixel-art landmarks with crisp nearest-neighbor scaling,
 * and connects sporos:trailOrder stops with dotted overworld trails.
 * License: AGPL-3.0
 */

const TILE_PX = 16;
const WORLD_TILE = 28; // crisp pixel scale balanced for 1280x720 viewports

export class OverworldRenderer {
  constructor() {
    this.landmarks = [];
    this.landmarkById = new Map();
    this.landTiles = new Set(); // "gx,gy"
    this.islands = [];
  }

  build(bundle) {
    this.landmarks = [];
    this.landmarkById.clear();
    this.landTiles.clear();
    this.islands = [];

    const clusterMeta = bundle.manifest['sporos:clusters'] || {};
    const clusterOrder = [...new Set([
      ...Object.keys(clusterMeta),
      ...bundle.spores.map((s) => s['sporos:cluster'] || 'general'),
    ])];

    // Group spores by cluster
    const byCluster = new Map();
    for (const slug of clusterOrder) byCluster.set(slug, []);
    for (const s of bundle.spores) {
      const slug = s['sporos:cluster'] || 'general';
      if (!byCluster.has(slug)) byCluster.set(slug, []);
      byCluster.get(slug).push(s);
    }

    // Balanced archipelago grid coordinates so all 4 biomes stay cleanly framed
    const islandCenters = [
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

      const center = islandCenters[cIdx % islandCenters.length];
      const rx = Math.max(3, Math.ceil(group.length * 1.25) + 1);
      const ry = Math.max(2, Math.ceil(group.length * 0.7) + 1);

      // Paint organic island footprint on tile grid
      for (let dy = -ry; dy <= ry; dy++) {
        for (let dx = -rx; dx <= rx; dx++) {
          const norm = (dx * dx) / ((rx + 0.35) * (rx + 0.35)) + (dy * dy) / ((ry + 0.35) * (ry + 0.35));
          const wobble = Math.sin((dx + cIdx * 3) * 1.3) * Math.cos((dy - cIdx) * 1.1) * 0.14;
          if (norm + wobble <= 0.98) {
            this.landTiles.add(`${center.gx + dx},${center.gy + dy}`);
          }
        }
      }

      this.islands.push({
        slug,
        label: clusterMeta[slug]?.label || slug,
        color: clusterMeta[slug]?.color || '#e5a246',
        worldX: center.gx * WORLD_TILE,
        worldY: (center.gy - ry - 0.7) * WORLD_TILE,
      });

      // Position landmarks with generous horizontal & staggered vertical breathing room
      group.forEach((entity, idx) => {
        const count = group.length;
        const spreadX = count === 1 ? 0 : ((idx / (count - 1)) - 0.5) * (rx * 1.38) * WORLD_TILE;
        const waveY = count === 1 ? 0 : ((idx % 2 === 0 ? -0.58 : 0.62) * Math.min(ry, 1.9)) * WORLD_TILE;
        const wx = center.gx * WORLD_TILE + spreadX;
        const wy = center.gy * WORLD_TILE + waveY;

        const lm = {
          id: entity['@id'],
          entity,
          name: entity.name || entity['@id'],
          role: entity['sporos:role'] || 'source',
          weight: entity['sporos:weight'] ?? 0.6,
          cluster: slug,
          sprite: entity['sporos:sprite'] || 'seed_shrine',
          trailOrder: entity['sporos:trailOrder'] ?? null,
          layer: entity['sporos:layer'] || 'deterministic',
          x: wx,
          y: wy,
          radius: 30,
        };
        this.landmarks.push(lm);
        this.landmarkById.set(lm.id, lm);
      });
    });
  }

  hasLand(gx, gy) {
    return this.landTiles.has(`${gx},${gy}`);
  }

  /**
   * Renders the full 16-bit Overworld onto the Canvas2D context.
   */
  render(ctx, width, height, camera, bundle, state, timeMs) {
    const theme = bundle.theme;
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    // 1. Parallax 16-bit twilight ocean & mountain backdrop
    if (theme?.parallaxBg) {
      const bg = theme.parallaxBg;
      const scale = Math.max(width / bg.width, height / bg.height);
      const drawW = Math.ceil(bg.width * scale);
      const drawH = Math.ceil(bg.height * scale);
      const ox = ((-camera.x * 0.14) % drawW + drawW) % drawW;
      const oy = Math.max(-40, Math.min(40, -camera.y * 0.08));
      ctx.drawImage(bg, -ox, oy, drawW, drawH);
      if (-ox + drawW < width) {
        ctx.drawImage(bg, -ox + drawW, oy, drawW, drawH);
      }
    } else {
      ctx.fillStyle = '#102536';
      ctx.fillRect(0, 0, width, height);
    }

    // World transform
    ctx.translate(width / 2 + camera.x, height / 2 + camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    // 2. Deterministic 4-bit Wang/bitmask auto-tiled islands
    if (theme?.tileset) {
      for (const key of this.landTiles) {
        const [gx, gy] = key.split(',').map(Number);
        const mask =
          (this.hasLand(gx, gy - 1) ? 1 : 0) |
          (this.hasLand(gx + 1, gy) ? 2 : 0) |
          (this.hasLand(gx, gy + 1) ? 4 : 0) |
          (this.hasLand(gx - 1, gy) ? 8 : 0);

        const wx = gx * WORLD_TILE - WORLD_TILE / 2;
        const wy = gy * WORLD_TILE - WORLD_TILE / 2;
        ctx.drawImage(
          theme.tileset,
          mask * TILE_PX, 0, TILE_PX, TILE_PX,
          wx, wy, WORLD_TILE, WORLD_TILE
        );
      }
    }

    // 3. Secondary conceptual links (subtle dashed water/land trails)
    ctx.save();
    ctx.setLineDash([4, 7]);
    ctx.lineWidth = 2;
    for (const lm of this.landmarks) {
      for (const rel of lm.entity['sporos:relations'] || []) {
        const target = this.landmarkById.get(rel.target);
        if (!target) continue;
        const isHighlighted = state.highlightTether &&
          ((state.highlightTether.from === lm.id && state.highlightTether.to === target.id) ||
           (state.highlightTether.to === lm.id && state.highlightTether.from === target.id));
        ctx.strokeStyle = isHighlighted ? '#f7d674' : 'rgba(244, 236, 216, 0.28)';
        ctx.lineWidth = isHighlighted ? 3.5 : 1.75;
        ctx.beginPath();
        ctx.moveTo(lm.x, lm.y);
        ctx.lineTo(target.x, target.y);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 4. Classic Mario World dotted Guided Trail (sporos:trailOrder 1 -> 2 -> 3...)
    const trail = this.landmarks
      .filter((l) => l.trailOrder !== null)
      .sort((a, b) => a.trailOrder - b.trailOrder);

    for (let i = 0; i < trail.length - 1; i++) {
      const a = trail[i];
      const b = trail[i + 1];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const dots = Math.max(4, Math.floor(dist / 16));
      for (let d = 1; d < dots; d++) {
        const t = d / dots;
        const px = a.x + (b.x - a.x) * t;
        const py = a.y + (b.y - a.y) * t;
        ctx.fillStyle = '#0d1a26';
        ctx.fillRect(Math.round(px - 3), Math.round(py - 3), 6, 6);
        ctx.fillStyle = '#f7d674';
        ctx.fillRect(Math.round(px - 2), Math.round(py - 2), 4, 4);
      }
    }

    // 5. Island biome banners
    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    for (const isl of this.islands) {
      const label = isl.label.toUpperCase();
      const tw = ctx.measureText(label).width + 16;
      ctx.fillStyle = 'rgba(13, 26, 38, 0.86)';
      ctx.fillRect(Math.round(isl.worldX - tw / 2), Math.round(isl.worldY - 12), Math.round(tw), 20);
      ctx.strokeStyle = isl.color;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(Math.round(isl.worldX - tw / 2), Math.round(isl.worldY - 12), Math.round(tw), 20);
      ctx.fillStyle = '#f4ecd8';
      ctx.fillText(label, isl.worldX, isl.worldY + 2);
    }

    // 6. Clickable 32x32 Landmark Sprites
    const bob = Math.sin(timeMs * 0.004) * 2.2;
    for (const lm of this.landmarks) {
      const isSelected = state.selectedId === lm.id;
      const isHovered = state.hoveredId === lm.id;
      const size = isSelected ? 68 : (lm.role === 'seed' ? 64 : 56);
      const yOffset = isSelected ? bob * 1.5 - 4 : (isHovered ? -3 : 0);

      // Level node base disc (Mario World level dot)
      ctx.fillStyle = isSelected ? '#f7d674' : '#e8a848';
      ctx.beginPath();
      ctx.ellipse(lm.x, lm.y + 16, 15, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0d1a26';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Pixel-art landmark sprite from theme/sprites.png
      const spriteRect = theme?.spritesMeta?.sprites?.[lm.sprite];
      if (theme?.sprites && spriteRect) {
        ctx.drawImage(
          theme.sprites,
          spriteRect.x, spriteRect.y, spriteRect.w, spriteRect.h,
          Math.round(lm.x - size / 2),
          Math.round(lm.y - size / 2 - 8 + yOffset),
          size,
          size
        );
      }

      // Trail number badge
      if (lm.trailOrder !== null) {
        ctx.fillStyle = '#0d1a26';
        ctx.fillRect(Math.round(lm.x + 14), Math.round(lm.y - 26), 18, 16);
        ctx.strokeStyle = '#f7d674';
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(lm.x + 14), Math.round(lm.y - 26), 18, 16);
        ctx.fillStyle = '#f7d674';
        ctx.font = 'bold 10px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(String(lm.trailOrder), lm.x + 23, lm.y - 14);
      }

      // Landmark caption
      const shortName = lm.name.length > 26 ? lm.name.slice(0, 24) + '…' : lm.name;
      ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
      const lw = ctx.measureText(shortName).width + 12;
      ctx.fillStyle = isSelected ? 'rgba(232, 168, 72, 0.94)' : 'rgba(13, 26, 38, 0.85)';
      ctx.fillRect(Math.round(lm.x - lw / 2), Math.round(lm.y + 24), Math.round(lw), 19);
      ctx.fillStyle = isSelected ? '#12100e' : '#f4ecd8';
      ctx.fillText(shortName, lm.x, lm.y + 37);

      // X-Ray overlay badge on landmarks
      if (state.xray) {
        ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = '#72b86e';
        ctx.fillText(`w=${lm.weight} · ${lm.layer.toUpperCase()}`, lm.x, lm.y - 32);
      }
    }

    // 7. Student Whiteboard Draft Spores rendered as 16-bit Camp Flags!
    const flagRect = theme?.spritesMeta?.sprites?.camp_flag;
    for (const draft of state.draftSpores) {
      if (theme?.sprites && flagRect) {
        ctx.drawImage(
          theme.sprites,
          flagRect.x, flagRect.y, flagRect.w, flagRect.h,
          Math.round(draft.x - 22), Math.round(draft.y - 30), 44, 44
        );
      }
      ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
      const lbl = draft.title || 'Draft Note';
      const lw = ctx.measureText(lbl).width + 10;
      ctx.fillStyle = 'rgba(217, 107, 67, 0.92)';
      ctx.fillRect(Math.round(draft.x - lw / 2), Math.round(draft.y + 14), Math.round(lw), 17);
      ctx.fillStyle = '#12100e';
      ctx.fillText(lbl, draft.x, draft.y + 26);
    }

    ctx.restore();
  }

  hitTest(worldX, worldY) {
    for (let i = this.landmarks.length - 1; i >= 0; i--) {
      const lm = this.landmarks[i];
      if (Math.hypot(worldX - lm.x, worldY - lm.y) <= lm.radius + 8) {
        return lm;
      }
    }
    return null;
  }
}
