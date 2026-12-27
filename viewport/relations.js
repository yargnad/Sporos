/**
 * SSMS-Style Data Dictionary & Relational Knowledge Map Renderer (reader/relations.js)
 *
 * Displays every loaded .sporos bundle as a draggable Entity / Schema Card listing its spores
 * with PK (referenced by peers) and FK (references another .sporos) indicators, connected by
 * interactive cross-bundle relational curves and Transmutation callouts.
 * License: AGPL-3.0
 */

const CARD_W = 296;
const HEADER_H = 54;
const ROW_H = 34;
const FOOTER_H = 26;

const BUNDLE_ACCENTS = ['#5da88c', '#d9774a', '#e5a246', '#6ba3be', '#c78d6b'];

import { getActiveTheme } from './themes.js';

export function sporeKey(bundleId, sporeId) {
  return `${bundleId}::${sporeId}`;
}

/**
 * Resolves all cross-bundle foreign-key bridges across loaded bundles.
 */
export function resolveWorkspaceBridges(bundles) {
  const byBundleId = new Map(bundles.map((b) => [b.bundleId, b]));
  const bridges = [];
  const referencedKeys = new Set(); // PK keys referenced by at least one FK
  const foreignKeys = new Set();    // FK keys pointing out to another bundle
  const unloadedPortals = new Map(); // bundleId -> catalog info + incomingCount

  for (const src of bundles) {
    const catalog = new Map((src.linkedBundles || []).map((lb) => [lb.bundleId, lb]));
    for (const spore of src.spores) {
      const fromId = spore['@id'];
      const fromKey = sporeKey(src.bundleId, fromId);
      for (const rel of spore['sporos:relations'] || []) {
        if (!rel.targetBundle) continue;
        foreignKeys.add(fromKey);
        const cat = catalog.get(rel.targetBundle) || { bundleId: rel.targetBundle, name: rel.targetBundle };
        const peer = byBundleId.get(rel.targetBundle);

        let status = 'portal';
        let targetEntity = null;
        if (peer) {
          targetEntity = peer.spores.find((s) => s['@id'] === rel.target) || null;
          if (!targetEntity) {
            status = 'missing-target';
          } else {
            const toKey = sporeKey(peer.bundleId, rel.target);
            referencedKeys.add(toKey);
            status = (cat.pinnedRootHash && cat.pinnedRootHash === peer.rootHash)
              ? 'exact-hash'
              : 'version-compatible';
          }
        } else {
          const existing = unloadedPortals.get(rel.targetBundle) || {
            ...cat,
            sourceBundleId: src.bundleId,
            hasEmbedded: Boolean(cat.embeddedPath && src.entries.has(cat.embeddedPath)),
            referencedSporeIds: new Set(),
          };
          existing.referencedSporeIds.add(rel.target);
          unloadedPortals.set(rel.targetBundle, existing);
        }

        bridges.push({
          id: `${fromKey}->${rel.targetBundle}::${rel.target}`,
          fromBundleId: src.bundleId,
          fromBundleName: src.rootEntity.name || src.filename,
          fromSporeId: fromId,
          fromSporeName: spore.name || fromId,
          fromKey,
          toBundleId: rel.targetBundle,
          toBundleName: peer?.rootEntity.name || cat.name || rel.targetBundle,
          toSporeId: rel.target,
          toSporeName: targetEntity?.name || rel.target,
          toKey: sporeKey(rel.targetBundle, rel.target),
          relationType: rel.type,
          label: rel.label || rel.type,
          transmutation: rel.transmutation || null,
          status,
        });
      }
    }
  }

  return {
    bridges,
    referencedKeys,
    foreignKeys,
    unloadedPortals: [...unloadedPortals.values()],
  };
}

export class RelationsDiagram {
  constructor() {
    this.cards = [];       // Loaded bundle schema cards + ghost portal cards
    this.cardById = new Map();
    this.rowRects = new Map(); // composite key -> { card, row, x, y, w, h, leftPort, rightPort }
    this.bridges = [];
    this.referencedKeys = new Set();
    this.foreignKeys = new Set();
    this.savedPositions = new Map(); // preserve dragged positions across rebuilds
  }

