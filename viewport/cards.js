/**
 * Collectible Trading Card View ("Cards" — Pokémon / MTG inspired Knowledge Cards)
 *
 * Renders every spore as a tactile character/item card with:
 *   - Category frame styling (Mythic Seed, Theorem, Real-World Craft, Blueprint ADR, Chronicle)
 *   - Power/Weight orb, procedural/pixel artwork window, type line, facts, and ⚡ TRANSMUTES ability
 *   - Glowing energy arcs connecting linked cards across decks
 *   - Sealed Booster Pack portal card for unloaded linked syllabi (auto-unlocks when panned into view!)
 * License: AGPL-3.0
 */

import { sporeKey } from './relations.js';
import { getActiveTheme } from './themes.js';

const CARD_W = 192;
const CARD_H = 264;
const GAP_X = 28;
const GAP_Y = 34;

const ROLE_STYLES = {
  seed:   { frame: '#e5a246', foil: '#f9df8b', label: 'LEGENDARY SEED', bg: '#221b12' },
  brief:  { frame: '#d99a4e', foil: '#f3c97d', label: 'SYNTHESIS',      bg: '#211a14' },
  adr:    { frame: '#6ba3be', foil: '#a3d3ea', label: 'BLUEPRINT ADR',  bg: '#151d23' },
  donor:  { frame: '#5da88c', foil: '#94ddc0', label: 'DONOR ARTIFACT', bg: '#14201c' },
  log:    { frame: '#c78d6b', foil: '#e7b89c', label: 'CHRONICLE',      bg: '#211916' },
  source: { frame: '#5da88c', foil: '#94ddc0', label: 'KNOWLEDGE CARD', bg: '#161f1c' },
};

export class CardsView {
  constructor() {
    this.cards = [];
    this.cardByKey = new Map();
    this.decks = [];
    this.portals = [];
    this.bridges = [];
    this.topZ = 1;
  }

  bringToFront(key) {
    const card = this.cardByKey.get(key);
    if (card) {
      card.zOrder = ++this.topZ;
    }
  }

  getOrderedCards(state = {}) {
    const sel = state?.selectedKey || null;
    const hov = state?.hoveredKey || null;
    return [...this.cards].sort((a, b) => {
      const aPri = a.key === sel ? 2 : (a.key === hov ? 1 : 0);
      const bPri = b.key === sel ? 2 : (b.key === hov ? 1 : 0);
      if (aPri !== bPri) return aPri - bPri;
      return (a.zOrder || 0) - (b.zOrder || 0);
    });
  }

