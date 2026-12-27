/**
 * Sporos 3D Cosmos — Dual-Engine Astronomical Orrery (WebGL2 Hardware 3D + Canvas2D Projected 3D)
 *
 * Maps every .sporos bundle to a 3D Solar System:
 *   - seed (weight 1.0)         -> Radiant Star at system center
 *   - core spores (w >= 0.78)   -> Orbiting Planets (PK-referenced planets gain Saturn-style rings!)
 *   - supporting spores         -> Moons orbiting related parent planets
 *   - leads.json & draft notes  -> Tumbling outer-belt Asteroids / Comets
 *   - cross-bundle foreign keys -> Glowing 3D Bézier Warp Lanes across star systems
 *   - unloaded linked syllabi   -> Distant Nebula Wormholes (viewport-triggered lazy loading!)
 *
 * Both WebGL2 and Canvas2D 3D share the exact same 3D scene graph, camera, and vpMatrix so
 * toggling engines live keeps every planet, ring, moon, and warp lane pixel-identical!
 * License: AGPL-3.0
 */

import { sporeKey } from './relations.js';
import { getActiveTheme } from './themes.js';

// ============================================================================
// Minimal Column-Major 4x4 Matrix Math (Zero Dependencies)
// ============================================================================
function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function mat4LookAt(eye, target, up) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1,
  ]);
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function mat4ModelTRS(tx, ty, tz, rx, ry, rz, sx, sy, sz) {
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);
  // R = Rz * Ry * Rx
  const m00 = cy * cz;
  const m01 = cy * szr;
  const m02 = -syr;
  const m10 = sxr * syr * cz - cx * szr;
  const m11 = sxr * syr * szr + cx * cz;
  const m12 = sxr * cy;
  const m20 = cx * syr * cz + sxr * szr;
  const m21 = cx * syr * szr - sxr * cz;
  const m22 = cx * cy;
  return new Float32Array([
    m00 * sx, m01 * sx, m02 * sx, 0,
    m10 * sy, m11 * sy, m12 * sy, 0,
    m20 * sz, m21 * sz, m22 * sz, 0,
    tx, ty, tz, 1,
  ]);
}