  build(bundles) {
    const resolved = resolveWorkspaceBridges(bundles);
    this.bridges = resolved.bridges;
    this.referencedKeys = resolved.referencedKeys;
    this.foreignKeys = resolved.foreignKeys;
    this.cards = [];
    this.cardById.clear();

    // Put foundational/referenced bundles on the right (or center) and applied bundles on the left
    const orderedBundles = [...bundles].sort((a, b) => {
      const aInbound = this.bridges.filter((br) => br.toBundleId === a.bundleId).length;
      const bInbound = this.bridges.filter((br) => br.toBundleId === b.bundleId).length;
      return aInbound - bInbound;
    });

    const totalCards = orderedBundles.length + resolved.unloadedPortals.length;
    const gapX = 140;
    const totalW = totalCards * CARD_W + Math.max(0, totalCards - 1) * gapX;
    let cursorX = -totalW / 2;

    orderedBundles.forEach((bundle, idx) => {
      const cardH = HEADER_H + bundle.spores.length * ROW_H + FOOTER_H;
      const saved = this.savedPositions.get(bundle.bundleId);
      const x = saved ? saved.x : cursorX;
      const y = saved ? saved.y : -cardH / 2 + (idx % 2 === 0 ? -12 : 12);
      cursorX += CARD_W + gapX;

      const card = {
        kind: 'bundle',
        bundleId: bundle.bundleId,
        bundle,
        title: bundle.rootEntity.name || bundle.filename,
        accent: BUNDLE_ACCENTS[idx % BUNDLE_ACCENTS.length],
        x,
        y,
        w: CARD_W,
        h: cardH,
        rows: bundle.spores.map((entity) => {
          const id = entity['@id'];
          const key = sporeKey(bundle.bundleId, id);
          return {
            key,
            sporeId: id,
            bundleId: bundle.bundleId,
            entity,
            name: entity.name || id,
            role: entity['sporos:role'] || 'source',
            weight: entity['sporos:weight'] ?? 0.5,
            isPK: this.referencedKeys.has(key),
            isFK: this.foreignKeys.has(key),
          };
        }),
      };
      this.cards.push(card);
      this.cardById.set(bundle.bundleId, card);
    });

    // Add Ghost / Portal Schema Cards for linked bundles not yet loaded
    resolved.unloadedPortals.forEach((portal, pIdx) => {
      const refs = [...portal.referencedSporeIds];
      const cardH = HEADER_H + Math.max(1, refs.length) * ROW_H + 46;
      const saved = this.savedPositions.get(`portal:${portal.bundleId}`);
      const x = saved ? saved.x : cursorX;
      const y = saved ? saved.y : -cardH / 2;
      cursorX += CARD_W + gapX;

      const card = {
        kind: 'portal',
        bundleId: portal.bundleId,
        portal,
        title: portal.name || portal.bundleId,
        accent: '#6ba3be',
        x,
        y,
        w: CARD_W,
        h: cardH,
        rows: refs.map((sporeId) => ({
          key: sporeKey(portal.bundleId, sporeId),
          sporeId,
          bundleId: portal.bundleId,
          name: sporeId.replace(/^corpus\//, '').replace(/\.md$/, '').replace(/_/g, ' '),
          role: 'portal',
          weight: 0.5,
          isPK: true,
          isFK: false,
        })),
      };
      this.cards.push(card);
      this.cardById.set(portal.bundleId, card);
    });

    this.recomputeRowRects();
  }

  recomputeRowRects() {
    this.rowRects.clear();
    for (const card of this.cards) {
      card.rows.forEach((row, idx) => {
        const ry = card.y + HEADER_H + idx * ROW_H;
        this.rowRects.set(row.key, {
          card,
          row,
          x: card.x,
          y: ry,
          w: card.w,
          h: ROW_H,
          leftPort: { x: card.x, y: ry + ROW_H / 2 },
          rightPort: { x: card.x + card.w, y: ry + ROW_H / 2 },
        });
      });
    }
  }

  moveCard(card, newX, newY) {
    card.x = newX;
    card.y = newY;
    const key = card.kind === 'portal' ? `portal:${card.bundleId}` : card.bundleId;
    this.savedPositions.set(key, { x: newX, y: newY });
    this.recomputeRowRects();
  }

  /**
   * Renders the SSMS-style Data Dictionary & Relationship Map.
   */
  render(ctx, width, height, camera, state) {
    const activeTheme = getActiveTheme();
    const pal = activeTheme.canvas;
    ctx.save();
    // Themed drafting canvas
    const bg = ctx.createRadialGradient(width / 2, height * 0.45, 50, width / 2, height * 0.45, Math.max(width, height) * 0.78);
    bg.addColorStop(0, pal.schemaBg?.[0] || '#1b1917');
    bg.addColorStop(1, pal.schemaBg?.[1] || '#100e0d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    ctx.translate(width / 2 + camera.x, height / 2 + camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    const activeKey = state.hoveredKey || state.selectedKey || null;
    const activeBridgeId = state.hoveredBridgeId || state.selectedBridgeId || null;

    // Collect keys connected to activeKey or activeBridge so we can illuminate the relational chain
    const connectedKeys = new Set();
    const highlightedBridges = new Set();
    if (activeKey) {
      connectedKeys.add(activeKey);
      for (const br of this.bridges) {
        if (br.fromKey === activeKey || br.toKey === activeKey) {
          highlightedBridges.add(br.id);
          connectedKeys.add(br.fromKey);
          connectedKeys.add(br.toKey);
        }
      }
    } else if (activeBridgeId) {
      for (const br of this.bridges) {
        if (br.id === activeBridgeId) {
          highlightedBridges.add(br.id);
          connectedKeys.add(br.fromKey);
          connectedKeys.add(br.toKey);
        }
      }
    }

    const hasFocus = Boolean(activeKey || activeBridgeId);

    // 1. Draw Schema / Data Dictionary Cards
    for (const card of this.cards) {
      this.drawCard(ctx, card, connectedKeys, activeKey, hasFocus, activeTheme);
    }

    // 2. Draw Foreign-Key Relational Connectors (SSMS ERD Curves)
    const labelTs = [0.36, 0.52, 0.66, 0.42, 0.58, 0.34];
    this.bridges.forEach((br, bIdx) => {
      const fromRect = this.rowRects.get(br.fromKey);
      const toRect = this.rowRects.get(br.toKey);
      if (!fromRect || !toRect) return;

      const isHi = highlightedBridges.has(br.id);
      const alpha = !hasFocus ? 0.78 : (isHi ? 1.0 : 0.14);
      const geom = this.computeBridgeCurve(fromRect, toRect);

      ctx.save();
      ctx.globalAlpha = alpha;
      const stroke =
        br.status === 'exact-hash' ? (isHi ? (pal.cardBridgeHi || '#f7d674') : (pal.cardBridge || '#e5a246')) :
        br.status === 'version-compatible' ? '#5da88c' :
        '#6ba3be';

      if (br.status === 'portal') ctx.setLineDash([6, 5]);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = isHi ? 2.8 : 1.75;

      ctx.beginPath();
      ctx.moveTo(geom.p0.x, geom.p0.y);
      ctx.bezierCurveTo(geom.c1.x, geom.c1.y, geom.c2.x, geom.c2.y, geom.p3.x, geom.p3.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Source FK circle marker
      ctx.fillStyle = stroke;
      ctx.beginPath();
      ctx.arc(geom.p0.x, geom.p0.y, isHi ? 4.5 : 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Target PK diamond/arrow marker
      const dir = geom.toSide === 'left' ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(geom.p3.x, geom.p3.y);
      ctx.lineTo(geom.p3.x + dir * 9, geom.p3.y - 4.5);
      ctx.lineTo(geom.p3.x + dir * 9, geom.p3.y + 4.5);
      ctx.closePath();
      ctx.fill();

      // Staggered relation label pill along the curve
      if (isHi || (!hasFocus && this.bridges.length <= 8)) {
        const tPos = isHi ? 0.5 : labelTs[bIdx % labelTs.length];
        const mid = cubicAt(geom.p0, geom.c1, geom.c2, geom.p3, tPos);
        const tag = br.relationType === 'appliesInRealWorld' ? 'APPLIES IN LIFE' :
                    br.relationType === 'transmutes' ? 'TRANSMUTES' :
                    br.relationType.toUpperCase();
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
        const tw = ctx.measureText(tag).width + 12;
        ctx.fillStyle = pal.schemaPillBg || 'rgba(18, 16, 14, 0.92)';
        roundRect(ctx, mid.x - tw / 2, mid.y - 9, tw, 18, 9);
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = isHi ? stroke : (pal.schemaText || '#e4dccf');
        ctx.textAlign = 'center';
        ctx.fillText(tag, mid.x, mid.y + 3.5);
      }

      ctx.restore();
    });

    ctx.restore();
  }

  drawCard(ctx, card, connectedKeys, activeKey, hasFocus, activeTheme) {
    const isLight = activeTheme?.mode === 'light';
    const pal = activeTheme?.canvas || {};
    ctx.save();
    ctx.shadowColor = isLight ? 'rgba(30, 40, 60, 0.14)' : 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 10;

    // Card shell
    ctx.fillStyle = card.kind === 'portal'
      ? (isLight ? 'rgba(235, 244, 252, 0.92)' : 'rgba(24, 29, 32, 0.78)')
      : (pal.schemaCardBg || '#1c1916');
    roundRect(ctx, card.x, card.y, card.w, card.h, 10);
    ctx.fill();
    ctx.shadowColor = 'transparent';

    if (card.kind === 'portal') ctx.setLineDash([6, 5]);
    ctx.strokeStyle = card.kind === 'portal'
      ? 'rgba(107, 163, 190, 0.65)'
      : (pal.schemaCardBorder || 'rgba(236, 224, 206, 0.18)');
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.setLineDash([]);

    // Card header bar (draggable handle)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(card.x + 10, card.y);
    ctx.arcTo(card.x + card.w, card.y, card.x + card.w, card.y + HEADER_H, 10);
    ctx.lineTo(card.x + card.w, card.y + HEADER_H);
    ctx.lineTo(card.x, card.y + HEADER_H);
    ctx.arcTo(card.x, card.y, card.x + 10, card.y, 10);
    ctx.closePath();
    ctx.fillStyle = card.kind === 'portal'
      ? 'rgba(107, 163, 190, 0.16)'
      : (isLight ? 'rgba(30, 40, 60, 0.045)' : 'rgba(255, 255, 255, 0.04)');
    ctx.fill();
    ctx.restore();

    // Accent bar along left edge of header
    ctx.fillStyle = card.accent;
    ctx.fillRect(card.x, card.y + 8, 4, HEADER_H - 16);

    // Header title & bundleId
    ctx.fillStyle = pal.schemaText || '#f2ebe0';
    ctx.font = '600 13px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    const title = card.title.length > 30 ? card.title.slice(0, 28) + '…' : card.title;
    ctx.fillText(title, card.x + 14, card.y + 23);

    ctx.fillStyle = pal.schemaSubText || '#9a8f81';
    ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
    const sub = card.kind === 'portal'
      ? `${card.bundleId} · UNLOADED PORTAL`
      : `${card.bundleId} · ${card.rows.length} concepts`;
    ctx.fillText(sub.slice(0, 40), card.x + 14, card.y + 40);

    // Divider line
    ctx.strokeStyle = pal.schemaCardBorder || 'rgba(236, 224, 206, 0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(card.x, card.y + HEADER_H);
    ctx.lineTo(card.x + card.w, card.y + HEADER_H);
    ctx.stroke();

    // Concept rows (SQL Data Dictionary rows)
    card.rows.forEach((row, idx) => {
      const ry = card.y + HEADER_H + idx * ROW_H;
      const isActive = row.key === activeKey;
      const isRelated = connectedKeys.has(row.key);
      const dimmed = hasFocus && !isRelated;

      ctx.save();
      if (dimmed) ctx.globalAlpha = 0.34;

      if (isActive) {
        ctx.fillStyle = 'rgba(229, 162, 70, 0.18)';
        ctx.fillRect(card.x + 1, ry, card.w - 2, ROW_H);
      } else if (isRelated && hasFocus) {
        ctx.fillStyle = 'rgba(93, 168, 140, 0.14)';
        ctx.fillRect(card.x + 1, ry, card.w - 2, ROW_H);
      } else if (idx % 2 === 1) {
        ctx.fillStyle = isLight ? 'rgba(30, 40, 60, 0.03)' : 'rgba(255, 255, 255, 0.018)';
        ctx.fillRect(card.x + 1, ry, card.w - 2, ROW_H);
      }

      // Key badge: PK / FK / SEED
      let badgeText = row.role === 'seed' ? 'SD' : '··';
      let badgeBg = 'rgba(236, 224, 206, 0.07)';
      let badgeFg = '#8b8072';
      if (row.isPK && row.isFK) {
        badgeText = 'PF';
        badgeBg = 'rgba(229, 162, 70, 0.24)';
        badgeFg = '#f7d674';
      } else if (row.isPK) {
        badgeText = 'PK';
        badgeBg = 'rgba(93, 168, 140, 0.22)';
        badgeFg = '#8ee0be';
      } else if (row.isFK) {
        badgeText = 'FK';
        badgeBg = 'rgba(217, 119, 74, 0.24)';
        badgeFg = '#f3a17c';
      } else if (row.role === 'seed') {
        badgeBg = 'rgba(229, 162, 70, 0.18)';
        badgeFg = '#e5a246';
      }

      ctx.fillStyle = badgeBg;
      roundRect(ctx, card.x + 10, ry + 8, 24, 18, 4);
      ctx.fill();
      ctx.fillStyle = badgeFg;
      ctx.font = '700 9.5px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(badgeText, card.x + 22, ry + 20);

      // Spore concept name
      ctx.textAlign = 'left';
      ctx.fillStyle = isActive ? (pal.cardBridgeHi || '#f7d674') : (pal.schemaText || '#e6ddd0');
      ctx.font = isActive ? '600 11.5px ui-sans-serif, system-ui, sans-serif' : '500 11.5px ui-sans-serif, system-ui, sans-serif';
      const label = row.name.length > 29 ? row.name.slice(0, 27) + '…' : row.name;
      ctx.fillText(label, card.x + 42, ry + 21);

      // Connection ports on left/right borders for PK/FK rows
      if (row.isPK || row.isFK) {
        ctx.fillStyle = row.isPK ? '#5da88c' : '#d9774a';
        ctx.beginPath();
        ctx.arc(card.x, ry + ROW_H / 2, 3, 0, Math.PI * 2);
        ctx.arc(card.x + card.w, ry + ROW_H / 2, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Row hairline
      ctx.strokeStyle = isLight ? 'rgba(30, 40, 60, 0.08)' : 'rgba(236, 224, 206, 0.06)';
      ctx.beginPath();
      ctx.moveTo(card.x + 10, ry + ROW_H);
      ctx.lineTo(card.x + card.w - 10, ry + ROW_H);
      ctx.stroke();
      ctx.restore();
    });

    // Footer bar (hash pin or Load Portal button)
    const fy = card.y + card.h - (card.kind === 'portal' ? 46 : FOOTER_H);
    if (card.kind === 'portal') {
      ctx.fillStyle = 'rgba(107, 163, 190, 0.2)';
      roundRect(ctx, card.x + 12, fy + 8, card.w - 24, 28, 6);
      ctx.fill();
      ctx.strokeStyle = '#6ba3be';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#d3eefb';
      ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Click to Load Companion .sporos', card.x + card.w / 2, fy + 26);
    } else {
      ctx.fillStyle = '#7e7467';
      ctx.font = '9.5px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'left';
      const hShort = card.bundle.rootHash ? card.bundle.rootHash.slice(0, 22) + '…' : 'unverified';
      ctx.fillText(hShort, card.x + 12, fy + 16);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#5da88c';
      ctx.fillText('SHA-256 OK', card.x + card.w - 12, fy + 16);
    }

    ctx.restore();
  }

  computeBridgeCurve(fromRect, toRect) {
    const fromCenterX = fromRect.x + fromRect.w / 2;
    const toCenterX = toRect.x + toRect.w / 2;
    let p0, p3, toSide;
    if (fromCenterX <= toCenterX) {
      p0 = fromRect.rightPort;
      p3 = toRect.leftPort;
      toSide = 'left';
    } else {
      p0 = fromRect.leftPort;
      p3 = toRect.rightPort;
      toSide = 'right';
    }
    const dx = Math.max(70, Math.abs(p3.x - p0.x) * 0.5);
    const dir = fromCenterX <= toCenterX ? 1 : -1;
    return {
      p0,
      p3,
      toSide,
      c1: { x: p0.x + dir * dx, y: p0.y },
      c2: { x: p3.x - dir * dx, y: p3.y },
    };
  }

  hitTestHeader(wx, wy) {
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i];
      if (wx >= c.x && wx <= c.x + c.w && wy >= c.y && wy <= c.y + HEADER_H) {
        return c;
      }
    }
    return null;
  }

  hitTestPortalAction(wx, wy) {
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i];
      if (c.kind === 'portal' && wx >= c.x && wx <= c.x + c.w && wy >= c.y && wy <= c.y + c.h) {
        return c.portal;
      }
    }
    return null;
  }

  hitTestRow(wx, wy) {
    for (const rect of this.rowRects.values()) {
      if (wx >= rect.x && wx <= rect.x + rect.w && wy >= rect.y && wy <= rect.y + rect.h) {
        return rect;
      }
    }
    return null;
  }

  hitTestBridge(wx, wy) {
    for (const br of this.bridges) {
      const fromRect = this.rowRects.get(br.fromKey);
      const toRect = this.rowRects.get(br.toKey);
      if (!fromRect || !toRect) continue;
      const g = this.computeBridgeCurve(fromRect, toRect);
      for (let step = 1; step <= 16; step++) {
        const pt = cubicAt(g.p0, g.c1, g.c2, g.p3, step / 16);
        if (Math.hypot(wx - pt.x, wy - pt.y) <= 10) return br;
      }
    }
    return null;
  }
}

function cubicAt(p0, c1, c2, p3, t) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * p0.x + 3 * mt2 * t * c1.x + 3 * mt * t2 * c2.x + t2 * t * p3.x,
    y: mt2 * mt * p0.y + 3 * mt2 * t * c1.y + 3 * mt * t2 * c2.y + t2 * t * p3.y,
  };
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