  buildWorkspace(bundles, resolved) {
    this.cards = [];
    this.cardByKey.clear();
    this.decks = [];
    this.portals = [];
    this.bridges = resolved?.bridges || [];
    this.topZ = 1;

    const referencedKeys = resolved?.referencedKeys || new Set();
    const foreignKeys = resolved?.foreignKeys || new Set();

    // Measure every deck's exact height first so multi-row bundles (like Genesis)
    // NEVER overlap subsequent decks when multiple .sporos files are open!
    const DECK_GAP_Y = 118;
    const deckPlans = bundles.map((bundle) => {
      const spores = bundle.spores;
      const cols = spores.length <= 6 ? spores.length : Math.min(5, Math.ceil(spores.length / 2));
      const rows = Math.max(1, Math.ceil(spores.length / cols));
      const deckW = cols * CARD_W + Math.max(0, cols - 1) * GAP_X;
      const deckH = rows * CARD_H + Math.max(0, rows - 1) * GAP_Y;
      return { bundle, spores, cols, rows, deckW, deckH };
    });

    const totalH = deckPlans.reduce((sum, p) => sum + p.deckH, 0) + Math.max(0, deckPlans.length - 1) * DECK_GAP_Y;
    let cursorY = -totalH / 2 + 16;

    deckPlans.forEach((plan, bIdx) => {
      const { bundle, spores, cols, deckW, deckH } = plan;
      const baseX = -deckW / 2;
      const baseY = cursorY;
      const clusterMeta = bundle.manifest['sporos:clusters'] || {};
      const setCode = (bundle.bundleId || 'SPR').replace(/^sporos:/, '').slice(0, 4).toUpperCase();

      this.decks.push({
        bundleId: bundle.bundleId,
        name: bundle.rootEntity.name || bundle.filename,
        setCode,
        x: baseX,
        y: baseY - 26,
        count: spores.length,
        accent: bIdx === 0 ? '#d9774a' : bIdx === 1 ? '#5da88c' : '#e5a246',
      });

      spores.forEach((entity, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const cx = baseX + col * (CARD_W + GAP_X);
        const cy = baseY + row * (CARD_H + GAP_Y);
        const id = entity['@id'];
        const key = sporeKey(bundle.bundleId, id);
        const role = entity['sporos:role'] || 'source';
        const cluster = entity['sporos:cluster'] || 'general';
        const clusterColor = clusterMeta[cluster]?.color;
        const style = { ...(ROLE_STYLES[role] || ROLE_STYLES.source) };
        if (clusterColor && role === 'source') {
          style.frame = clusterColor;
          style.foil = clusterColor;
        }

        // Find primary transmutation ability (outgoing or incoming!)
        const linkedBridges = this.bridges.filter((br) => br.fromKey === key || br.toKey === key);
        const ability = linkedBridges[0]?.transmutation || linkedBridges[0]?.label || null;
        const internalLinks = (entity['sporos:relations'] || []).length;

        const card = {
          key,
          id,
          bundleId: bundle.bundleId,
          bundleName: bundle.rootEntity.name || bundle.filename,
          entity,
          name: entity.name || id,
          role,
          clusterLabel: clusterMeta[cluster]?.label || cluster,
          weight: typeof entity['sporos:weight'] === 'number' ? entity['sporos:weight'] : 0.6,
          power: Math.round((typeof entity['sporos:weight'] === 'number' ? entity['sporos:weight'] : 0.6) * 100),
          trailOrder: entity['sporos:trailOrder'] ?? (idx + 1),
          layer: entity['sporos:layer'] || 'deterministic',
          summary: entity['sporos:summary'] || '',
          sprite: entity['sporos:sprite'] || null,
          theme: bundle.theme || null,
          setCode: `${setCode}-${String(idx + 1).padStart(2, '0')}`,
          isPK: referencedKeys.has(key),
          isFK: foreignKeys.has(key),
          linkCount: internalLinks + linkedBridges.length,
          ability,
          style,
          x: cx,
          y: cy,
          w: CARD_W,
          h: CARD_H,
          zOrder: ++this.topZ,
        };
        this.cards.push(card);
        this.cardByKey.set(key, card);
      });

      cursorY += deckH + DECK_GAP_Y;
    });

    // Place a Sealed Booster Pack Portal Card off to the right edge for each unloaded linked syllabus!
    const unloaded = resolved?.unloadedPortals || [];
    const maxCardRight = this.cards.reduce((m, c) => Math.max(m, c.x + c.w), 300);
    unloaded.forEach((portal, pIdx) => {
      this.portals.push({
        portal,
        bundleId: portal.bundleId,
        name: portal.name || portal.bundleId,
        summary: portal.summary || 'Pan into view or click to unseal this linked deck.',
        x: Math.max(maxCardRight + 170, 560),
        y: -CARD_H / 2 + pIdx * (CARD_H + 36),
        w: CARD_W,
        h: CARD_H,
        // Center point for viewport-trigger check
        cx: Math.max(maxCardRight + 170, 560) + CARD_W / 2,
        cy: -CARD_H / 2 + pIdx * (CARD_H + 36) + CARD_H / 2,
      });
    });
  }

  getPortalAnchors() {
    return this.portals.map((p) => ({
      portal: p.portal,
      bundleId: p.bundleId,
      x: p.cx,
      y: p.cy,
    }));
  }