function hexToRgb01(hex) {
  const h = (hex || '#e5a246').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ============================================================================
// Procedural 3D Geometry Builders (Zero External Models)
// ============================================================================
function buildSphereMesh(stacks = 18, slices = 26) {
  const positions = [];
  const normals = [];
  const indices = [];

  for (let i = 0; i <= stacks; i++) {
    const phi = (i / stacks) * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    for (let j = 0; j <= slices; j++) {
      const theta = (j / slices) * Math.PI * 2;
      const x = sinP * Math.cos(theta);
      const y = cosP;
      const z = sinP * Math.sin(theta);
      positions.push(x, y, z);
      normals.push(x, y, z);
    }
  }
  const ring = slices + 1;
  for (let i = 0; i < stacks; i++) {
    for (let j = 0; j < slices; j++) {
      const a = i * ring + j;
      const b = a + ring;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}

function buildAsteroidMesh() {
  // Craggy subdivided octahedron with crisp flat per-face normals
  const baseVerts = [
    [0, 1, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, -1, 0],
  ];
  let tris = [
    [0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4],
    [5, 1, 2], [5, 2, 3], [5, 3, 4], [5, 4, 1],
  ];
  const verts = baseVerts.map((v) => [...v]);
  const midCache = new Map();
  const mid = (i, j) => {
    const k = i < j ? `${i}_${j}` : `${j}_${i}`;
    if (midCache.has(k)) return midCache.get(k);
    const a = verts[i], b = verts[j];
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const l = Math.hypot(m[0], m[1], m[2]) || 1;
    m[0] /= l; m[1] /= l; m[2] /= l;
    const idx = verts.length;
    verts.push(m);
    midCache.set(k, idx);
    return idx;
  };
  const nextTris = [];
  for (const [a, b, c] of tris) {
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    nextTris.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }
  tris = nextTris;

  // Deterministic rocky perturbation
  const bumpy = verts.map(([x, y, z]) => {
    const r = 0.78 + 0.32 * Math.abs(Math.sin(x * 5.3 + y * 3.7 - z * 4.1));
    return [x * r, y * r * 0.85, z * r];
  });

  const positions = [];
  const normals = [];
  const indices = [];
  tris.forEach(([ia, ib, ic], tIdx) => {
    const a = bumpy[ia], b = bumpy[ib], c = bumpy[ic];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const base = tIdx * 3;
    positions.push(...a, ...b, ...c);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    indices.push(base, base + 1, base + 2);
  });

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}

function buildRingMesh(innerR = 1.42, outerR = 2.18, segs = 56) {
  const positions = [];
  const normals = [];
  const indices = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    positions.push(c * innerR, 0, s * innerR, c * outerR, 0, s * outerR);
    normals.push(0, 1, 0, 0, 1, 0);
  }
  for (let i = 0; i < segs; i++) {
    const k = i * 2;
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}

// ============================================================================
// WebGL2 Shaders (GLSL ES 3.00)
// ============================================================================
const BODY_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
uniform mat4 uVP;
uniform mat4 uModel;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vLocalPos;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNorm);
  vLocalPos = aPos;
  gl_Position = uVP * wp;
}`;

const BODY_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vLocalPos;
uniform vec3 uBaseColor;
uniform vec3 uBandColor;
uniform vec3 uLightPos;
uniform vec3 uEyePos;
uniform int uKind; // 0=star, 1=planet/moon, 2=asteroid, 3=ring
uniform float uTime;
uniform float uHighlight;
out vec4 fragColor;

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEyePos - vWorldPos);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.6);

  if (uKind == 0) {
    // Radiant central star with plasma granulation & warm corona rim
    float swirl = 0.5 + 0.5 * sin(vLocalPos.y * 9.0 + uTime * 1.4 + sin(vLocalPos.x * 7.0 - uTime));
    vec3 core = mix(uBaseColor, vec3(1.0, 0.96, 0.84), 0.45 + 0.35 * swirl);
    vec3 col = core + uBandColor * fresnel * 0.9 + vec3(0.25) * uHighlight;
    fragColor = vec4(col, 1.0);
    return;
  }

  if (uKind == 3) {
    // Banded Saturn / Wormhole annular ring
    float r = length(vLocalPos.xz);
    float bands = 0.55 + 0.45 * sin(r * 26.0 + uTime * 0.6);
    float edgeFade = smoothstep(1.38, 1.52, r) * (1.0 - smoothstep(2.04, 2.20, r));
    vec3 col = mix(uBaseColor, uBandColor, bands) + vec3(0.22) * uHighlight;
    fragColor = vec4(col, (0.42 + 0.28 * bands) * edgeFade);
    return;
  }

  vec3 L = normalize(uLightPos - vWorldPos);
  float diff = max(dot(N, L), 0.0);
  float wrapDiff = max(dot(N, L) * 0.72 + 0.28, 0.0);
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 22.0) * (uKind == 2 ? 0.12 : 0.28);

  if (uKind == 2) {
    // Faceted rocky asteroid
    vec3 col = uBaseColor * (0.28 + 0.78 * diff) + uBandColor * fresnel * 0.3 + vec3(spec);
    fragColor = vec4(col + vec3(0.18) * uHighlight, 1.0);
    return;
  }

  // Stylized procedural banded planet / moon with atmospheric rim glow
  float lat = vLocalPos.y * 7.5 + sin(vLocalPos.x * 4.5 + vLocalPos.z * 4.5) * 0.85;
  float bandMix = 0.5 + 0.5 * sin(lat);
  vec3 albedo = mix(uBaseColor, uBandColor, bandMix * 0.55);
  vec3 lit = albedo * (0.22 + 0.88 * wrapDiff) + vec3(1.0, 0.94, 0.82) * spec;
  vec3 atmo = mix(uBandColor, vec3(0.95, 0.9, 0.8), 0.4) * fresnel * (0.55 + 0.4 * uHighlight);
  fragColor = vec4(lit + atmo + vec3(0.14) * uHighlight, 1.0);
}`;

const LINE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aColor;
uniform mat4 uVP;
out vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const LINE_FS = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 fragColor;
void main() {
  fragColor = vColor;
}`;

const STAR_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aColor;
layout(location = 2) in float aSize;
uniform mat4 uVP;
out vec3 vColor;
void main() {
  vColor = aColor;
  gl_Position = uVP * vec4(aPos, 1.0);
  gl_PointSize = aSize;
}`;

const STAR_FS = `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 fragColor;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float dist = dot(d, d);
  if (dist > 0.25) discard;
  float alpha = smoothstep(0.25, 0.02, dist);
  fragColor = vec4(vColor, alpha * 0.88);
}`;

// ============================================================================
// WebGL2 Backend Wrapper
// ============================================================================
class WebGL2CosmosBackend {
  constructor(glCanvas) {
    this.canvas = glCanvas;
    this.gl = null;
    this.ready = false;
    this.triCount = 0;

    try {
      const gl = glCanvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'default' });
      if (!gl) return;
      this.gl = gl;
      this.bodyProg = this.compileProgram(BODY_VS, BODY_FS);
      this.lineProg = this.compileProgram(LINE_VS, LINE_FS);
      this.starProg = this.compileProgram(STAR_VS, STAR_FS);
      if (!this.bodyProg || !this.lineProg || !this.starProg) return;

      this.sphere = this.uploadMesh(buildSphereMesh(18, 26));
      this.asteroid = this.uploadMesh(buildAsteroidMesh());
      this.ring = this.uploadMesh(buildRingMesh());

      // Dynamic line buffer
      this.lineVao = gl.createVertexArray();
      this.linePosBuf = gl.createBuffer();
      this.lineColBuf = gl.createBuffer();
      gl.bindVertexArray(this.lineVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.linePosBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lineColBuf);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      // Static 3D starfield (1,600 stars)
      this.starCount = 1600;
      this.starVao = this.uploadStars(this.starCount);
      this.ready = true;
    } catch (err) {
      console.warn('WebGL2 unavailable, falling back to Canvas2D 3D:', err);
      this.ready = false;
    }
  }

  compileProgram(vsSrc, fsSrc) {
    const gl = this.gl;
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.warn('GLSL error:', gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn('GL link error:', gl.getProgramInfoLog(p));
      return null;
    }
    return p;
  }

  uploadMesh(mesh) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const pBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const nBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, nBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    const iBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: mesh.indices.length };
  }

  uploadStars(count) {
    const gl = this.gl;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const palette = [
      [0.98, 0.94, 0.86], [0.95, 0.84, 0.64], [0.76, 0.88, 0.98], [0.92, 0.72, 0.56],
    ];
    let seed = 1337;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const theta = rand() * Math.PI * 2;
      const r = 2400 + rand() * 1400;
      const s = Math.sqrt(1 - u * u);
      pos[i * 3] = r * s * Math.cos(theta);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * s * Math.sin(theta);
      const c = palette[i % palette.length];
      const bright = 0.55 + rand() * 0.45;
      col[i * 3] = c[0] * bright;
      col[i * 3 + 1] = c[1] * bright;
      col[i * 3 + 2] = c[2] * bright;
      sizes[i] = 1.2 + rand() * 2.2;
    }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const pb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pb);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const cb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cb);
    gl.bufferData(gl.ARRAY_BUFFER, col, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    const sb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, sb);
    gl.bufferData(gl.ARRAY_BUFFER, sizes, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return vao;
  }

  render(scene, vpMat, eye, width, height, dpr, state, timeSec) {
    const gl = this.gl;
    if (!gl || !this.ready) return;

    const targetW = Math.floor(width * dpr);
    const targetH = Math.floor(height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    gl.viewport(0, 0, targetW, targetH);
    const clearRgb = getActiveTheme().canvas.cosmosClearRgb || [0.039, 0.047, 0.067];
    gl.clearColor(clearRgb[0], clearRgb[1], clearRgb[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // 1. Background 3D starfield
    gl.depthMask(false);
    gl.useProgram(this.starProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.starProg, 'uVP'), false, vpMat);
    gl.bindVertexArray(this.starVao);
    gl.drawArrays(gl.POINTS, 0, this.starCount);

    // 2. Orbital ellipses, internal links & glowing cross-system warp lanes
    const linePos = [];
    const lineCol = [];
    const pushSeg = (ax, ay, az, bx, by, bz, r, g, b, a) => {
      linePos.push(ax, ay, az, bx, by, bz);
      lineCol.push(r, g, b, a, r, g, b, a);
    };

    // Orbits (circular planets/moons + highly eccentric grazing outer-orbit factoid comets)
    for (const body of scene.bodies) {
      if (body.kind === 'star' || !body.orbitR) continue;
      const isFactoid = body.kind === 'factoid';
      const segs = body.kind === 'moon' ? 28 : (isFactoid ? 64 : 56);
      const alpha = isFactoid ? 0.3 : (body.kind === 'asteroid' ? 0.14 : (body.kind === 'moon' ? 0.2 : 0.24));
      const col = isFactoid ? [0.46, 0.78, 0.92] : (body.kind === 'asteroid' ? [0.65, 0.58, 0.5] : [0.85, 0.8, 0.72]);

      let prev = null;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const [px, py, pz] = computeOrbitPosition(body, a);
        if (prev) pushSeg(prev[0], prev[1], prev[2], px, py, pz, col[0], col[1], col[2], alpha);
        prev = [px, py, pz];
      }
    }

    // Cross-bundle 3D Bézier warp lanes (and portal warp beams)
    const activeKey = state.hoveredKey || state.selectedKey;
    for (const br of scene.bridges) {
      const a = scene.bodyByKey.get(br.fromKey);
      if (!a) continue;
      const b = scene.bodyByKey.get(br.toKey) || scene.portals.find((p) => p.bundleId === br.toBundleId);
      if (!b) continue;
      const isHi = activeKey && (br.fromKey === activeKey || br.toKey === activeKey);
      const isPortal = !scene.bodyByKey.has(br.toKey);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2 + (isPortal ? 75 : 105);
      const midZ = (a.z + b.z) / 2;
      const steps = 22;
      const col = isPortal ? [0.42, 0.64, 0.75] : (isHi ? [0.98, 0.86, 0.48] : [0.9, 0.64, 0.27]);
      const alpha = isHi ? 0.95 : (isPortal ? 0.45 : 0.55);

      let prev = null;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        const px = mt * mt * a.x + 2 * mt * t * midX + t * t * b.x;
        const py = mt * mt * a.y + 2 * mt * t * midY + t * t * b.y;
        const pz = mt * mt * a.z + 2 * mt * t * midZ + t * t * b.z;
        if (prev) pushSeg(prev[0], prev[1], prev[2], px, py, pz, col[0], col[1], col[2], alpha);
        prev = [px, py, pz];
      }
    }

    gl.useProgram(this.lineProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProg, 'uVP'), false, vpMat);
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.linePosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(linePos), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineColBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lineCol), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.LINES, 0, linePos.length / 3);

    // 3. Opaque 3D Celestial Bodies (Stars, Planets, Moons, Faceted Factoid Planetoids / Asteroids)
    gl.depthMask(true);
    gl.useProgram(this.bodyProg);
    const uVP = gl.getUniformLocation(this.bodyProg, 'uVP');
    const uModel = gl.getUniformLocation(this.bodyProg, 'uModel');
    const uBase = gl.getUniformLocation(this.bodyProg, 'uBaseColor');
    const uBand = gl.getUniformLocation(this.bodyProg, 'uBandColor');
    const uLight = gl.getUniformLocation(this.bodyProg, 'uLightPos');
    const uEye = gl.getUniformLocation(this.bodyProg, 'uEyePos');
    const uKind = gl.getUniformLocation(this.bodyProg, 'uKind');
    const uTime = gl.getUniformLocation(this.bodyProg, 'uTime');
    const uHi = gl.getUniformLocation(this.bodyProg, 'uHighlight');

    gl.uniformMatrix4fv(uVP, false, vpMat);
    gl.uniform3fv(uEye, eye);
    gl.uniform1f(uTime, timeSec);

    let tris = 0;
    const drawMesh = (mesh, modelMat, baseRgb, bandRgb, lightPos, kind, hi) => {
      gl.uniformMatrix4fv(uModel, false, modelMat);
      gl.uniform3fv(uBase, baseRgb);
      gl.uniform3fv(uBand, bandRgb);
      gl.uniform3fv(uLight, lightPos);
      gl.uniform1i(uKind, kind);
      gl.uniform1f(uHi, hi);
      gl.bindVertexArray(mesh.vao);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
      tris += mesh.count / 3;
    };

    for (const body of scene.bodies) {
      const isHi = (state.selectedKey === body.key || state.hoveredKey === body.key) ? 1.0 : 0.0;
      const spin = timeSec * body.spinSpeed;
      const isRocky = body.kind === 'asteroid' || body.kind === 'factoid';
      const mesh = isRocky ? this.asteroid : this.sphere;
      const kindInt = body.kind === 'star' ? 0 : (isRocky ? 2 : 1);
      const model = mat4ModelTRS(
        body.x, body.y, body.z,
        isRocky ? spin * 0.65 : body.axialTilt,
        spin,
        isRocky ? spin * 0.38 : 0,
        body.radius, body.radius, body.radius
      );
      const lightPos = [body.system.cx, body.system.cy + 15, body.system.cz];
      drawMesh(mesh, model, body.baseRgb, body.bandRgb, lightPos, kindInt, isHi);
    }

    // 4. Translucent Planetary Rings & Distant Nebula Wormhole Rings
    gl.depthMask(false);
    for (const body of scene.bodies) {
      if (!body.hasRings) continue;
      const isHi = (state.selectedKey === body.key || state.hoveredKey === body.key) ? 1.0 : 0.0;
      const model = mat4ModelTRS(
        body.x, body.y, body.z,
        0.38, timeSec * 0.15, 0.22,
        body.radius, body.radius, body.radius
      );
      drawMesh(this.ring, model, body.bandRgb, [0.96, 0.85, 0.56], [body.system.cx, body.system.cy, body.system.cz], 3, isHi);
    }
    for (const p of scene.portals) {
      const model = mat4ModelTRS(p.x, p.y, p.z, 0.65, timeSec * 0.6, 0.25, 22, 22, 22);
      drawMesh(this.ring, model, [0.42, 0.64, 0.75], [0.97, 0.84, 0.46], [p.x, p.y, p.z], 3, 0.6);
      const coreModel = mat4ModelTRS(p.x, p.y, p.z, 0, timeSec * 0.8, 0, 12, 12, 12);
      drawMesh(this.sphere, coreModel, [0.22, 0.45, 0.58], [0.97, 0.84, 0.46], [p.x, p.y, p.z], 0, 0.4);
    }

    gl.depthMask(true);
    gl.bindVertexArray(null);
    this.triCount = Math.round(tris);
  }
}

