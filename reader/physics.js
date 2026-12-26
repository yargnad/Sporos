/**
 * Spore Spill 2D Force-Directed Physics Engine (Single & Multi-Bundle Constellations).
 * Supports multiple .sporos bundles orbiting side-by-side with live cross-bundle bridges,
 * and records per-node force vectors for Glass-Box X-Ray Mode.
 * License: AGPL-3.0
 */

const BUNDLE_RING_COLORS = ['#e5a246', '#5da88c', '#d9774a', '#6ba3be'];

export class SporePhysics {
  constructor() {
    this.nodes = [];
    this.edges = [];       // internal + cross-bundle edges
    this.nodeByKey = new Map();
    this.nodeById = new Map(); // shorthand for primary bundle / Attract Mode
    this.gathered = false;
    this.constellations = new Map(); // bundleId -> { cx, cy, label, color }
  }

  /**
   * Loads one or more .sporos bundles into the 2D tabletop simulation.
   */
  loadWorkspace(bundles) {
    this.nodes = [];
    this.edges = [];
    this.nodeByKey.clear();
    this.nodeById.clear();
    this.constellations.clear();
    this.gathered = false;

    const multi = bundles.length > 1;
    const bundleSpread = bundles.length === 2 ? 275 : 310;

    bundles.forEach((bundle, bIdx) => {
      const bAngle = bundles.length === 2
        ? (bIdx === 0 ? Math.PI : 0)
        : (bIdx / Math.max(1, bundles.length)) * Math.PI * 2 - Math.PI / 2;
      const cx = multi ? Math.cos(bAngle) * bundleSpread : 0;
      const cy = multi ? Math.sin(bAngle) * (bundles.length === 2 ? 0 : 210) : 0;
      const bColor = BUNDLE_RING_COLORS[bIdx % BUNDLE_RING_COLORS.length];

      this.constellations.set(bundle.bundleId, {
        bundleId: bundle.bundleId,
        label: bundle.rootEntity.name || bundle.filename,
        cx,
        cy,
        color: bColor,
      });

      const clusterMeta = bundle.manifest['sporos:clusters'] || {};
      const clusters = [...new Set([
        ...Object.keys(clusterMeta),
        ...bundle.spores.map((s) => s['sporos:cluster'] || 'general'),
      ])];
      const clusterAnchors = new Map();
      clusters.forEach((slug, cIdx) => {
        const ang = (cIdx / Math.max(1, clusters.length)) * Math.PI * 2 - Math.PI / 2;
        const r = multi ? 145 : 230;
        clusterAnchors.set(slug, {
          x: cx + Math.cos(ang) * r,
          y: cy + Math.sin(ang) * (r * 0.8),
          angle: ang,
        });
      });

      bundle.spores.forEach((entity, idx) => {
        const id = entity['@id'];
        const key = `${bundle.bundleId}::${id}`;
        const role = entity['sporos:role'] || 'source';
        const weight = typeof entity['sporos:weight'] === 'number' ? entity['sporos:weight'] : 0.6;
        const cluster = entity['sporos:cluster'] || 'general';
        const isSeed = role === 'seed';
        const color = clusterMeta[cluster]?.color || bColor;

        const node = {
          key,
          id,
          bundleId: bundle.bundleId,
          bundleName: bundle.rootEntity.name || bundle.filename,
          entity,
          name: entity.name || id,
          role,
          weight,
          cluster,
          color,
          trailOrder: entity['sporos:trailOrder'] ?? null,
          layer: entity['sporos:layer'] || 'deterministic',
          isSeed,
          radius: isSeed ? (multi ? 36 : 44) : Math.round((multi ? 20 : 24) + weight * (multi ? 11 : 16)),
          originX: cx,
          originY: cy,
          anchor: clusterAnchors.get(cluster) || { x: cx, y: cy, angle: 0 },
          x: cx,
          y: cy,
          vx: 0,
          vy: 0,
          dragging: false,
          forces: { gx: 0, gy: 0, sx: 0, sy: 0, rx: 0, ry: 0 },
        };

        this.nodes.push(node);
        this.nodeByKey.set(key, node);
        if (bIdx === 0 || !this.nodeById.has(id)) {
          this.nodeById.set(id, node);
        }
      });
    });

    // Wire internal edges AND live cross-bundle foreign-key bridges
    for (const node of this.nodes) {
      for (const rel of node.entity['sporos:relations'] || []) {
        const targetBundle = rel.targetBundle || node.bundleId;
        const targetKey = `${targetBundle}::${rel.target}`;
        const target = this.nodeByKey.get(targetKey);
        if (!target) continue;
        this.edges.push({
          source: node,
          target,
          type: rel.type,
          strength: rel.strength ?? 0.6,
          label: rel.label || rel.type,
          transmutation: rel.transmutation || null,
          crossBundle: Boolean(rel.targetBundle && rel.targetBundle !== node.bundleId),
        });
      }
    }

    this.ejectFromSeed();
  }

  // Backward-compatible single-bundle loader
  load(bundle) {
    this.loadWorkspace([bundle]);
  }

  ejectFromSeed() {
    this.gathered = false;
    const multi = this.constellations.size > 1;
    this.nodes.forEach((node, idx) => {
      if (node.isSeed) {
        node.x = node.originX;
        node.y = node.originY;
        node.vx = 0;
        node.vy = 0;
        return;
      }
      const spread = ((idx % 5) - 2) * 0.36;
      const angle = (node.anchor?.angle || 0) + spread + idx * 0.14;
      const speed = (multi ? 7.5 : 11) + (1.0 - node.weight) * (multi ? 8 : 14);
      node.x = node.originX + Math.cos(angle) * 10;
      node.y = node.originY + Math.sin(angle) * 10;
      node.vx = Math.cos(angle) * speed;
      node.vy = Math.sin(angle) * speed;
    });
  }