  render(ctx, width, height, camera, state, timeMs, portalChargeMap = new Map()) {
    const activeTheme = getActiveTheme();
    const pal = activeTheme.canvas;
    ctx.save();
    // Playmat background driven by active skin
    const bg = ctx.createRadialGradient(width / 2, height * 0.45, 60, width / 2, height * 0.45, Math.max(width, height) * 0.78);
    bg.addColorStop(0, pal.cardTable?.[0] || '#221c16');
    bg.addColorStop(0.6, pal.cardTable?.[1] || '#151210');
    bg.addColorStop(1, pal.cardTable?.[2] || '#0d0b0a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    ctx.translate(width / 2 + camera.x, height / 2 + camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    const activeKey = state.selectedKey || state.hoveredKey || null;
    const connectedKeys = new Set();
    const hiBridges = new Set();
    if (activeKey) {
      connectedKeys.add(activeKey);
      for (const br of this.bridges) {
        if (br.fromKey === activeKey || br.toKey === activeKey) {
          connectedKeys.add(br.fromKey);
          connectedKeys.add(br.toKey);
          hiBridges.add(br.id);
        }
      }
    }
    const hasFocus = Boolean(activeKey);

    // 1. Deck Set Headers
    for (const d of this.decks) {
      ctx.save();
      ctx.fillStyle = d.accent;
      ctx.fillRect(d.x, d.y - 10, 4, 15);
      ctx.font = '700 11.5px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.cardHeaderText || '#e6ddd0';
      ctx.fillText(`${d.name.toUpperCase()}  ·  ${d.count} CARDS`, d.x + 12, d.y + 2);
      ctx.restore();
    }

    // 2. Energy Arcs connecting related cards across decks (drawn behind lifted focused cards)
    for (const br of this.bridges) {
      const fromCard = this.cardByKey.get(br.fromKey);
      if (!fromCard) continue;
      const toCard = this.cardByKey.get(br.toKey);
      const portalCard = !toCard ? this.portals.find((p) => p.bundleId === br.toBundleId) : null;
      if (!toCard && !portalCard) continue;

      const isHi = hiBridges.has(br.id);
      const fromAbove = !toCard || fromCard.y <= toCard.y;
      const p0 = { x: fromCard.x + fromCard.w / 2, y: fromAbove ? fromCard.y + fromCard.h : fromCard.y };
      const p3 = toCard
        ? { x: toCard.x + toCard.w / 2, y: fromAbove ? toCard.y : toCard.y + toCard.h }
        : { x: portalCard.x, y: portalCard.y + portalCard.h / 2 };

      // If same row (portal to right), exit from right edge of card
      if (!toCard) {
        p0.x = fromCard.x + fromCard.w;
        p0.y = fromCard.y + fromCard.h / 2;
      }

      const c1 = toCard ? { x: p0.x, y: (p0.y + p3.y) / 2 } : { x: p0.x + 80, y: p0.y };
      const c2 = toCard ? { x: p3.x, y: (p0.y + p3.y) / 2 } : { x: p3.x - 80, y: p3.y };

      ctx.save();
      ctx.globalAlpha = !hasFocus ? 0.72 : (isHi ? 1.0 : 0.14);
      ctx.strokeStyle = toCard ? (isHi ? (pal.cardBridgeHi || '#f7d674') : (pal.cardBridge || '#e5a246')) : (pal.cardPortal || '#6ba3be');
      ctx.lineWidth = isHi ? 3.2 : 1.9;
      if (!toCard) ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p3.x, p3.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Glowing energy orbs at endpoints
      ctx.fillStyle = toCard ? (pal.cardBridgeHi || '#f7d674') : (pal.cardPortal || '#6ba3be');
      ctx.beginPath();
      ctx.arc(p0.x, p0.y, isHi ? 5 : 3.5, 0, Math.PI * 2);
      ctx.arc(p3.x, p3.y, isHi ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. Collectible Knowledge Cards (drawn in dynamic z-order so clicked/focused card ALWAYS renders on top!)
    const orderedCards = this.getOrderedCards(state);
    for (const card of orderedCards) {
      const isSelected = state.selectedKey === card.key;
      const isHovered = state.hoveredKey === card.key;
      const isConnected = connectedKeys.has(card.key);
      const dimmed = hasFocus && !isConnected;
      this.drawKnowledgeCard(ctx, card, { isSelected, isHovered, isConnected, dimmed, timeMs, xray: state.xray, activeTheme });
    }

    // 4. Sealed Booster Pack Portal Cards (Lazy-Loading Linked Syllabi)
    for (const p of this.portals) {
      const charge = portalChargeMap.get(p.bundleId) || 0;
      this.drawSealedBoosterCard(ctx, p, charge, timeMs);
    }

    ctx.restore();
  }

  drawKnowledgeCard(ctx, card, { isSelected, isHovered, isConnected, dimmed, timeMs, xray, activeTheme }) {
    const isLight = activeTheme?.mode === 'light';
    const pal = activeTheme?.canvas || {};
    const lift = isSelected ? -10 : (isHovered ? -7 : 0);
    const scale = isSelected ? 1.08 : (isHovered ? 1.03 : 1.0);
    const x = card.x;
    const y = card.y + lift;
    const w = card.w;
    const h = card.h;

    ctx.save();
    if (scale !== 1.0) {
      const cx = x + w / 2;
      const cy = y + h / 2;
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.translate(-cx, -cy);
    }
    if (dimmed) ctx.globalAlpha = 0.34;

    // Card drop shadow + elevated focus halo
    ctx.shadowColor = isSelected
      ? 'rgba(229, 162, 70, 0.45)'
      : (isHovered ? 'rgba(229, 162, 70, 0.25)' : (isLight ? 'rgba(30, 40, 60, 0.16)' : 'rgba(0, 0, 0, 0.58)'));
    ctx.shadowBlur = isSelected ? 34 : (isHovered ? 24 : 14);
    ctx.shadowOffsetY = isSelected ? 16 : (isHovered ? 12 : 8);

    // Outer card shell
    ctx.fillStyle = isLight ? (pal.cardSurface || '#ffffff') : card.style.bg;
    roundRect(ctx, x, y, w, h, isLight ? 14 : 11);
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Crisp collectible card border
    ctx.strokeStyle = isSelected || isHovered ? (pal.cardBridgeHi || '#f7d674') : card.style.frame;
    ctx.lineWidth = isSelected || isHovered ? 2.6 : (isLight ? 2.1 : 1.6);
    ctx.stroke();

    // Inner foil pinstripe
    ctx.strokeStyle = isLight ? 'rgba(30, 40, 60, 0.08)' : 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    roundRect(ctx, x + 4, y + 4, w - 8, h - 8, isLight ? 10 : 8);
    ctx.stroke();

    // Top Header Banner (Name + Power/Weight Orb)
    ctx.fillStyle = isLight ? 'rgba(30, 40, 60, 0.05)' : 'rgba(255, 255, 255, 0.045)';
    roundRect(ctx, x + 7, y + 7, w - 14, 28, 6);
    ctx.fill();

    ctx.fillStyle = isLight ? (pal.cardText || '#1f2430') : '#f4ece0';
    ctx.font = '700 11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    const shortName = card.name.length > 17 ? card.name.slice(0, 16) + '…' : card.name;
    ctx.fillText(shortName, x + 13, y + 25);

    // Power / Weight Orb (like Pokémon HP / MTG Mana)
    ctx.beginPath();
    ctx.arc(x + w - 21, y + 21, 11, 0, Math.PI * 2);
    ctx.fillStyle = card.style.frame;
    ctx.fill();
    ctx.fillStyle = '#14110e';
    ctx.font = '800 9.5px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(card.power), x + w - 21, y + 24.5);

    // Artwork Window
    const artX = x + 9;
    const artY = y + 40;
    const artW = w - 18;
    const artH = 82;
    const artGrad = ctx.createLinearGradient(artX, artY, artX + artW, artY + artH);
    artGrad.addColorStop(0, isLight ? (pal.cardArtBg || '#f3ece0') : '#141210');
    artGrad.addColorStop(1, isLight ? '#ffffff' : '#26201a');
    ctx.fillStyle = artGrad;
    roundRect(ctx, artX, artY, artW, artH, 6);
    ctx.fill();
    ctx.strokeStyle = isLight ? 'rgba(30, 40, 60, 0.14)' : 'rgba(236, 224, 206, 0.14)';
    ctx.stroke();

    // Subtle holographic diagonal shimmer on hover or legendary seed
    if (isHovered || isSelected || card.role === 'seed') {
      const shimmer = ((Math.sin(timeMs * 0.002 + card.trailOrder) + 1) / 2) * artW;
      const sg = ctx.createLinearGradient(artX + shimmer - 36, artY, artX + shimmer + 36, artY + artH);
      sg.addColorStop(0, 'rgba(247, 214, 116, 0)');
      sg.addColorStop(0.5, 'rgba(247, 214, 116, 0.22)');
      sg.addColorStop(1, 'rgba(247, 214, 116, 0)');
      ctx.fillStyle = sg;
      roundRect(ctx, artX, artY, artW, artH, 6);
      ctx.fill();
    }

    // Draw baked 16-bit sprite OR custom topic vector emblem inside artwork window
    const spriteRect = card.theme?.spritesMeta?.sprites?.[card.sprite];
    if (card.theme?.sprites && spriteRect) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        card.theme.sprites,
        spriteRect.x, spriteRect.y, spriteRect.w, spriteRect.h,
        Math.round(artX + artW / 2 - 32), Math.round(artY + artH / 2 - 32), 64, 64
      );
      ctx.restore();
    } else {
      drawCardArtwork(ctx, artX + artW / 2, artY + artH / 2, card.id, card.style.frame);
    }

    // Type / Category Bar
    ctx.fillStyle = isLight ? 'rgba(30, 40, 60, 0.07)' : 'rgba(0, 0, 0, 0.34)';
    roundRect(ctx, x + 9, y + 127, w - 18, 19, 4);
    ctx.fill();
    ctx.font = '700 8.5px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = isLight ? card.style.frame : card.style.foil;
    const rawType = `${card.role.toUpperCase()} · ${card.clusterLabel.toUpperCase()}`;
    const maxTypeChars = (card.isPK || card.isFK) ? 16 : 25;
    const typeText = rawType.length > maxTypeChars ? rawType.slice(0, maxTypeChars - 1) + '…' : rawType;
    ctx.fillText(typeText, x + 14, y + 139.5);

    // PK / FK crystal badge on right of type line
    if (card.isPK || card.isFK) {
      ctx.textAlign = 'right';
      ctx.fillStyle = card.isPK ? (isLight ? '#0f805c' : '#8ee0be') : (isLight ? '#c24d1f' : '#f3a17c');
      ctx.fillText(card.isPK ? '★ CORE' : '⚡ LINKED', x + w - 14, y + 139.5);
    }

    // Fact / Lore Description Box
    ctx.fillStyle = isLight ? (pal.cardSubText || '#47505c') : '#ddd4c6';
    ctx.font = '400 10px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    const factLines = wrapText(ctx, card.summary || 'Click card to read full knowledge brief.', w - 26, card.ability ? 3 : 5);
    factLines.forEach((line, i) => {
      ctx.fillText(line, x + 13, y + 161 + i * 13);
    });

    // Special Ability / Transmutation Banner (like a Pokémon attack or MTG triggered ability!)
    if (card.ability) {
      const abY = y + 202;
      ctx.fillStyle = isLight ? 'rgba(223, 126, 18, 0.12)' : 'rgba(229, 162, 70, 0.12)';
      roundRect(ctx, x + 9, abY, w - 18, 32, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(229, 162, 70, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = isLight ? '#a85200' : '#f7d674';
      ctx.font = '700 8px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText('⚡ TRANSMUTES', x + 14, abY + 11);
      ctx.fillStyle = isLight ? (pal.cardText || '#221f1a') : '#ece3d5';
      ctx.font = '500 9px ui-sans-serif, system-ui, sans-serif';
      const abLine = wrapText(ctx, card.ability, w - 28, 1)[0] || '';
      ctx.fillText(abLine, x + 14, abY + 24);
    }

    // Bottom Stat Bar (Layer + Set Code + Link Count)
    ctx.fillStyle = isLight ? (pal.cardSubText || '#575047') : '#8b8072';
    ctx.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${card.setCode} · ${card.layer.slice(0, 5).toUpperCase()}`, x + 11, y + h - 10);
    ctx.textAlign = 'right';
    ctx.fillStyle = card.linkCount > 0 ? (isLight ? '#a85200' : '#f3c97d') : (isLight ? '#7d7367' : '#7b7164');
    ctx.fillText(`${card.linkCount} LINK${card.linkCount === 1 ? '' : 'S'}`, x + w - 11, y + h - 10);

    if (xray) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8ee0be';
      ctx.fillText(`@id: ${card.id.slice(0, 26)}`, x + w / 2, y - 6);
    }

    ctx.restore();
  }

  drawSealedBoosterCard(ctx, p, charge, timeMs) {
    const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.004);
    ctx.save();
    ctx.fillStyle = 'rgba(20, 26, 31, 0.88)';
    roundRect(ctx, p.x, p.y, p.w, p.h, 11);
    ctx.fill();

    ctx.setLineDash([7, 5]);
    ctx.strokeStyle = charge > 0 ? '#f7d674' : '#6ba3be';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);

    // Radial auto-load progress ring in center of sealed pack
    const cx = p.x + p.w / 2;
    const cy = p.y + 106;
    ctx.strokeStyle = `rgba(107, 163, 190, ${0.3 + pulse * 0.25})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 34, 0, Math.PI * 2);
    ctx.stroke();

    if (charge > 0) {
      ctx.strokeStyle = '#f7d674';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, charge));
      ctx.stroke();
    }

    ctx.fillStyle = '#f7d674';
    ctx.font = '700 20px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('✦', cx, cy + 7);

    ctx.fillStyle = '#9dd0e8';
    ctx.font = '700 9px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(charge > 0 ? 'UNSEALING DECK…' : 'SEALED LINKED DECK', cx, p.y + 34);

    ctx.fillStyle = '#f2ebe0';
    ctx.font = '700 13px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(p.name.slice(0, 22), cx, p.y + 170);

    ctx.fillStyle = '#a8b8c2';
    ctx.font = '400 10px ui-sans-serif, system-ui, sans-serif';
    const lines = wrapText(ctx, p.summary, p.w - 28, 3);
    lines.forEach((l, i) => ctx.fillText(l, cx, p.y + 192 + i * 14));

    ctx.fillStyle = '#f7d674';
    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText('PAN IN VIEW OR CLICK', cx, p.y + p.h - 14);
    ctx.restore();
  }