// ============================================================================
// Unified 3D Cosmos Controller (Shared Scene Graph + WebGL2 & Canvas2D Engines)
// ============================================================================
export class CosmosView {
  constructor(glCanvas) {
    this.glCanvas = glCanvas;
    this.webgl = glCanvas ? new WebGL2CosmosBackend(glCanvas) : null;
    this.engine = this.webgl?.ready ? 'webgl2' : 'canvas2d'; // 'webgl2' | 'canvas2d'
    this.paused = false;

    this.systems = [];
    this.bodies = [];       // stars, planets, moons, asteroids
    this.bodyByKey = new Map();
    this.portals = [];
    this.bridges = [];
    this.internalLinks = [];
    this.stars2D = this.makeStaticStarfield(520);

    // 3D Spherical Orbit Camera
    this.cam = {
      yaw: 0.48,
      pitch: 0.42,
      dist: 640,
      tx: 0, ty: 0, tz: 0,
      targetYaw: 0.48,
      targetPitch: 0.42,
      targetDist: 640,
      targetTx: 0, targetTy: 0, targetTz: 0,
    };

    this.lastVpMat = null;
    this.lastEye = [0, 260, 580];
    this.projectedCache = new Map(); // key -> { sx, sy, sr, depth, visible }
    this.portalProjCache = new Map(); // bundleId -> { sx, sy, sr, visible }
    this.orbitTime = 0;
  }

  get webglAvailable() {
    return Boolean(this.webgl?.ready);
  }

  setEngine(mode) {
    if (mode === 'webgl2' && !this.webglAvailable) {
      this.engine = 'canvas2d';
      return false;
    }
    this.engine = mode;
    if (this.glCanvas) {
      this.glCanvas.style.display = this.engine === 'webgl2' ? 'block' : 'none';
    }
    return true;
  }

