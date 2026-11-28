import * as THREE from "three";

export type GlyphChar = "g" | "b" | "a" | "m" | "!";

export interface GlyphDefinition {
  char: GlyphChar;
  width: number;
  height: number;
  shapes: THREE.Shape[];
}

const GLYPH_HEIGHT = 1.44;

function makeG(): GlyphDefinition {
  const s = new THREE.Shape();
  s.absellipse(0.5, 0.7, 0.5, 0.36, 0, Math.PI * 2, false, 0);
  const bowl = new THREE.Path();
  bowl.absellipse(0.5, 0.7, 0.25, 0.17, 0, Math.PI * 2, true, 0);
  s.holes.push(bowl);
  const descender = new THREE.Shape();
  descender.moveTo(0.72, 0.52);
  descender.lineTo(0.96, 0.52);
  descender.lineTo(0.96, 0.14);
  descender.quadraticCurveTo(0.96, 0, 0.76, 0);
  descender.lineTo(0.4, 0);
  descender.lineTo(0.4, 0.2);
  descender.lineTo(0.7, 0.2);
  descender.quadraticCurveTo(0.72, 0.2, 0.72, 0.24);
  descender.closePath();
  return { char: "g", width: 1.04, height: GLYPH_HEIGHT, shapes: [s, descender] };
}

function makeB(): GlyphDefinition {
  const s = new THREE.Shape();
  s.moveTo(0.0, 0.0);
  s.lineTo(0.24, 0.0);
  s.lineTo(0.24, 0.43);
  s.quadraticCurveTo(0.4, 0.2, 0.66, 0.2);
  s.quadraticCurveTo(1.0, 0.2, 1.0, 0.65);
  s.quadraticCurveTo(1.0, 1.08, 0.66, 1.08);
  s.quadraticCurveTo(0.4, 1.08, 0.24, 0.86);
  s.lineTo(0.24, 1.44);
  s.lineTo(0.0, 1.44);
  s.closePath();
  const hole = new THREE.Path();
  hole.absellipse(0.61, 0.64, 0.17, 0.25, 0, Math.PI * 2, true, 0);
  s.holes.push(hole);
  return { char: "b", width: 1.0, height: GLYPH_HEIGHT, shapes: [s] };
}

function makeA(): GlyphDefinition {
  const s = new THREE.Shape();
  s.absellipse(0.49, 0.4, 0.49, 0.4, 0, Math.PI * 2, false, 0);
  const hole = new THREE.Path();
  hole.absellipse(0.49, 0.4, 0.23, 0.22, 0, Math.PI * 2, true, 0);
  s.holes.push(hole);
  const stem = new THREE.Shape();
  stem.moveTo(0.76, 0.35);
  stem.lineTo(1.0, 0.35);
  stem.lineTo(1.0, 1.02);
  stem.lineTo(0.76, 1.02);
  stem.closePath();
  return { char: "a", width: 1.08, height: GLYPH_HEIGHT, shapes: [s, stem] };
}

function makeM(): GlyphDefinition {
  const s = new THREE.Shape();
  s.moveTo(0.0, 0.0);
  s.lineTo(0.22, 0.0);
  s.lineTo(0.22, 0.78);
  s.quadraticCurveTo(0.22, 1.02, 0.43, 1.02);
  s.quadraticCurveTo(0.64, 1.02, 0.64, 0.78);
  s.lineTo(0.64, 0.0);
  s.lineTo(0.86, 0.0);
  s.lineTo(0.86, 0.78);
  s.quadraticCurveTo(0.86, 1.02, 1.07, 1.02);
  s.quadraticCurveTo(1.28, 1.02, 1.28, 0.78);
  s.lineTo(1.28, 0.0);
  s.lineTo(1.5, 0.0);
  s.lineTo(1.5, 0.78);
  s.quadraticCurveTo(1.5, 1.22, 1.08, 1.22);
  s.quadraticCurveTo(0.86, 1.22, 0.75, 1.08);
  s.quadraticCurveTo(0.64, 1.22, 0.42, 1.22);
  s.quadraticCurveTo(0.0, 1.22, 0.0, 0.78);
  s.lineTo(0.0, 0.0);
  return { char: "m", width: 1.5, height: GLYPH_HEIGHT, shapes: [s] };
}

function makeBang(): GlyphDefinition {
  const stem = new THREE.Shape();
  stem.moveTo(0.04, 0.34);
  stem.lineTo(0.26, 0.34);
  stem.lineTo(0.29, 1.44);
  stem.lineTo(0.01, 1.44);
  stem.lineTo(0.04, 0.34);

  const dot = new THREE.Shape();
  dot.absarc(0.15, 0.125, 0.125, 0, Math.PI * 2, false);

  return { char: "!", width: 0.3, height: GLYPH_HEIGHT, shapes: [stem, dot] };
}

export function getGlyphDefinition(char: GlyphChar): GlyphDefinition {
  switch (char) {
    case "g":
      return makeG();
    case "b":
      return makeB();
    case "a":
      return makeA();
    case "m":
      return makeM();
    case "!":
      return makeBang();
  }
}

export interface PlacedGlyph {
  char: GlyphChar;
  index: number;
  offsetX: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  geometry: THREE.ExtrudeGeometry;
}

export interface WordLayout {
  glyphs: PlacedGlyph[];
  totalWidth: number;
  height: number;
}

