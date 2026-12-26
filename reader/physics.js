/**
 * Spore Spill 2D Force-Directed Physics Engine (PixelSense tabletop metaphor).
 * Records per-node force vectors (gravity, spring, repulsion) for Glass-Box X-Ray Mode.
 * License: AGPL-3.0
 */

export class SporePhysics {
  constructor() {
    this.nodes = [];
    this.edges = [];
    this.nodeById = new Map();
    this.gathered = false;
    this.clusterAnchors = new Map();
  }

  load(bundle) {
    this.nodes = [];
    this.edges = [];
    this.nodeById.clear();
    this.clusterAnchors.clear();
    this.gathered = false;

    const clusters = Object.keys(bundle.manifest['sporos:clusters'] || {});
    const discoveredClusters = [...new Set([
      ...clusters,
      ...bundle.spores.map((s) => s['sporos:cluster'] || 'general'),
    ])];

    // Place gentle directional cluster anchors around the central seed
    discoveredClusters.forEach((slug, idx) => {
      const angle = (idx / Math.max(1, discoveredClusters.length)) * Math.PI * 2 - Math.PI / 2;
      this.clusterAnchors.set(slug, {
        x: Math.cos(angle) * 240,
        y: Math.sin(angle) * 185,
        angle,
      });
    });

    const clusterPalette = bundle.manifest['sporos:clusters'] || {};

    bundle.spores.forEach((entity, idx) => {
      const id = entity['@id'];
      const role = entity['sporos:role'] || 'source';
      const weight = typeof entity['sporos:weight'] === 'number' ? entity['sporos:weight'] : 0.6;
      const cluster = entity['sporos:cluster'] || 'general';
      const isSeed = role === 'seed';
      const color = clusterPalette[cluster]?.color || '#e5a246';

      const node = {
        id,
        entity,
        name: entity.name || id,
        role,
        weight,
        cluster,
        color,
        trailOrder: entity['sporos:trailOrder'] ?? null,
        layer: entity['sporos:layer'] || 'deterministic',
        isSeed,
        radius: isSeed ? 44 : Math.round(24 + weight * 16),
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        rotation: ((idx * 17) % 13 - 6) * 0.018,
        pinned: false,
        dragging: false,
        // Recorded forces for X-Ray vector visualization
        forces: { gx: 0, gy: 0, sx: 0, sy: 0, rx: 0, ry: 0 },
      };

      this.nodes.push(node);
      this.nodeById.set(id, node);
    });

    // Build semantic edges from sporos:relations
    for (const node of this.nodes) {
      const rels = node.entity['sporos:relations'] || [];
      for (const rel of rels) {
        const target = this.nodeById.get(rel.target);
        if (!target) continue;
        this.edges.push({
          source: node,
          target,
          type: rel.type,
          strength: rel.strength ?? 0.6,
          label: rel.label || rel.type,
        });
      }
    }

    this.ejectFromSeed();
  }

  /**
   * PixelSense "Spore Spill" burst: resets nodes to center and scatters them outward with organic inertia.
   */
  ejectFromSeed() {
    this.gathered = false;
    this.nodes.forEach((node, idx) => {
      if (node.isSeed) {
        node.x = 0;
        node.y = 0;
        node.vx = 0;
        node.vy = 0;
        return;
      }
      const anchor = this.clusterAnchors.get(node.cluster) || { angle: 0 };
      const spread = ((idx % 5) - 2) * 0.34;
      const angle = anchor.angle + spread + (idx * 0.13);
      const speed = 11 + (1.0 - node.weight) * 14 + (idx % 3) * 2.2;
      node.x = Math.cos(angle) * 10;
      node.y = Math.sin(angle) * 10;
      node.vx = Math.cos(angle) * speed;
      node.vy = Math.sin(angle) * speed;
    });
  }

  /**
   * Gently collapses all spores back into the central seed (used at the end of Attract Mode).
   */
  gatherToSeed() {
    this.gathered = true;
  }

  step(dt = 1) {
    const clampedDt = Math.min(dt, 1.5);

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
        const fx = -n.x * 0.08;
        const fy = -n.y * 0.08;
        n.forces.gx = fx;
        n.forces.gy = fy;
        n.vx = (n.vx + fx * clampedDt) * 0.82;
        n.vy = (n.vy + fy * clampedDt) * 0.82;
        n.x += n.vx * clampedDt;
        n.y += n.vy * clampedDt;
      }
      return;
    }

    // 1. Radial gravity weighted by sporos:weight + gentle cluster sector bias
    for (const n of this.nodes) {
      if (n.dragging) continue;
      if (n.isSeed) {
        const fx = -n.x * 0.14;
        const fy = -n.y * 0.14;
        n.forces.gx = fx;
        n.forces.gy = fy;
        n.vx += fx * clampedDt;
        n.vy += fy * clampedDt;
        continue;
      }

      const dist = Math.hypot(n.x, n.y) || 1;
      // Higher weight settles closer to center; lower weight drifts further out
      const targetRadius = 115 + (1 - n.weight) * 250;
      const radialPull = (targetRadius - dist) * 0.012;
      const gx = (n.x / dist) * radialPull;
      const gy = (n.y / dist) * radialPull;

      const anchor = this.clusterAnchors.get(n.cluster);
      let cx = 0;
      let cy = 0;
      if (anchor) {
        cx = (anchor.x - n.x) * 0.0045;
        cy = (anchor.y - n.y) * 0.0045;
      }

      n.forces.gx = gx + cx;
      n.forces.gy = gy + cy;
      n.vx += n.forces.gx * clampedDt;
      n.vy += n.forces.gy * clampedDt;
    }

    // 2. Semantic relation spring tethers
    for (const edge of this.edges) {
      const { source, target, strength } = edge;
      const dx = target.x - source.x;
      const dy = target.y - source.y;
      const dist = Math.hypot(dx, dy) || 1;
      const restLen = 145 + (1 - strength) * 75;
      const k = 0.0055 * strength;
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
        const minGap = a.radius + b.radius + 54;

        // Soft long-range repulsion
        if (dist < 280) {
          const rep = (1 - dist / 280) * 0.9;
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

        // Hard collision cushion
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

    // 4. Integrate with warm velvet damping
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
      const d = Math.hypot(worldX - n.x, worldY - n.y);
      if (d <= n.radius + 8) return n;
    }
    return null;
  }
}