  makeStaticStarfield(count) {
    const arr = [];
    let seed = 4242;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const cols = ['#f7f0e2', '#f4d9a6', '#b8d7f0', '#e8b996'];
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const theta = rand() * Math.PI * 2;
      const r = 2400 + rand() * 1200;
      const s = Math.sqrt(1 - u * u);
      arr.push({
        x: r * s * Math.cos(theta),
        y: r * u,
        z: r * s * Math.sin(theta),
        color: cols[i % cols.length],
        size: 0.9 + rand() * 1.6,
      });
    }
    return arr;
  }

  /**
   * Builds 3D Solar Systems (and Binary / Spiral Galaxy layout for 2+ bundles) from loaded .sporos files.
   */
  buildWorkspace(bundles, resolved, draftSpores = []) {
    this.systems = [];
    this.bodies = [];
    this.bodyByKey.clear();
    this.portals = [];
    this.bridges = resolved?.bridges || [];
    this.internalLinks = [];

    const referencedKeys = resolved?.referencedKeys || new Set();
    const foreignKeys = resolved?.foreignKeys || new Set();
    const multi = bundles.length > 1;

    bundles.forEach((bundle, bIdx) => {
      let cx = 0, cy = 0, cz = 0;
      if (bundles.length === 2) {
        cx = bIdx === 0 ? -310 : 310;
        cy = bIdx === 0 ? 18 : -18;
      } else if (bundles.length >= 3) {
        const angle = (bIdx / bundles.length) * Math.PI * 2;
        const galR = 390;
        cx = Math.cos(angle) * galR;
        cz = Math.sin(angle) * galR;
        cy = Math.sin(angle * 2) * 55;
      }

      const system = {
        bundleId: bundle.bundleId,
        name: bundle.rootEntity.name || bundle.filename,
        cx, cy, cz,
        color: bIdx === 0 ? '#e5a246' : bIdx === 1 ? '#5da88c' : '#d9774a',
      };
      this.systems.push(system);

      const clusterMeta = bundle.manifest['sporos:clusters'] || {};
      const spores = [...bundle.spores].sort((a, b) => (b['sporos:weight'] ?? 0.5) - (a['sporos:weight'] ?? 0.5));
      const seedEntity = spores.find((s) => s['sporos:role'] === 'seed') || spores[0];
      const others = spores.filter((s) => s !== seedEntity);

      // 1. Central Star (seed)
      const seedId = seedEntity['@id'];
      const seedKey = sporeKey(bundle.bundleId, seedId);
      const starBody = {
        key: seedKey,
        id: seedId,
        bundleId: bundle.bundleId,
        bundleName: system.name,
        entity: seedEntity,
        name: seedEntity.name || seedId,
        kind: 'star',
        role: seedEntity['sporos:role'] || 'seed',
        weight: 1.0,
        radius: 26,
        orbitR: 0,
        orbitAngle: 0,
        orbitSpeed: 0,
        inclination: 0,
        inclPhase: 0,
        axialTilt: 0.1,
        spinSpeed: 0.25,
        hasRings: false,
        baseColor: '#f5b84c',
        bandColor: '#fff1c1',
        baseRgb: hexToRgb01('#f5b84c'),
        bandRgb: hexToRgb01('#fff1c1'),
        isPK: referencedKeys.has(seedKey),
        isFK: foreignKeys.has(seedKey),
        system,
        parentBody: null,
        x: cx, y: cy, z: cz,
      };
      this.bodies.push(starBody);
      this.bodyByKey.set(seedKey, starBody);

      // Partition remaining spores into Planets (high weight) vs Moons (supporting spores)
      const planets = [];
      const moons = [];
      others.forEach((entity) => {
        const w = typeof entity['sporos:weight'] === 'number' ? entity['sporos:weight'] : 0.7;
        if (w >= 0.78 || planets.length < 4) planets.push(entity);
        else moons.push(entity);
      });

      // 2. Orbiting Planets (higher weight = closer & warmer orbit; PK core planets wear Saturn rings!)
      planets.forEach((entity, idx) => {
        const id = entity['@id'];
        const key = sporeKey(bundle.bundleId, id);
        const w = typeof entity['sporos:weight'] === 'number' ? entity['sporos:weight'] : 0.82;
        const cluster = entity['sporos:cluster'] || 'general';
        const baseHex = clusterMeta[cluster]?.color || (idx % 2 === 0 ? '#5da88c' : '#d9774a');
        const bandHex = idx % 3 === 0 ? '#e8c488' : (idx % 3 === 1 ? '#8dd4ba' : '#96c4db');
        const orbitR = 82 + idx * 42 + (1 - w) * 35;
        const orbitAngle = (idx / Math.max(1, planets.length)) * Math.PI * 2 + bIdx * 0.9;
        const isPK = referencedKeys.has(key);
        const isFK = foreignKeys.has(key);

        const planet = {
          key,
          id,
          bundleId: bundle.bundleId,
          bundleName: system.name,
          entity,
          name: entity.name || id,
          kind: 'planet',
          role: entity['sporos:role'] || 'source',
          weight: w,
          radius: 10 + w * 7,
          orbitR,
          orbitAngle,
          orbitSpeed: 0.14 / Math.pow(orbitR / 90, 0.65),
          inclination: ((idx % 2 === 0 ? 1 : -1) * (0.06 + (idx % 3) * 0.045)),
          inclPhase: idx * 1.3,
          axialTilt: 0.18 + (idx % 3) * 0.08,
          spinSpeed: 0.35 + (idx % 3) * 0.12,
          hasRings: isPK || entity['sporos:role'] === 'brief',
          baseColor: baseHex,
          bandColor: bandHex,
          baseRgb: hexToRgb01(baseHex),
          bandRgb: hexToRgb01(bandHex),
          isPK,
          isFK,
          system,
          parentBody: null,
          x: cx, y: cy, z: cz,
        };
        this.bodies.push(planet);
        this.bodyByKey.set(key, planet);
      });

      // 3. Moons orbiting related parent planets
      moons.forEach((entity, idx) => {
        const id = entity['@id'];
        const key = sporeKey(bundle.bundleId, id);
        const w = typeof entity['sporos:weight'] === 'number' ? entity['sporos:weight'] : 0.68;
        const firstLocalRel = (entity['sporos:relations'] || []).find((r) => !r.targetBundle);
        const parentKey = firstLocalRel ? sporeKey(bundle.bundleId, firstLocalRel.target) : null;
        const parentBody = (parentKey && this.bodyByKey.get(parentKey)) || this.bodies[this.bodies.length - 1] || starBody;
        const isPlanetParent = parentBody && parentBody.kind === 'planet';

        const moon = {
          key,
          id,
          bundleId: bundle.bundleId,
          bundleName: system.name,
          entity,
          name: entity.name || id,
          kind: 'moon',
          role: entity['sporos:role'] || 'source',
          weight: w,
          radius: 6.5 + w * 3.5,
          orbitR: isPlanetParent ? 30 + (idx % 3) * 11 : 175 + idx * 24,
          orbitAngle: idx * 2.1,
          orbitSpeed: isPlanetParent ? 0.55 : 0.1,
          inclination: 0.24 * (idx % 2 === 0 ? 1 : -1),
          inclPhase: idx * 0.8,
          axialTilt: 0.1,
          spinSpeed: 0.45,
          hasRings: false,
          baseColor: '#8ea3b0',
          bandColor: '#d2dfe8',
          baseRgb: hexToRgb01('#8ea3b0'),
          bandRgb: hexToRgb01('#d2dfe8'),
          isPK: referencedKeys.has(key),
          isFK: foreignKeys.has(key),
          system,
          parentBody: isPlanetParent ? parentBody : null,
          x: cx, y: cy, z: cz,
        };
        this.bodies.push(moon);
        this.bodyByKey.set(key, moon);
      });

      // 4. Impactful Outer-Orbit Factoids (highly eccentric grazing planetoids/comets from
      // neighboring domains that dip near this bundle's topics at perihelion, then sweep back out!)
      const factoids = Array.isArray(bundle.manifest['sporos:factoids']) ? bundle.manifest['sporos:factoids'] : [];
      const outerBaseR = 82 + planets.length * 42 + 78;
      factoids.forEach((f, idx) => {
        const targetKey = f.targetSpore ? sporeKey(bundle.bundleId, f.targetSpore) : null;
        const grazedBody = targetKey ? this.bodyByKey.get(targetKey) : null;
        const ecc = typeof f.eccentricity === 'number' ? f.eccentricity : 0.62;
        // Perihelion dips near the grazed planet's orbit; aphelion sweeps far outside the solar system!
        const perihelionR = grazedBody ? Math.max(96, grazedBody.orbitR + 14) : (outerBaseR * 0.56);
        const semiMajorA = perihelionR / (1 - ecc);
        const fKey = `factoid::${bundle.bundleId}::${f.id || idx}`;
        const factBody = {
          key: fKey,
          id: f.id || `factoid-${idx}`,
          bundleId: bundle.bundleId,
          bundleName: system.name,
          entity: null,
          factoid: f,
          targetSpore: f.targetSpore || null,
          name: f.title,
          domain: f.domain || 'Outer Orbit',
          kind: 'factoid',
          role: 'factoid',
          weight: 0.48,
          radius: 7.4,
          orbitR: semiMajorA,
          eccentricity: ecc,
          perihelionYaw: (idx / Math.max(1, factoids.length)) * Math.PI * 2 + bIdx * 1.15,
          orbitAngle: (idx * 1.55) % (Math.PI * 2),
          orbitSpeed: 0.085,
          inclination: (idx % 2 === 0 ? 1 : -1) * (0.24 + (idx % 3) * 0.08),
          inclPhase: idx * 1.2,
          axialTilt: 0.4,
          spinSpeed: 0.8 + (idx % 3) * 0.25,
          hasRings: false,
          baseColor: '#76c5e0',
          bandColor: '#dff7ff',
          baseRgb: hexToRgb01('#76c5e0'),
          bandRgb: hexToRgb01('#dff7ff'),
          isPK: false,
          isFK: false,
          system,
          parentBody: null,
          x: cx, y: cy, z: cz,
        };
        this.bodies.push(factBody);
        this.bodyByKey.set(fKey, factBody);
      });

      // 4b. Phase-1 Research Leads (from leads.json, if present)
      const leads = bundle.leads?.leads || [];
      leads.forEach((lead, i) => {
        const ast = {
          key: `asteroid::${bundle.bundleId}::${i}`,
          id: lead.id || `lead-${i}`,
          bundleId: bundle.bundleId,
          bundleName: system.name,
          entity: null,
          lead,
          name: lead.title,
          kind: 'asteroid',
          role: 'lead',
          weight: 0.35,
          radius: 5.8,
          orbitR: outerBaseR + (i % 3) * 20,
          eccentricity: 0.32,
          perihelionYaw: i * 1.4,
          orbitAngle: (i / Math.max(1, leads.length)) * Math.PI * 2 + 0.35,
          orbitSpeed: 0.055,
          inclination: ((i % 2 === 0 ? 1 : -1) * 0.16),
          inclPhase: i * 1.1,
          axialTilt: 0.4,
          spinSpeed: 0.9 + (i % 4) * 0.25,
          hasRings: false,
          baseColor: '#c99764',
          bandColor: '#e6c89c',
          baseRgb: hexToRgb01('#c99764'),
          bandRgb: hexToRgb01('#e6c89c'),
          isPK: false,
          isFK: false,
          system,
          parentBody: null,
          x: cx, y: cy, z: cz,
        };
        this.bodies.push(ast);
        this.bodyByKey.set(ast.key, ast);
      });

      // 4c. Intra-bundle spore-to-spore relationship links (visible in BOTH WebGL2 & 2D-3D!)
      const seenPairs = new Set();
      for (const entity of bundle.spores) {
        const fromKey = sporeKey(bundle.bundleId, entity['@id']);
        for (const rel of entity['sporos:relations'] || []) {
          if (rel.targetBundle) continue;
          const toKey = sporeKey(bundle.bundleId, rel.target);
          if (!this.bodyByKey.has(fromKey) || !this.bodyByKey.has(toKey) || fromKey === toKey) continue;
          const pairId = fromKey < toKey ? `${fromKey}|${toKey}` : `${toKey}|${fromKey}`;
          if (seenPairs.has(pairId)) continue;
          seenPairs.add(pairId);
          this.internalLinks.push({
            fromKey,
            toKey,
            type: rel.type || 'relatesTo',
            label: rel.label || rel.type || 'relatesTo',
          });
        }
      }
    });

    // 5. Distant Nebula Wormholes for Unloaded Linked Syllabi
    const unloaded = resolved?.unloadedPortals || [];
    unloaded.forEach((portal, idx) => {
      this.portals.push({
        portal,
        bundleId: portal.bundleId,
        name: portal.name || portal.bundleId,
        summary: portal.summary || 'Fly closer or click to unlock linked solar system.',
        x: 520,
        y: (idx - (unloaded.length - 1) / 2) * 130 + 20,
        z: -60,
        radius: 36,
      });
    });

    this.stepOrbits(0, null);
  }

  resetCamera(bundleCount = 1) {
    this.cam.targetYaw = 0.44;
    this.cam.targetPitch = 0.4;
    this.cam.targetDist = bundleCount > 1 ? 920 : 590;
    this.cam.targetTx = 0;
    this.cam.targetTy = 0;
    this.cam.targetTz = 0;
  }

  flyToSystem(bundleId) {
    const sys = this.systems.find((s) => s.bundleId === bundleId);
    if (!sys) return;
    this.cam.targetTx = sys.cx;
    this.cam.targetTy = sys.cy;
    this.cam.targetTz = sys.cz;
    this.cam.targetDist = 520;
  }

  flyToBody(key) {
    const b = this.bodyByKey.get(key);
    if (!b) return;
    this.cam.targetTx = b.x;
    this.cam.targetTy = b.y;
    this.cam.targetTz = b.z;
    this.cam.targetDist = Math.min(this.cam.targetDist, 320);
  }

  flyToPortal(portalObj) {
    if (!portalObj) return;
    this.cam.targetTx = portalObj.x;
    this.cam.targetTy = portalObj.y;
    this.cam.targetTz = portalObj.z;
    this.cam.targetDist = 360;
  }

  orbitBy(dx, dy) {
    this.cam.targetYaw -= dx * 0.0046;
    this.cam.targetPitch = Math.max(-1.35, Math.min(1.35, this.cam.targetPitch + dy * 0.0044));
  }

  panBy(dx, dy) {
    // True camera-plane panning (accounts for both yaw & pitch so you can freely
    // leave the origin and glide to any vector point or star system in 3D space)
    const scale = Math.max(0.45, this.cam.dist * 0.00175);
    const cosY = Math.cos(this.cam.yaw);
    const sinY = Math.sin(this.cam.yaw);
    const cosP = Math.cos(this.cam.pitch);
    const sinP = Math.sin(this.cam.pitch);

    // Camera Right vector = (cosY, 0, -sinY)
    const rx = cosY;
    const rz = -sinY;
    // Camera Up vector = (-sinY * sinP, cosP, -cosY * sinP)
    const ux = -sinY * sinP;
    const uy = cosP;
    const uz = -cosY * sinP;

    this.cam.targetTx += (-dx * rx + dy * ux) * scale;
    this.cam.targetTy += (dy * uy) * scale;
    this.cam.targetTz += (-dx * rz + dy * uz) * scale;
  }

  zoomBy(factor) {
    this.cam.targetDist = Math.max(120, Math.min(2600, this.cam.targetDist * factor));
  }

  stepOrbits(dtSec, hoveredKey) {
    if (!this.paused) {
      this.orbitTime += dtSec;
    }
    for (const body of this.bodies) {
      if (body.kind === 'star') {
        body.x = body.system.cx;
        body.y = body.system.cy;
        body.z = body.system.cz;
        continue;
      }
      if (!this.paused && hoveredKey !== body.key) {
        // Kepler's 2nd law feel: eccentric comets move gently faster near perihelion and linger in outer space
        const keplerBoost = body.eccentricity
          ? (0.55 + 0.95 * Math.pow(Math.max(0.25, 1 + body.eccentricity * Math.cos(body.orbitAngle)), 1.25))
          : 1;
        body.orbitAngle += body.orbitSpeed * keplerBoost * dtSec;
      }
      const [px, py, pz] = computeOrbitPosition(body, body.orbitAngle);
      body.x = px;
      body.y = py;
      body.z = pz;
    }
  }

  computeCamera(width, height) {
    const c = this.cam;
    c.yaw += (c.targetYaw - c.yaw) * 0.16;
    c.pitch += (c.targetPitch - c.pitch) * 0.16;
    c.dist += (c.targetDist - c.dist) * 0.16;
    c.tx += (c.targetTx - c.tx) * 0.18;
    c.ty += (c.targetTy - c.ty) * 0.18;
    c.tz += (c.targetTz - c.tz) * 0.18;

    const eye = [
      c.tx + c.dist * Math.cos(c.pitch) * Math.sin(c.yaw),
      c.ty + c.dist * Math.sin(c.pitch),
      c.tz + c.dist * Math.cos(c.pitch) * Math.cos(c.yaw),
    ];
    const proj = mat4Perspective(Math.PI / 3.4, Math.max(0.5, width / Math.max(1, height)), 10, 8000);
    const view = mat4LookAt(eye, [c.tx, c.ty, c.tz], [0, 1, 0]);
    this.lastVpMat = mat4Multiply(proj, view);
    this.lastEye = eye;
    return { vpMat: this.lastVpMat, eye };
  }

  project3D(x, y, z, width, height) {
    const m = this.lastVpMat;
    if (!m) return { sx: -9999, sy: -9999, w: -1, visible: false };
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 1) return { sx: -9999, sy: -9999, w: cw, visible: false };
    const nx = cx / cw;
    const ny = cy / cw;
    return {
      sx: (nx * 0.5 + 0.5) * width,
      sy: (0.5 - ny * 0.5) * height,
      w: cw,
      ndcZ: cz / cw,
      visible: Math.abs(nx) <= 1.35 && Math.abs(ny) <= 1.35,
    };
  }

  /**
   * Projects all bodies & portals once per frame for hit-testing, viewport lazy-loading, and 2D HUD overlays.
   */
  updateProjections(width, height) {
    this.projectedCache.clear();
    this.portalProjCache.clear();
    const focalScale = (height / 2) / Math.tan(Math.PI / 6.8);

    for (const body of this.bodies) {
      const p = this.project3D(body.x, body.y, body.z, width, height);
      const sr = p.w > 1 ? Math.max(3, (body.radius / p.w) * focalScale) : 0;
      this.projectedCache.set(body.key, { ...p, sr, body });
    }
    for (const portal of this.portals) {
      const p = this.project3D(portal.x, portal.y, portal.z, width, height);
      const sr = p.w > 1 ? Math.max(12, (portal.radius / p.w) * focalScale) : 0;
      this.portalProjCache.set(portal.bundleId, { ...p, sr, portal });
    }
  }

  getScreenPortalAnchors() {
    const out = [];
    for (const entry of this.portalProjCache.values()) {
      if (entry.visible) {
        out.push({
          bundleId: entry.portal.bundleId,
          portal: entry.portal.portal,
          sx: entry.sx,
          sy: entry.sy,
        });
      }
    }
    return out;
  }

  /**
   * Main render dispatch: draws WebGL2 (if selected & ready) OR Canvas2D 3D fallback,
   * followed by crisp 2D labels, portal charge rings, and X-Ray telemetry.
   */
  render(ctx2d, width, height, dpr, state, dtSec, timeMs, portalChargeMap = new Map()) {
    const timeSec = timeMs * 0.001;
    this.stepOrbits(dtSec, state.hoveredKey);
    const { vpMat, eye } = this.computeCamera(width, height);
    this.updateProjections(width, height);

    if (this.engine === 'webgl2' && this.webglAvailable) {
      if (this.glCanvas) this.glCanvas.style.display = 'block';
      this.webgl.render(this, vpMat, eye, width, height, dpr, state, timeSec);
      ctx2d.clearRect(0, 0, width, height);
    } else {
      if (this.glCanvas) this.glCanvas.style.display = 'none';
      this.renderCanvas2D(ctx2d, width, height, state, timeSec);
    }

    this.renderHudOverlay(ctx2d, width, height, state, portalChargeMap, timeSec);
  }

  // ==========================================================================
  // Pure Canvas2D Projected 3D Engine (Zero WebGL Fallback & Toggleable Mode)
  // ==========================================================================
  renderCanvas2D(ctx, width, height, state, timeSec) {
    const pal = getActiveTheme().canvas;
    // Deep space radial background
    const bg = ctx.createRadialGradient(width * 0.5, height * 0.45, 30, width * 0.5, height * 0.45, Math.max(width, height) * 0.8);
    bg.addColorStop(0, pal.cosmosBg?.[0] || '#101622');
    bg.addColorStop(0.55, pal.cosmosBg?.[1] || '#0a0e16');
    bg.addColorStop(1, pal.cosmosBg?.[2] || '#06080d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // 1. 3D Projected Starfield
    for (const s of this.stars2D) {
      const p = this.project3D(s.x, s.y, s.z, width, height);
      if (!p.visible) continue;
      ctx.fillStyle = s.color;
      ctx.globalAlpha = 0.72;
      ctx.fillRect(p.sx, p.sy, s.size, s.size);
    }
    ctx.globalAlpha = 1;

    // 2. Projected 3D Tilted Orbital Ellipses (including eccentric grazing factoid orbits)
    for (const body of this.bodies) {
      if (body.kind === 'star' || !body.orbitR) continue;
      const isFactoid = body.kind === 'factoid';
      const segs = body.kind === 'moon' ? 24 : (isFactoid ? 60 : 48);
      ctx.save();
      ctx.strokeStyle = isFactoid
        ? 'rgba(118, 197, 224, 0.34)'
        : (body.kind === 'asteroid' ? 'rgba(180, 165, 145, 0.14)' : (pal.cosmosOrbit || 'rgba(232, 220, 200, 0.2)'));
      ctx.lineWidth = isFactoid ? 1.15 : 1;
      if (isFactoid) ctx.setLineDash([5, 5]);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const [px, py, pz] = computeOrbitPosition(body, a);
        const p = this.project3D(px, py, pz, width, height);
        if (!p.visible) { started = false; continue; }
        if (!started) { ctx.moveTo(p.sx, p.sy); started = true; }
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3. Painter's Algorithm Depth-Sorted Celestial Bodies + Wormhole Portals (Far -> Near)
    // (Note: Internal spore links & cross-system warp lanes render in crisp Retina 2D inside
    // renderRelationshipArcs() so WebGL2 and 2D-3D have 100% visual parity!)
    const drawList = [];
    for (const entry of this.projectedCache.values()) {
      if (entry.visible) drawList.push({ type: 'body', w: entry.w, entry });
    }
    for (const entry of this.portalProjCache.values()) {
      if (entry.visible) drawList.push({ type: 'portal', w: entry.w, entry });
    }
    drawList.sort((a, b) => b.w - a.w);

    for (const item of drawList) {
      if (item.type === 'portal') {
        const { sx, sy, sr } = item.entry;
        ctx.save();
        ctx.translate(sx, sy);
        const halo = ctx.createRadialGradient(0, 0, sr * 0.2, 0, 0, sr * 1.45);
        halo.addColorStop(0, 'rgba(247, 214, 116, 0.7)');
        halo.addColorStop(0.45, 'rgba(107, 163, 190, 0.45)');
        halo.addColorStop(1, 'rgba(107, 163, 190, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0, sr * 1.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.rotate(timeSec * 0.4);
        ctx.strokeStyle = '#9dd0e8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, sr * 1.15, sr * 0.45, 0.25, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const { sx, sy, sr, body } = item.entry;
      const isHi = state.selectedKey === body.key || state.hoveredKey === body.key;

      ctx.save();
      ctx.translate(sx, sy);

      if (body.kind === 'star') {
        const corona = ctx.createRadialGradient(0, 0, sr * 0.35, 0, 0, sr * 2.4);
        corona.addColorStop(0, '#fff9e0');
        corona.addColorStop(0.35, '#f5b84c');
        corona.addColorStop(0.7, 'rgba(229, 140, 46, 0.22)');
        corona.addColorStop(1, 'rgba(229, 140, 46, 0)');
        ctx.fillStyle = corona;
        ctx.beginPath();
        ctx.arc(0, 0, sr * 2.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fff3c4';
        ctx.beginPath();
        ctx.arc(0, 0, sr, 0, Math.PI * 2);
        ctx.fill();
      } else if (body.kind === 'factoid') {
        // Luminous icy-cyan outer-orbit factoid comet nucleus & coma
        const coma = ctx.createRadialGradient(0, 0, sr * 0.2, 0, 0, sr * 2.1);
        coma.addColorStop(0, 'rgba(223, 247, 255, 0.95)');
        coma.addColorStop(0.45, 'rgba(118, 197, 224, 0.55)');
        coma.addColorStop(1, 'rgba(118, 197, 224, 0)');
        ctx.fillStyle = coma;
        ctx.beginPath();
        ctx.arc(0, 0, sr * 2.1, 0, Math.PI * 2);
        ctx.fill();

        ctx.rotate(timeSec * body.spinSpeed + body.orbitAngle);
        ctx.fillStyle = body.bandColor;
        ctx.strokeStyle = isHi ? '#f7d674' : body.baseColor;
        ctx.lineWidth = isHi ? 2 : 1.2;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2;
          const r = sr * (0.78 + 0.28 * ((k * 3) % 2));
          if (k === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
          else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (body.kind === 'asteroid') {
        // Faceted rotating polygon rock
        ctx.rotate(timeSec * body.spinSpeed + body.orbitAngle);
        ctx.fillStyle = body.baseColor;
        ctx.strokeStyle = body.bandColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let k = 0; k < 7; k++) {
          const ang = (k / 7) * Math.PI * 2;
          const r = sr * (0.72 + 0.35 * ((k * 3) % 2));
          if (k === 0) ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
          else ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        // Back half of Saturn rings
        if (body.hasRings) {
          ctx.save();
          ctx.rotate(-0.24);
          ctx.strokeStyle = 'rgba(244, 212, 140, 0.55)';
          ctx.lineWidth = Math.max(2, sr * 0.28);
          ctx.beginPath();
          ctx.ellipse(0, 0, sr * 1.95, sr * 0.55, 0, Math.PI, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Shaded 3D sphere using star direction
        const starProj = this.project3D(body.system.cx, body.system.cy, body.system.cz, width, height);
        const ldx = starProj.sx - sx;
        const ldy = starProj.sy - sy;
        const lLen = Math.hypot(ldx, ldy) || 1;
        const lx = (ldx / lLen) * sr * 0.42;
        const ly = (ldy / lLen) * sr * 0.42;

        const g = ctx.createRadialGradient(lx, ly, sr * 0.12, 0, 0, sr);
        g.addColorStop(0, body.bandColor);
        g.addColorStop(0.55, body.baseColor);
        g.addColorStop(1, '#0d1016');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, sr, 0, Math.PI * 2);
        ctx.fill();

        // Atmospheric Fresnel rim
        ctx.strokeStyle = isHi ? '#f7d674' : 'rgba(244, 236, 216, 0.25)';
        ctx.lineWidth = isHi ? 2.2 : 1;
        ctx.stroke();

        // Front half of Saturn rings wrapping over planet
        if (body.hasRings) {
          ctx.save();
          ctx.rotate(-0.24);
          ctx.strokeStyle = 'rgba(247, 214, 116, 0.8)';
          ctx.lineWidth = Math.max(2, sr * 0.28);
          ctx.beginPath();
          ctx.ellipse(0, 0, sr * 1.95, sr * 0.55, 0, 0, Math.PI);
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.restore();
    }
  }

  // ==========================================================================
  // Unified Relationship Links & Warp Lanes (Retina 2D Parity for WebGL2 & 2D-3D)
  // ==========================================================================
  renderRelationshipArcs(ctx, width, height, state, timeSec) {
    const pal = getActiveTheme().canvas;
    const activeKey = state.hoveredKey || state.selectedKey || null;

    // 1. Intra-bundle spore-to-spore constellation links (buildsOn, synthesizes, etc.)
    for (const link of this.internalLinks) {
      const a = this.bodyByKey.get(link.fromKey);
      const b = this.bodyByKey.get(link.toKey);
      if (!a || !b) continue;
      const isHi = Boolean(activeKey && (link.fromKey === activeKey || link.toKey === activeKey));
      const dim = Boolean(activeKey && !isHi);

      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2 + 28;
      const midZ = (a.z + b.z) / 2;

      ctx.save();
      ctx.globalAlpha = dim ? 0.14 : (isHi ? 0.95 : 0.45);
      ctx.strokeStyle = isHi ? (pal.cosmosLinkHi || '#f7d674') : (pal.cosmosLink || 'rgba(210, 226, 240, 0.38)');
      ctx.lineWidth = isHi ? 2.4 : 1.25;
      ctx.beginPath();
      let started = false;
      for (let s = 0; s <= 16; s++) {
        const t = s / 16;
        const mt = 1 - t;
        const px = mt * mt * a.x + 2 * mt * t * midX + t * t * b.x;
        const py = mt * mt * a.y + 2 * mt * t * midY + t * t * b.y;
        const pz = mt * mt * a.z + 2 * mt * t * midZ + t * t * b.z;
        const pt = this.project3D(px, py, pz, width, height);
        if (!pt.visible) { started = false; continue; }
        if (!started) { ctx.moveTo(pt.sx, pt.sy); started = true; }
        else ctx.lineTo(pt.sx, pt.sy);
      }
      ctx.stroke();

      if (isHi) {
        const midPt = this.project3D(
          0.25 * a.x + 0.5 * midX + 0.25 * b.x,
          0.25 * a.y + 0.5 * midY + 0.25 * b.y,
          0.25 * a.z + 0.5 * midZ + 0.25 * b.z,
          width,
          height
        );
        if (midPt.visible) {
          ctx.globalAlpha = 0.95;
          ctx.font = '700 9.5px ui-monospace, SFMono-Regular, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = pal.cosmosLinkHi || '#f7d674';
          ctx.fillText(link.type, midPt.sx, midPt.sy - 6);
        }
      }
      ctx.restore();
    }

    // 2. Cross-bundle 3D Bézier Warp Lanes & Wormhole Portal Beams + Photon Pulses
    for (const br of this.bridges) {
      const a = this.bodyByKey.get(br.fromKey);
      if (!a) continue;
      const b = this.bodyByKey.get(br.toKey) || this.portals.find((p) => p.bundleId === br.toBundleId);
      if (!b) continue;
      const isHi = Boolean(activeKey && (br.fromKey === activeKey || br.toKey === activeKey));
      const isPortal = !this.bodyByKey.has(br.toKey);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2 + (isPortal ? 75 : 105);
      const midZ = (a.z + b.z) / 2;

      ctx.save();
      ctx.strokeStyle = isPortal
        ? 'rgba(118, 197, 224, 0.7)'
        : (isHi ? (pal.cosmosBridgeHi || '#ffe07d') : (pal.cosmosBridge || 'rgba(229, 162, 70, 0.72)'));
      ctx.lineWidth = isHi ? 3.1 : (isPortal ? 1.8 : 2.15);
      if (isPortal) ctx.setLineDash([7, 5]);
      ctx.beginPath();
      let started = false;
      for (let s = 0; s <= 22; s++) {
        const t = s / 22;
        const mt = 1 - t;
        const px = mt * mt * a.x + 2 * mt * t * midX + t * t * b.x;
        const py = mt * mt * a.y + 2 * mt * t * midY + t * t * b.y;
        const pz = mt * mt * a.z + 2 * mt * t * midZ + t * t * b.z;
        const pt = this.project3D(px, py, pz, width, height);
        if (!pt.visible) { started = false; continue; }
        if (!started) { ctx.moveTo(pt.sx, pt.sy); started = true; }
        else ctx.lineTo(pt.sx, pt.sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Traveling luminous photon bead along warp lane
      const pulseT = (timeSec * 0.35) % 1;
      const mpt = 1 - pulseT;
      const ptx = mpt * mpt * a.x + 2 * mpt * pulseT * midX + pulseT * pulseT * b.x;
      const pty = mpt * mpt * a.y + 2 * mpt * pulseT * midY + pulseT * pulseT * b.y;
      const ptz = mpt * mpt * a.z + 2 * mpt * pulseT * midZ + pulseT * pulseT * b.z;
      const ppt = this.project3D(ptx, pty, ptz, width, height);
      if (ppt.visible) {
        ctx.fillStyle = isPortal ? '#9ee8ff' : '#fff2b8';
        ctx.beginPath();
        ctx.arc(ppt.sx, ppt.sy, isHi ? 4.2 : 3.0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // ==========================================================================
  // Crisp Retina 2D HUD Overlay (Links, Labels, Comet Tails, Portal Rings, X-Ray)
  // ==========================================================================
  renderHudOverlay(ctx, width, height, state, portalChargeMap, timeSec = 0) {
    ctx.save();

    // Draw crisp Retina spore-to-spore & cross-system relationship arcs in BOTH WebGL2 and 2D-3D!
    this.renderRelationshipArcs(ctx, width, height, state, timeSec);

    // Solar System Region Headers
    for (const sys of this.systems) {
      const p = this.project3D(sys.cx, sys.cy + 65, sys.cz, width, height);
      if (!p.visible) continue;
      ctx.font = '700 10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = sys.color;
      ctx.fillText(`${sys.name.toUpperCase()} SYSTEM`, p.sx, p.sy);
    }

    // Planet / Star / Moon / Outer-Orbit Factoid Comet Labels & Tails
    for (const entry of this.projectedCache.values()) {
      if (!entry.visible) continue;
      const { sx, sy, sr, body } = entry;
      const isSelected = state.selectedKey === body.key;
      const isHovered = state.hoveredKey === body.key;
      const isFactoid = body.kind === 'factoid';
      if (body.kind === 'asteroid' && !isHovered && !isSelected) continue;
      if (sr < 3.5 && !isHovered && !isSelected && !isFactoid) continue;

      if (isFactoid) {
        // Luminous icy-cyan solar-wind comet tail streaming radially away from the host star
        const starProj = this.project3D(body.system.cx, body.system.cy, body.system.cz, width, height);
        const dx = sx - starProj.sx;
        const dy = sy - starProj.sy;
        const dLen = Math.hypot(dx, dy) || 1;
        const ux = dx / dLen;
        const uy = dy / dLen;
        const tailLen = Math.max(24, Math.min(76, sr * 5.6));
        const tx = sx + ux * tailLen;
        const ty = sy + uy * tailLen;
        const px = -uy;
        const py = ux;
        const spread = Math.max(4, sr * 0.9);

        const tailGrad = ctx.createLinearGradient(sx, sy, tx, ty);
        tailGrad.addColorStop(0, isSelected || isHovered ? 'rgba(247, 214, 116, 0.72)' : 'rgba(158, 232, 255, 0.65)');
        tailGrad.addColorStop(0.45, 'rgba(118, 197, 224, 0.28)');
        tailGrad.addColorStop(1, 'rgba(118, 197, 224, 0)');
        ctx.fillStyle = tailGrad;
        ctx.beginPath();
        ctx.moveTo(sx + px * (sr * 0.45), sy + py * (sr * 0.45));
        ctx.lineTo(tx + px * spread, ty + py * spread);
        ctx.lineTo(tx - px * spread, ty - py * spread);
        ctx.lineTo(sx - px * (sr * 0.45), sy - py * (sr * 0.45));
        ctx.closePath();
        ctx.fill();

        // Subtle coma ring around grazing factoid comet
        ctx.strokeStyle = isSelected || isHovered ? '#f7d674' : 'rgba(158, 232, 255, 0.55)';
        ctx.lineWidth = isSelected || isHovered ? 1.8 : 1.1;
        ctx.beginPath();
        ctx.arc(sx, sy, sr + (isSelected || isHovered ? 6 : 3.5), 0, Math.PI * 2);
        ctx.stroke();

        // If hovering/selecting a factoid, draw a faint dotted tether to the grazed spore!
        if ((isHovered || isSelected) && body.targetSpore) {
          const targetEntry = this.projectedCache.get(sporeKey(body.bundleId, body.targetSpore));
          if (targetEntry && targetEntry.visible) {
            ctx.save();
            ctx.strokeStyle = 'rgba(158, 232, 255, 0.75)';
            ctx.lineWidth = 1.4;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(targetEntry.sx, targetEntry.sy);
            ctx.stroke();
            ctx.restore();
          }
        }
      } else if (isSelected || isHovered) {
        ctx.strokeStyle = '#f7d674';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sx, sy, sr + 6, 0, Math.PI * 2);
        ctx.stroke();
      }

      const shortName = body.name.length > 24 ? body.name.slice(0, 22) + '…' : body.name;
      ctx.font = isSelected || isHovered ? '600 11.5px ui-sans-serif, system-ui, sans-serif' : (isFactoid ? '500 10px ui-sans-serif, system-ui, sans-serif' : '500 10.5px ui-sans-serif, system-ui, sans-serif');
      ctx.textAlign = 'center';
      ctx.fillStyle = isSelected || isHovered
        ? '#f7d674'
        : (isFactoid ? 'rgba(174, 232, 252, 0.92)' : 'rgba(238, 231, 218, 0.88)');
      ctx.fillText(isFactoid ? `✦ ${shortName}` : shortName, sx, sy + sr + 15);

      if (isFactoid && (isHovered || isSelected)) {
        ctx.font = '700 9px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = '#9ee8ff';
        ctx.fillText(`OUTER FACTOID · ${(body.domain || 'NEIGHBOR').toUpperCase()}`, sx, sy - sr - 10);
      } else if (state.xray) {
        ctx.font = '9px ui-monospace, SFMono-Regular, monospace';
        ctx.fillStyle = '#8ee0be';
        ctx.fillText(`${body.kind.toUpperCase()} (${Math.round(body.x)},${Math.round(body.y)},${Math.round(body.z)})`, sx, sy - sr - 8);
      }
    }

    // Distant Nebula Wormhole Labels & Lazy-Load Radial Charge Arc
    for (const entry of this.portalProjCache.values()) {
      if (!entry.visible) continue;
      const { sx, sy, sr, portal } = entry;
      const charge = portalChargeMap.get(portal.bundleId) || 0;

      ctx.save();
      ctx.translate(sx, sy);
      ctx.strokeStyle = charge > 0 ? '#f7d674' : 'rgba(107, 163, 190, 0.72)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(26, sr + 6), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      if (charge > 0) {
        ctx.strokeStyle = '#f7d674';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(31, sr + 11), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, charge));
        ctx.stroke();
      }

      ctx.font = '700 9.5px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#9dd0e8';
      ctx.fillText(charge > 0 ? 'UNLOCKING SOLAR SYSTEM…' : 'WORMHOLE PORTAL', 0, -Math.max(32, sr + 12));
      ctx.font = '600 11.5px ui-sans-serif, system-ui, sans-serif';
      ctx.fillStyle = '#f2ebe0';
      ctx.fillText(portal.name, 0, Math.max(42, sr + 22));
      ctx.restore();
    }

    ctx.restore();
  }

  hitTest(sx, sy, lockedKey = null) {
    // Sticky hover lock: if the pointer is already hovering a planet/star/factoid and
    // stays within its hit radius (+hysteresis), keep focus locked onto it so
    // passing bodies in front or behind can NEVER steal focus!
    if (lockedKey) {
      const locked = this.projectedCache.get(lockedKey);
      if (locked && locked.visible) {
        const lockR = Math.max(20, locked.sr + 10);
        if (Math.hypot(sx - locked.sx, sy - locked.sy) <= lockR) {
          return locked.body;
        }
      }
    }

    // Otherwise check nearest-to-camera bodies first
    const hits = [];
    for (const entry of this.projectedCache.values()) {
      if (!entry.visible) continue;
      const hitR = Math.max(14, entry.sr + 6);
      if (Math.hypot(sx - entry.sx, sy - entry.sy) <= hitR) {
        hits.push(entry);
      }
    }
    if (hits.length === 0) return null;
    hits.sort((a, b) => a.w - b.w);
    return hits[0].body;
  }

  hitTestPortal(sx, sy) {
    for (const entry of this.portalProjCache.values()) {
      if (!entry.visible) continue;
      if (Math.hypot(sx - entry.sx, sy - entry.sy) <= Math.max(34, entry.sr + 10)) {
        return entry.portal;
      }
    }
    return null;
  }

  getTelemetry() {
    return {
      activeEngine: this.engine,
      webgl2Supported: this.webglAvailable,
      trianglesRendered: this.engine === 'webgl2' ? (this.webgl?.triCount || 0) : 0,
      solarSystems: this.systems.length,
      celestialBodies: this.bodies.length,
      outerFactoids: this.bodies.filter((b) => b.kind === 'factoid').length,
      cameraSpherical: {
        yawDeg: Math.round((this.cam.yaw * 180) / Math.PI),
        pitchDeg: Math.round((this.cam.pitch * 180) / Math.PI),
        distance: Math.round(this.cam.dist),
      },
      orbitsPaused: this.paused,
    };
  }
}

/**
 * Computes 3D orbital coordinates for both circular planetary/lunar orbits
 * and eccentric conic-section grazing factoid comet orbits around a focus star.
 */
function computeOrbitPosition(body, angle) {
  const cx = body.parentBody ? body.parentBody.x : body.system.cx;
  const cy = body.parentBody ? body.parentBody.y : body.system.cy;
  const cz = body.parentBody ? body.parentBody.z : body.system.cz;
  const a = body.orbitR || 0;
  const incl = body.inclination || 0;
  const inclPhase = body.inclPhase || 0;

  if (body.eccentricity && body.eccentricity > 0) {
    const e = Math.min(0.86, Math.max(0, body.eccentricity));
    const r = (a * (1 - e * e)) / Math.max(0.14, 1 + e * Math.cos(angle));
    const theta = angle + (body.perihelionYaw || 0);
    return [
      cx + Math.cos(theta) * r,
      cy + Math.sin(angle + inclPhase) * r * Math.sin(incl),
      cz + Math.sin(theta) * r,
    ];
  }

  return [
    cx + Math.cos(angle) * a,
    cy + Math.sin(angle + inclPhase) * a * Math.sin(incl),
    cz + Math.sin(angle) * a,
  ];
}