const KERNING_GAP: Record<GlyphChar, number> = {
  g: 0.035,
  b: 0.035,
  a: 0.035,
  m: 0.035,
  "!": 0.035,
};

export function createWordLayout(word: "gbam!", scale = 1): WordLayout {
  const chars = word.split("") as GlyphChar[];
  const defs = chars.map((c) => getGlyphDefinition(c));

  let cursor = 0;
  const xStarts: number[] = [];
  for (let i = 0; i < defs.length; i++) {
    xStarts.push(cursor);
    const gap = i < defs.length - 1 ? KERNING_GAP[defs[i].char] : 0;
    cursor += defs[i].width + gap;
  }

  const totalWidth = cursor * scale;
  const halfW = (cursor * scale) / 2;
  const halfH = (GLYPH_HEIGHT * scale) / 2;

  const extrudeSettings: THREE.ExtrudeGeometryOptions = {
    depth: 0.34 * scale,
    bevelEnabled: true,
    bevelThickness: 0.045 * scale,
    bevelSize: 0.032 * scale,
    bevelSegments: 4,
    curveSegments: 18,
  };

  const glyphs: PlacedGlyph[] = defs.map((def, index) => {
    const geom = new THREE.ExtrudeGeometry(def.shapes, extrudeSettings);
    geom.scale(scale, scale, 1);
    // Center geometry around its own local X/Y center and Z midpoint so rotation/scaling stays clean
    const centerX = (xStarts[index] + def.width * 0.5) * scale - halfW;
    const centerY = 0;
    geom.translate(
      -(def.width * 0.5) * scale,
      -halfH,
      -0.17 * scale,
    );
    geom.computeVertexNormals();
    geom.computeBoundingBox();

    return {
      char: def.char,
      index,
      offsetX: xStarts[index] * scale - halfW,
      width: def.width * scale,
      height: GLYPH_HEIGHT * scale,
      centerX,
      centerY,
      geometry: geom,
    };
  });

  return { glyphs, totalWidth, height: GLYPH_HEIGHT * scale };
}

function pointInPolygon(x: number, y: number, pts: THREE.Vector2[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInShape(x: number, y: number, shape: THREE.Shape): boolean {
  const outer = shape.getPoints(20);
  if (!pointInPolygon(x, y, outer)) return false;
  for (const hole of shape.holes) {
    if (pointInPolygon(x, y, hole.getPoints(16))) return false;
  }
  return true;
}

// Deterministic pseudo-random generator so coin formations match cleanly across SSR/mounts
function mulberry32(seed: number) {
  let t = seed >>> 0;
  return function () {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export interface CoinWordTarget {
  x: number;
  y: number;
  z: number;
  glyphIndex: number;
}

export function sampleWordCoinTargets(
  word: "gbam!",
  count: number,
  scale = 1,
  seed = 1337,
): CoinWordTarget[] {
  const chars = word.split("") as GlyphChar[];
  const defs = chars.map((c) => getGlyphDefinition(c));
  const rng = mulberry32(seed);

  let cursor = 0;
  const xStarts: number[] = [];
  for (let i = 0; i < defs.length; i++) {
    xStarts.push(cursor);
    const gap = i < defs.length - 1 ? KERNING_GAP[defs[i].char] : 0;
    cursor += defs[i].width + gap;
  }
  const halfW = (cursor * scale) / 2;
  const halfH = (GLYPH_HEIGHT * scale) / 2;

  // Weight point allocation proportionally to approximate visual mass of each glyph
  const weights = defs.map((d) => (d.char === "!" ? 0.55 : d.width * 1.15));
  const weightSum = weights.reduce((a, b) => a + b, 0);

  const allocations = weights.map((w) => Math.max(4, Math.round((w / weightSum) * count)));
  let diff = allocations.reduce((a, b) => a + b, 0) - count;
  let guard = 0;
  while (diff !== 0 && guard < 200) {
    const idx = guard % allocations.length;
    if (diff > 0 && allocations[idx] > 4) {
      allocations[idx]--;
      diff--;
    } else if (diff < 0) {
      allocations[idx]++;
      diff++;
    }
    guard++;
  }

  const targets: CoinWordTarget[] = [];

  for (let gi = 0; gi < defs.length; gi++) {
    const def = defs[gi];
    const targetCount = allocations[gi];
    const placedForGlyph: CoinWordTarget[] = [];
    let attempts = 0;

    while (placedForGlyph.length < targetCount && attempts < targetCount * 40) {
      attempts++;
      const lx = rng() * def.width;
      const ly = rng() * def.height;
      const inside = def.shapes.some((sh) => pointInShape(lx, ly, sh));
      if (!inside) continue;

      const wx = (xStarts[gi] + lx) * scale - halfW;
      const wy = ly * scale - halfH;
      const wz = (rng() - 0.5) * 0.22 * scale;
      placedForGlyph.push({ x: wx, y: wy, z: wz, glyphIndex: gi });
    }

    // Safety fallback if any sample fell short
    while (placedForGlyph.length < targetCount) {
      const wx = (xStarts[gi] + def.width * 0.5) * scale - halfW;
      const wy = (rng() - 0.5) * 0.6 * scale;
      placedForGlyph.push({ x: wx, y: wy, z: 0, glyphIndex: gi });
    }

    targets.push(...placedForGlyph);
  }

  return targets;
}