  hitTest(worldX, worldY, state = null) {
    const ordered = this.getOrderedCards(state || {});
    for (let i = ordered.length - 1; i >= 0; i--) {
      const c = ordered[i];
      const pad = state?.selectedKey === c.key ? 12 : 4;
      if (worldX >= c.x - pad && worldX <= c.x + c.w + pad && worldY >= c.y - 12 - pad && worldY <= c.y + c.h + pad) {
        return c;
      }
    }
    return null;
  }

  hitTestPortal(worldX, worldY) {
    for (const p of this.portals) {
      if (worldX >= p.x && worldX <= p.x + p.w && worldY >= p.y && worldY <= p.y + p.h) {
        return p;
      }
    }
    return null;
  }
}

function drawCardArtwork(ctx, cx, cy, id, accent) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = accent;
  ctx.fillStyle = accent;
  ctx.lineWidth = 2;

  if (id.includes('triangle') || id.includes('roof')) {
    // Crisp right triangle + 90-degree square corner + 3-4-5 ticks
    ctx.beginPath();
    ctx.moveTo(-34, 22);
    ctx.lineTo(34, 22);
    ctx.lineTo(-34, -24);
    ctx.closePath();
    ctx.fillStyle = 'rgba(93, 168, 140, 0.16)';
    ctx.fill();
    ctx.stroke();
    ctx.strokeRect(-34, 12, 10, 10);
    ctx.fillStyle = '#f7d674';
    ctx.font = '700 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('a²+b²=c²', 10, -8);
  } else if (id.includes('solar') || id.includes('trig')) {
    // Sun rays hitting tilted solar array at angle θ
    ctx.fillStyle = '#f7d674';
    ctx.beginPath();
    ctx.arc(32, -20, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(247, 214, 116, 0.55)';
    ctx.setLineDash([4, 3]);
    for (const dy of [-8, 2, 12]) {
      ctx.beginPath();
      ctx.moveTo(22, -16 + dy * 0.5);
      ctx.lineTo(-10, 8 + dy * 0.4);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = '#6ba3be';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-34, 22);
    ctx.lineTo(6, -6);
    ctx.stroke();
  } else if (id.includes('area') || id.includes('pizza')) {
    // Concentric r vs 1.5r quadratic scaling rings
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(229, 162, 70, 0.16)';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.strokeStyle = '#f4ecd8';
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f7d674';
    ctx.font = '700 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('πr²', 0, 4);
  } else if (id.includes('vector') || id.includes('ramp')) {
    // 2D force vector resultant arrows
    ctx.strokeStyle = '#6ba3be';
    ctx.beginPath();
    ctx.moveTo(-32, 18); ctx.lineTo(28, -18);
    ctx.moveTo(-32, 18); ctx.lineTo(28, 18);
    ctx.moveTo(-32, 18); ctx.lineTo(-32, -18);
    ctx.stroke();
    ctx.fillStyle = '#f7d674';
    ctx.beginPath();
    ctx.arc(28, -18, 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (id.includes('wave') || id.includes('synth')) {
    // Glowing unit-circle sine waveform
    ctx.strokeStyle = '#e5a246';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let px = -46; px <= 46; px += 2) {
      const py = Math.sin(px * 0.13) * 18;
      if (px === -46) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  } else {
    // Radiant golden seed emblem
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(229, 162, 70, 0.18)';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f7d674';
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function wrapText(ctx, text, maxW, maxLines) {
  if (!text) return [];
  const words = text.split(/\s+/);
  const lines = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxW) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.length > 1) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(last + '…').width > maxW) {
      lines[maxLines - 1] = last.slice(0, Math.max(4, last.length - 3)) + '…';
    }
  }
  return lines;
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