  gatherToSeed() {
    this.gathered = true;
  }

  step(dt = 1) {
    const clampedDt = Math.min(dt, 1.5);
    const multi = this.constellations.size > 1;

    for (const n of this.nodes) {
      n.forces.gx = 0;
      n.forces.gy = 0;
      n.forces.sx = 0;
      n.forces.sy = 0;
      n.forces.rx = 0;
      n.forces.ry = 0;
    }

    if (this.gathered) {
      for (const n of this.nodes) {
        if (n.dragging) continue;
        const fx = (n.originX - n.x) * 0.08;
        const fy = (n.originY - n.y) * 0.08;
        n.forces.gx = fx;
        n.forces.gy = fy;
        n.vx = (n.vx + fx * clampedDt) * 0.82;
        n.vy = (n.vy + fy * clampedDt) * 0.82;
        n.x += n.vx * clampedDt;
        n.y += n.vy * clampedDt;
      }
      return;
    }

    // 1. Radial gravity around each bundle's constellation seed + cluster sector pull
    for (const n of this.nodes) {
      if (n.dragging) continue;
      if (n.isSeed) {
        const fx = (n.originX - n.x) * 0.14;
        const fy = (n.originY - n.y) * 0.14;
        n.forces.gx = fx;
        n.forces.gy = fy;
        n.vx += fx * clampedDt;
        n.vy += fy * clampedDt;
        continue;
      }

      const dx = n.x - n.originX;
      const dy = n.y - n.originY;
      const dist = Math.hypot(dx, dy) || 1;
      const baseR = multi ? 92 : 115;
      const spreadR = multi ? 135 : 245;
      const targetRadius = baseR + (1 - n.weight) * spreadR;
      const radialPull = (targetRadius - dist) * 0.012;
      const gx = (dx / dist) * radialPull;
      const gy = (dy / dist) * radialPull;

      const cx = ((n.anchor?.x ?? n.originX) - n.x) * 0.0045;
      const cy = ((n.anchor?.y ?? n.originY) - n.y) * 0.0045;

      n.forces.gx = gx + cx;
      n.forces.gy = gy + cy;
      n.vx += n.forces.gx * clampedDt;
      n.vy += n.forces.gy * clampedDt;
    }

    // 2. Semantic spring tethers (internal stronger, cross-bundle gentler so constellations stay distinct)
    for (const edge of this.edges) {
      const { source, target, strength, crossBundle } = edge;
      const dx = target.x - source.x;
      const dy = target.y - source.y;
      const dist = Math.hypot(dx, dy) || 1;
      const restLen = crossBundle ? 310 : (multi ? 115 : 145) + (1 - strength) * 65;
      const k = (crossBundle ? 0.0012 : 0.0055) * strength;
      const force = (dist - restLen) * k;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;

      if (!source.dragging && !source.isSeed) {
        source.forces.sx += fx;
        source.forces.sy += fy;
        source.vx += fx * clampedDt;
        source.vy += fy * clampedDt;
      }
      if (!target.dragging && !target.isSeed) {
        target.forces.sx -= fx;
        target.forces.sy -= fy;
        target.vx -= fx * clampedDt;
        target.vy -= fy * clampedDt;
      }
    }

    // 3. Pairwise repulsion & collision separation
    for (let i = 0; i < this.nodes.length; i++) {
      const a = this.nodes[i];
      for (let j = i + 1; j < this.nodes.length; j++) {
        const b = this.nodes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        const sameBundle = a.bundleId === b.bundleId;
        const minGap = a.radius + b.radius + (sameBundle ? 48 : 64);

        if (dist < (multi ? 220 : 280)) {
          const rep = (1 - dist / (multi ? 220 : 280)) * (sameBundle ? 0.85 : 0.65);
          const rx = (dx / dist) * rep;
          const ry = (dy / dist) * rep;
          if (!a.dragging && !a.isSeed) {
            a.forces.rx -= rx;
            a.forces.ry -= ry;
            a.vx -= rx * clampedDt;
            a.vy -= ry * clampedDt;
          }
          if (!b.dragging && !b.isSeed) {
            b.forces.rx += rx;
            b.forces.ry += ry;
            b.vx += rx * clampedDt;
            b.vy += ry * clampedDt;
          }
        }

        if (dist < minGap) {
          const push = (minGap - dist) * 0.065;
          const px = (dx / dist) * push;
          const py = (dy / dist) * push;
          if (!a.dragging && !a.isSeed) {
            a.vx -= px * clampedDt;
            a.vy -= py * clampedDt;
          }
          if (!b.dragging && !b.isSeed) {
            b.vx += px * clampedDt;
            b.vy += py * clampedDt;
          }
        }
      }
    }

    // 4. Integrate with warm damping
    for (const n of this.nodes) {
      if (n.dragging) {
        n.vx = 0;
        n.vy = 0;
        continue;
      }
      n.vx *= 0.89;
      n.vy *= 0.89;
      n.x += n.vx * clampedDt;
      n.y += n.vy * clampedDt;
    }
  }

  hitTest(worldX, worldY) {
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      if (Math.hypot(worldX - n.x, worldY - n.y) <= n.radius + 8) return n;
    }
    return null;
  }
}
