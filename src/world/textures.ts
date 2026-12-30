import * as THREE from 'three';
import type { ZoneGantrySpec } from '../zones/types';
import { createRng } from '../utils/prng';

export interface RoadTextureBundle {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  kerbMap: THREE.CanvasTexture;
  shoulderMap: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  groundMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonRoughness: THREE.CanvasTexture;
  wetPatchMap: THREE.CanvasTexture;
  checkeredMap: THREE.CanvasTexture;
  buildingFacadeMap: THREE.CanvasTexture;
}

function makeCanvas(
  width: number,
  height: number,
  willReadFrequently = false
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', willReadFrequently ? { willReadFrequently: true } : undefined);
  if (!ctx) {
    throw new Error('Failed to create 2D canvas context for procedural texture.');
  }
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

function buildNormalFromHeight(heightField: Float32Array, sizeX: number, sizeY: number, strength: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(sizeX, sizeY);
  const img = ctx.createImageData(sizeX, sizeY);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % sizeX) + sizeX) % sizeX;
    const wy = ((y % sizeY) + sizeY) % sizeY;
    return heightField[wy * sizeX + wx];
  };

  for (let y = 0; y < sizeY; y++) {
    for (let x = 0; x < sizeX; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * sizeX + x) * 4;
      data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function createRoadTextureBundle(anisotropy: number): RoadTextureBundle {
  const rng = createRng(1987);

  // Asphalt 4-lane Indian expressway texture (u = across deck 0..1, v = along road)
  const w = 512;
  const h = 512;
  const [albedoCanvas, aCtx] = makeCanvas(w, h);
  const [roughCanvas, rCtx] = makeCanvas(w, h);
  const heightField = new Float32Array(w * h);

  // High-detail asphalt with matte dry lanes, smoother tire-wear polish, micro-cracks & faded IRC:35 markings
  aCtx.fillStyle = '#292d34';
  aCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#dfdfdf';
  rCtx.fillRect(0, 0, w, h);

  // Subtle macro patch tonal breakup so road never reads like a uniform synthetic ribbon
  for (let i = 0; i < 18; i++) {
    const px0 = rng.range(0, w);
    const py0 = rng.range(0, h);
    const pw = rng.range(36, 110);
    const ph = rng.range(90, 220);
    const tone = rng.next() > 0.5 ? 20 : 52;
    aCtx.fillStyle = `rgba(${tone}, ${tone + 2}, ${tone + 5}, 0.08)`;
    aCtx.fillRect(px0, py0, pw, ph);
    const rTone = rng.int(175, 232);
    rCtx.fillStyle = `rgba(${rTone}, ${rTone}, ${rTone}, 0.22)`;
    rCtx.fillRect(px0, py0, pw, ph);
  }

  // Subtle tire wear polish tracks across 4 lanes (darker + smoother roughness for realistic grazing sheen)
  const laneCenters = [0.125, 0.375, 0.625, 0.875];
  for (const center of laneCenters) {
    const cx = center * w;
    for (const offset of [-22, 22]) {
      const grad = aCtx.createLinearGradient(cx + offset - 15, 0, cx + offset + 15, 0);
      grad.addColorStop(0, 'rgba(14, 16, 20, 0)');
      grad.addColorStop(0.5, 'rgba(12, 14, 18, 0.42)');
      grad.addColorStop(1, 'rgba(14, 16, 20, 0)');
      aCtx.fillStyle = grad;
      aCtx.fillRect(cx + offset - 15, 0, 30, h);

      const rGrad = rCtx.createLinearGradient(cx + offset - 15, 0, cx + offset + 15, 0);
      rGrad.addColorStop(0, 'rgba(110, 110, 110, 0)');
      rGrad.addColorStop(0.5, 'rgba(84, 84, 84, 0.58)');
      rGrad.addColorStop(1, 'rgba(110, 110, 110, 0)');
      rCtx.fillStyle = rGrad;
      rCtx.fillRect(cx + offset - 15, 0, 30, h);
    }
  }

  // Edge gutter crevice AO darkened along both asphalt borders
  for (const gx of [0, w - 28]) {
    const edgeGrad = aCtx.createLinearGradient(gx, 0, gx + 28, 0);
    edgeGrad.addColorStop(0, gx === 0 ? 'rgba(6, 7, 10, 0.42)' : 'rgba(6, 7, 10, 0)');
    edgeGrad.addColorStop(1, gx === 0 ? 'rgba(6, 7, 10, 0)' : 'rgba(6, 7, 10, 0.42)');
    aCtx.fillStyle = edgeGrad;
    aCtx.fillRect(gx, 0, 28, h);
  }

  // High-frequency fine asphalt aggregate (smooth highway tarmac, not coarse pebbles)
  const imgData = aCtx.getImageData(0, 0, w, h);
  const px = imgData.data;
  const rawHeight = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const grain = (rng.next() - 0.5) * 11;
    const micro = (rng.next() - 0.5) * 6;
    const idx = i * 4;
    px[idx] = Math.max(0, Math.min(255, px[idx] + grain + micro));
    px[idx + 1] = Math.max(0, Math.min(255, px[idx + 1] + grain + micro));
    px[idx + 2] = Math.max(0, Math.min(255, px[idx + 2] + grain + micro));
    rawHeight[i] = 0.5 + grain / 160;
  }
  aCtx.putImageData(imgData, 0, 0);

  // Smooth 3x3 blur pass eliminates pebble sparkle under grazing sunset light
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const wy = (y + ky + h) % h;
        for (let kx = -1; kx <= 1; kx++) {
          const wx = (x + kx + w) % w;
          sum += rawHeight[wy * w + wx];
        }
      }
      heightField[y * w + x] = sum / 9;
    }
  }

  // Slightly weathered IRC:35 highway markings (faded edges + speckle wear, never neon sticker-white)
  aCtx.fillStyle = 'rgba(222, 226, 232, 0.86)';
  aCtx.fillRect(10, 0, 8, h);
  aCtx.fillRect(w - 18, 0, 8, h);

  // Outer lane dashed dividers
  aCtx.fillStyle = 'rgba(218, 224, 230, 0.84)';
  for (let y = 0; y < h; y += 128) {
    aCtx.fillRect(w * 0.25 - 3, y + 18, 6, 74);
    aCtx.fillRect(w * 0.75 - 3, y + 18, 6, 74);
  }

  // Center double yellow weathered expressway markings
  aCtx.fillStyle = 'rgba(224, 174, 52, 0.88)';
  for (let y = 0; y < h; y += 128) {
    aCtx.fillRect(w * 0.5 - 6, y + 10, 4, 88);
    aCtx.fillRect(w * 0.5 + 2, y + 10, 4, 88);
  }

  // Fine scuff flecks over painted lines for realistic traffic wear
  for (let i = 0; i < 420; i++) {
    const laneX = rng.pick([12, w - 16, w * 0.25, w * 0.75, w * 0.5 - 4, w * 0.5 + 4]);
    aCtx.fillStyle = 'rgba(40, 44, 52, 0.35)';
    aCtx.fillRect(laneX + rng.range(-4, 4), rng.range(0, h), rng.range(1, 3), rng.range(2, 5));
  }

  // Paint slightly smoother than dry matte asphalt aggregate
  rCtx.fillStyle = '#929292';
  rCtx.fillRect(10, 0, 8, h);
  rCtx.fillRect(w - 18, 0, 8, h);

  const normalCanvas = buildNormalFromHeight(heightField, w, h, 0.72);

  // Weathered yellow-black Indian kerb texture with bottom crevice grime
  const [kerbCanvas, kCtx] = makeCanvas(256, 64);
  kCtx.fillStyle = '#1b1d22';
  kCtx.fillRect(0, 0, 256, 64);
  kCtx.fillStyle = '#d9a426';
  kCtx.fillRect(0, 0, 128, 64);
  for (let i = 0; i < 650; i++) {
    kCtx.fillStyle = rng.next() > 0.5 ? 'rgba(20,22,26,0.22)' : 'rgba(90,74,44,0.12)';
    kCtx.fillRect(rng.range(0, 256), rng.range(0, 64), rng.range(2, 5), rng.range(1, 3));
  }
  const kBaseAo = kCtx.createLinearGradient(0, 42, 0, 64);
  kBaseAo.addColorStop(0, 'rgba(0,0,0,0)');
  kBaseAo.addColorStop(1, 'rgba(0,0,0,0.48)');
  kCtx.fillStyle = kBaseAo;
  kCtx.fillRect(0, 42, 256, 22);

  // Sandy/gravel shoulder texture
  const [shCanvas, sCtx] = makeCanvas(256, 256);
  sCtx.fillStyle = '#6c5848';
  sCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const shade = rng.int(72, 132);
    sCtx.fillStyle = `rgb(${shade + 12}, ${shade - 4}, ${shade - 20})`;
    sCtx.fillRect(rng.range(0, 256), rng.range(0, 256), rng.range(1, 3), rng.range(1, 3));
  }

  // Weathered concrete parapet with vertical rain streaks, panel joints & darkened base crevice AO
  const [concCanvas, cCtx] = makeCanvas(256, 128);
  cCtx.fillStyle = '#848890';
  cCtx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 1600; i++) {
    const v = rng.int(98, 158);
    cCtx.fillStyle = `rgba(${v}, ${v - 1}, ${v + 1}, 0.28)`;
    cCtx.fillRect(rng.range(0, 256), rng.range(0, 128), rng.range(2, 4), rng.range(1, 3));
  }
  for (let x = 8; x < 256; x += 22) {
    cCtx.fillStyle = `rgba(38, 42, 48, ${rng.range(0.08, 0.2).toFixed(2)})`;
    cCtx.fillRect(x, 0, rng.range(2, 6), rng.range(38, 108));
  }
  cCtx.fillStyle = 'rgba(28, 32, 38, 0.44)';
  cCtx.fillRect(126, 0, 3, 128);
  cCtx.fillRect(0, 0, 256, 5);
  const cAo = cCtx.createLinearGradient(0, 86, 0, 128);
  cAo.addColorStop(0, 'rgba(18, 20, 24, 0)');
  cAo.addColorStop(1, 'rgba(14, 16, 20, 0.56)');
  cCtx.fillStyle = cAo;
  cCtx.fillRect(0, 86, 256, 42);

  // Neutral high-detail earth/scrub luminance map tinted cleanly by per-zone vertex colors
  const [gCanvas, gCtx] = makeCanvas(256, 256);
  gCtx.fillStyle = '#c8c8c8';
  gCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const v = rng.int(162, 224);
    gCtx.fillStyle = `rgb(${v}, ${v}, ${v})`;
    gCtx.fillRect(rng.range(0, 256), rng.range(0, 256), rng.range(2, 7), rng.range(2, 7));
  }

  // Carbon fiber 2x2 diagonal twill weave
  const [cfCanvas, cfCtx] = makeCanvas(128, 128);
  const [cfrCanvas, cfrCtx] = makeCanvas(128, 128);
  cfCtx.fillStyle = '#181b20';
  cfCtx.fillRect(0, 0, 128, 128);
  cfrCtx.fillStyle = '#606060';
  cfrCtx.fillRect(0, 0, 128, 128);
  const cell = 8;
  for (let y = 0; y < 128; y += cell) {
    for (let x = 0; x < 128; x += cell) {
      const diag = ((x / cell) + (y / cell)) % 2 === 0;
      cfCtx.fillStyle = diag ? '#2b3038' : '#14171c';
      cfCtx.fillRect(x, y, cell, cell);
      cfCtx.fillStyle = diag ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.22)';
      cfCtx.fillRect(x + 1, y + 1, cell - 2, cell / 2 - 1);
      cfrCtx.fillStyle = diag ? '#444444' : '#787878';
      cfrCtx.fillRect(x, y, cell, cell);
    }
  }

  // Elongated organic damp road sheen streaks (no harsh radial circle halo)
  const [wetCanvas, wetCtx] = makeCanvas(256, 256);
  wetCtx.clearRect(0, 0, 256, 256);
  for (const streak of [
    { x: 96, y: 128, rx: 46, ry: 112, a: 0.22 },
    { x: 156, y: 132, rx: 40, ry: 96, a: 0.16 },
  ]) {
    wetCtx.save();
    wetCtx.translate(streak.x, streak.y);
    wetCtx.scale(1, streak.ry / streak.rx);
    const wGrad = wetCtx.createRadialGradient(0, 0, 4, 0, 0, streak.rx);
    wGrad.addColorStop(0, `rgba(92, 118, 152, ${streak.a})`);
    wGrad.addColorStop(0.55, `rgba(62, 82, 112, ${streak.a * 0.45})`);
    wGrad.addColorStop(1, 'rgba(30, 42, 58, 0)');
    wetCtx.fillStyle = wGrad;
    wetCtx.beginPath();
    wetCtx.arc(0, 0, streak.rx, 0, Math.PI * 2);
    wetCtx.fill();
    wetCtx.restore();
  }

  // Start / finish checkered strip
  const [chkCanvas, chkCtx] = makeCanvas(256, 64);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 16; c++) {
      chkCtx.fillStyle = (r + c) % 2 === 0 ? '#f4f6fa' : '#181c22';
      chkCtx.fillRect(c * 16, r * 32, 16, 32);
    }
  }

  // Layered modern architectural glass-and-mullion facade with lit offices & balcony bands
  const [bCanvas, bCtx] = makeCanvas(256, 256);
  bCtx.fillStyle = '#1f2533';
  bCtx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#141924';
  bCtx.fillRect(0, 0, 256, 16);
  for (let y = 20; y < 248; y += 22) {
    const floorLitBias = rng.next() > 0.3 ? 0.44 : 0.72;
    bCtx.fillStyle = 'rgba(10,14,22,0.52)';
    bCtx.fillRect(0, y + 14, 256, 5);
    bCtx.fillStyle = 'rgba(200,220,255,0.06)';
    bCtx.fillRect(0, y, 256, 2);
    for (let x = 8; x < 248; x += 24) {
      const roll = rng.next();
      if (roll > floorLitBias) {
        bCtx.fillStyle =
          roll > 0.89 ? '#a6e5ff' : roll > 0.72 ? '#ffe0a8' : roll > 0.56 ? '#f0b868' : '#7ea8cc';
        bCtx.fillRect(x, y + 2, 16, 10);
      } else {
        bCtx.fillStyle = '#141a28';
        bCtx.fillRect(x, y + 2, 16, 10);
      }
      bCtx.fillStyle = 'rgba(0,0,0,0.35)';
      bCtx.fillRect(x + 8, y + 2, 1.5, 10);
    }
  }

  return {
    asphaltMap: configureTexture(albedoCanvas, true, anisotropy),
    asphaltRoughness: configureTexture(roughCanvas, false, anisotropy),
    asphaltNormal: configureTexture(normalCanvas, false, anisotropy),
    kerbMap: configureTexture(kerbCanvas, true, anisotropy),
    shoulderMap: configureTexture(shCanvas, true, anisotropy),
    concreteMap: configureTexture(concCanvas, true, anisotropy),
    groundMap: configureTexture(gCanvas, true, anisotropy, 12, 80),
    carbonMap: configureTexture(cfCanvas, true, anisotropy, 4, 4),
    carbonRoughness: configureTexture(cfrCanvas, false, anisotropy, 4, 4),
    wetPatchMap: configureTexture(wetCanvas, true, anisotropy),
    checkeredMap: configureTexture(chkCanvas, true, anisotropy),
    buildingFacadeMap: configureTexture(bCanvas, true, anisotropy),
  };
}

export type RoadMarkingStyle = 'urban' | 'coastal' | 'dam';

/**
 * Zone-specific weathered asphalt markings (u = across deck 0..1, v = along road).
 * Keeps one compact 512px tile per road character while breaking the uniform expressway look.
 */
export function createRoadVariantTexture(
  style: RoadMarkingStyle,
  anisotropy: number
): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const rng = createRng(style === 'urban' ? 4101 : style === 'coastal' ? 4202 : 4303);
  const [canvas, ctx] = makeCanvas(w, h);

  const base = style === 'urban' ? '#2c3036' : style === 'coastal' ? '#3a3e43' : '#363b40';
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Faded patch repairs / resurfacing seams (typical Indian highway maintenance)
  for (let i = 0; i < 22; i++) {
    const tone = rng.int(32, 76);
    ctx.fillStyle = `rgba(${tone}, ${tone + 2}, ${tone + 5}, ${rng.range(0.12, 0.3).toFixed(2)})`;
    ctx.fillRect(rng.range(-40, w), rng.range(0, h), rng.range(28, 110), rng.range(18, 90));
  }

  // Longitudinal tire wear bands (two per lane)
  const laneCenters = [0.125, 0.375, 0.625, 0.875];
  for (const c of laneCenters) {
    for (const off of [-0.04, 0.04]) {
      const x = (c + off) * w;
      const g = ctx.createLinearGradient(x - 18, 0, x + 18, 0);
      g.addColorStop(0, 'rgba(10,12,16,0)');
      g.addColorStop(0.5, style === 'coastal' ? 'rgba(26,28,32,0.34)' : 'rgba(10,12,16,0.44)');
      g.addColorStop(1, 'rgba(10,12,16,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 18, 0, 36, h);
    }
  }

  // Hairline cracks and tar snake seams
  ctx.strokeStyle = 'rgba(12, 14, 18, 0.42)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 14; i++) {
    let cx = rng.range(0, w);
    let cy = rng.range(0, h);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let k = 0; k < 6; k++) {
      cx += rng.range(-18, 18);
      cy += rng.range(8, 28);
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Aggregate micro speckle
  const img = ctx.getImageData(0, 0, w, h);
  const px = img.data;
  for (let i = 0; i < w * h; i++) {
    const g = (rng.next() - 0.5) * 18;
    const idx = i * 4;
    px[idx] = Math.max(0, Math.min(255, px[idx] + g));
    px[idx + 1] = Math.max(0, Math.min(255, px[idx + 1] + g));
    px[idx + 2] = Math.max(0, Math.min(255, px[idx + 2] + g));
  }
  ctx.putImageData(img, 0, 0);

  // Edge lines with wear gaps
  const edgeAlpha = style === 'urban' ? 0.78 : 0.68;
  ctx.fillStyle = `rgba(226, 229, 232, ${edgeAlpha})`;
  for (let y = 0; y < h; y += 64) {
    const gap = rng.next() > 0.86 ? 18 : 0;
    ctx.fillRect(12, y + gap, 7, 64 - gap);
    ctx.fillRect(w - 19, y + gap, 7, 64 - gap);
  }

  // Center double yellow line (worn paint)
  ctx.fillStyle = style === 'urban' ? 'rgba(226, 178, 52, 0.86)' : 'rgba(224, 186, 76, 0.74)';
  if (style === 'urban') {
    ctx.fillRect(w * 0.5 - 8, 0, 5, h);
    ctx.fillRect(w * 0.5 + 3, 0, 5, h);
  } else {
    for (let y = 0; y < h; y += 128) {
      ctx.fillRect(w * 0.5 - 7, y + 8, 5, 96);
      ctx.fillRect(w * 0.5 + 2, y + 8, 5, 96);
    }
  }

  // Lane dividers: dashed white on urban/coastal, sparse on dam crest
  ctx.fillStyle = 'rgba(220, 225, 230, 0.74)';
  const dashLen = style === 'dam' ? 42 : 78;
  const dashGap = style === 'dam' ? 110 : 62;
  for (let y = 0; y < h; y += dashLen + dashGap) {
    ctx.fillRect(w * 0.25 - 3, y + 12, 6, dashLen);
    ctx.fillRect(w * 0.75 - 3, y + 12, 6, dashLen);
  }

  // Scuff loss over markings so they read like real worn paint, not stickers
  for (let i = 0; i < 520; i++) {
    const laneX = rng.pick([15, w - 16, w * 0.25, w * 0.75, w * 0.5 - 6, w * 0.5 + 6]);
    ctx.fillStyle = `rgba(46, 50, 55, ${rng.range(0.18, 0.42).toFixed(2)})`;
    ctx.fillRect(laneX + rng.range(-5, 5), rng.range(0, h), rng.range(1, 4), rng.range(2, 6));
  }

  return configureTexture(canvas, true, anisotropy);
}

export function createHeadlightPoolTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);
  ctx.clearRect(0, 0, 128, 256);
  const grad = ctx.createLinearGradient(0, 256, 0, 0);
  grad.addColorStop(0.0, 'rgba(255, 240, 205, 0.32)');
  grad.addColorStop(0.35, 'rgba(255, 232, 185, 0.14)');
  grad.addColorStop(1.0, 'rgba(255, 224, 170, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(50, 256);
  ctx.lineTo(78, 256);
  ctx.lineTo(124, 12);
  ctx.lineTo(4, 12);
  ctx.closePath();
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createLighthouseStripeTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);
  const bands = 6;
  const bh = 256 / bands;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#d93228' : '#f4f2ee';
    ctx.fillRect(0, i * bh, 128, bh + 1);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 0; y < 256; y += 8) {
    ctx.fillRect(0, y, 128, 1);
  }
  return configureTexture(canvas, true, anisotropy);
}

export function createWaterWaveTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const rng = createRng(7711);
  ctx.fillStyle = '#1f5a85';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 480; i++) {
    const x = rng.range(0, 256);
    const y = rng.range(0, 256);
    const rw = rng.range(14, 52);
    const rh = rng.range(2, 6);
    const bright = rng.next() > 0.45;
    ctx.fillStyle = bright
      ? `rgba(176, 224, 255, ${rng.range(0.05, 0.16).toFixed(3)})`
      : `rgba(8, 28, 48, ${rng.range(0.06, 0.18).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rw, rh, rng.range(-0.18, 0.18), 0, Math.PI * 2);
    ctx.fill();
  }
  return configureTexture(canvas, true, anisotropy, 8, 36);
}

export function createWaterNormalTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      field[y * size + x] =
        0.5 +
        Math.sin(u * 3 + v * 2) * 0.16 +
        Math.sin(u * 5 - v * 4) * 0.11 +
        Math.cos(u * 9 + v * 7) * 0.06 +
        Math.sin(u * 13 - v * 11) * 0.04;
    }
  }
  const nCanvas = buildNormalFromHeight(field, size, size, 2.2);
  return configureTexture(nCanvas, false, anisotropy, 8, 38);
}

export function createSoftPuffTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  const lobes = [
    { x: 64, y: 64, r: 52, a: 0.56 },
    { x: 46, y: 58, r: 34, a: 0.34 },
    { x: 80, y: 60, r: 32, a: 0.32 },
    { x: 62, y: 48, r: 30, a: 0.28 },
  ];
  for (const l of lobes) {
    const g = ctx.createRadialGradient(l.x, l.y, 2, l.x, l.y, l.r);
    g.addColorStop(0.0, `rgba(255, 255, 255, ${l.a})`);
    g.addColorStop(0.55, `rgba(240, 246, 255, ${l.a * 0.42})`);
    g.addColorStop(1.0, 'rgba(220, 235, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createCoastalFoamTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);
  const rng = createRng(3312);
  ctx.clearRect(0, 0, 128, 256);
  const grad = ctx.createLinearGradient(0, 0, 128, 0);
  grad.addColorStop(0.0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.28, 'rgba(245,250,255,0.75)');
  grad.addColorStop(0.55, 'rgba(235,246,255,0.38)');
  grad.addColorStop(1.0, 'rgba(220,240,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = `rgba(255,255,255,${rng.range(0.18, 0.48).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(rng.range(18, 72), rng.range(0, 256), rng.range(6, 18), rng.range(4, 14), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return configureTexture(canvas, true, anisotropy, 1, 22);
}

export function createRadialGlowTexture(innerHex: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0.0, innerHex);
  g.addColorStop(0.32, 'rgba(255, 240, 200, 0.42)');
  g.addColorStop(0.7, 'rgba(255, 220, 160, 0.08)');
  g.addColorStop(1.0, 'rgba(255, 200, 140, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSpillwayFoamTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0.0, 'rgba(230,248,255,0.92)');
  grad.addColorStop(0.45, 'rgba(165,222,250,0.72)');
  grad.addColorStop(1.0, 'rgba(80,152,204,0.18)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  for (let y = 0; y < 256; y += 22) {
    ctx.fillRect(8, y, 160 + (y % 44), 6);
  }
  return configureTexture(canvas, true, anisotropy, 1, 18);
}

export function createKonarkStoneTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const rng = createRng(1250);
  ctx.fillStyle = '#9a6842';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2200; i++) {
    const shade = rng.int(110, 178);
    ctx.fillStyle = `rgb(${shade}, ${Math.round(shade * 0.68)}, ${Math.round(shade * 0.44)})`;
    ctx.fillRect(rng.range(0, 256), rng.range(0, 256), rng.range(2, 4), rng.range(2, 4));
  }
  ctx.strokeStyle = 'rgba(58, 32, 16, 0.35)';
  ctx.lineWidth = 3;
  for (let y = 0; y < 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  return configureTexture(canvas, true, anisotropy, 2, 2);
}

let odiaSupportCache: boolean | null = null;

function supportsOdiaGlyphs(): boolean {
  if (odiaSupportCache !== null) return odiaSupportCache;
  const [, ctx] = makeCanvas(64, 32, true);
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fff';
  ctx.clearRect(0, 0, 64, 32);
  ctx.fillText('\uFFFF', 4, 4);
  const tofuWidth = ctx.measureText('\uFFFF').width;
  const tofuPixels = ctx.getImageData(0, 0, 64, 32).data;

  ctx.clearRect(0, 0, 64, 32);
  ctx.fillText('ବ୍ର', 4, 4);
  const odiaWidth = ctx.measureText('ବ୍ର').width;
  const odiaPixels = ctx.getImageData(0, 0, 64, 32).data;

  let diff = 0;
  for (let i = 3; i < odiaPixels.length; i += 4) {
    if (Math.abs(odiaPixels[i] - tofuPixels[i]) > 32) diff += 1;
  }
  odiaSupportCache = odiaWidth > 2 && (Math.abs(odiaWidth - tofuWidth) > 1.5 || diff > 18);
  return odiaSupportCache;
}

export function createGantryTexture(spec: ZoneGantrySpec, anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 256);
  const bg = spec.boardColor === 'green' ? '#0b663f' : '#0b4b9c';
  const accent = spec.isFinish ? '#ff9c2a' : '#f4f7fb';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 256);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 996, 228);

  if (spec.isFinish) {
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#111419';
      ctx.fillRect(28 + i * 60.5, 28, 60.5, 26);
    }
  }

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const hasOdia = Boolean(spec.odiaText && supportsOdiaGlyphs());
  if (hasOdia && spec.odiaText) {
    ctx.font = 'bold 42px system-ui, sans-serif';
    ctx.fillStyle = '#ffe29c';
    ctx.fillText(spec.odiaText, 512, 74);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 58px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(spec.title, 512, 138);
    ctx.font = '700 32px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#d7e9ff';
    ctx.fillText(spec.subtitle, 512, 198);
  } else {
    ctx.font = '900 66px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(spec.title, 512, spec.isFinish ? 114 : 102);
    ctx.font = '700 34px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#d9edff';
    ctx.fillText(spec.subtitle, 512, 168);
  }

  // Subtle IRC:67 downward highway lane arrows
  if (!spec.isFinish) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    for (const ax of [160, 864]) {
      ctx.beginPath();
      ctx.moveTo(ax, 232);
      ctx.lineTo(ax - 18, 206);
      ctx.lineTo(ax - 6, 206);
      ctx.lineTo(ax - 6, 184);
      ctx.lineTo(ax + 6, 184);
      ctx.lineTo(ax + 6, 206);
      ctx.lineTo(ax + 18, 206);
      ctx.closePath();
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

export function createHiFiGlassFacadeTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const rng = createRng(9201);

  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#0d1b36');
  bg.addColorStop(0.5, '#13284f');
  bg.addColorStop(1, '#091224');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle vertical curtain-wall specular streak reflecting warm dusk sky / interior lights
  const sheen = ctx.createLinearGradient(0, 0, 256, 0);
  sheen.addColorStop(0, 'rgba(45,226,255,0.03)');
  sheen.addColorStop(0.32, 'rgba(45,226,255,0.18)');
  sheen.addColorStop(0.55, 'rgba(255,61,200,0.08)');
  sheen.addColorStop(1, 'rgba(45,226,255,0.04)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 256, 256);

  const rows = 16;
  const cols = 12;
  const cellW = 256 / cols;
  const cellH = 256 / rows;

  for (let r = 0; r < rows; r++) {
    const floorLit = rng.next() > 0.35;
    for (let c = 0; c < cols; c++) {
      const x = c * cellW + 2;
      const y = r * cellH + 3;
      const litRoll = rng.next();
      if (floorLit && litRoll > 0.42) {
        ctx.fillStyle =
          litRoll > 0.84
            ? 'rgba(255, 214, 150, 0.8)'
            : litRoll > 0.62
              ? 'rgba(255, 232, 196, 0.72)'
              : 'rgba(190, 212, 236, 0.46)';
      } else {
        ctx.fillStyle = 'rgba(18, 34, 62, 0.86)';
      }
      ctx.fillRect(x, y, cellW - 4, cellH - 6);
    }
    // Crisp dark horizontal aluminum spandrel band
    ctx.fillStyle = '#060c18';
    ctx.fillRect(0, r * cellH, 256, 2.5);
  }

  // Fine vertical curtain-wall mullions
  ctx.fillStyle = 'rgba(5, 10, 20, 0.72)';
  for (let c = 0; c <= cols; c++) {
    ctx.fillRect(c * cellW - 0.75, 0, 1.5, 256);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

export interface SignboardAtlasSpec {
  label: string;
  subLabel: string;
  bg: string;
  fg: string;
  accent: string;
}

/** 16 roadside shop signboards (4x4 grid, English + Odia where helpful). */
export const SIGNBOARD_TILES: readonly SignboardAtlasSpec[] = [
  { label: 'MAA TARA HOTEL', subLabel: 'ଭାରତୀୟ ଖାଦ୍ୟ • VEG & NON-VEG', bg: '#c9251d', fg: '#fff4dc', accent: '#f4c542' },
  { label: 'SILK CITY SAREES', subLabel: 'ସିଲ୍କ ସାରୀ • HANDLOOM', bg: '#1c4f8a', fg: '#fdf6e3', accent: '#e8b93a' },
  { label: 'BALAJI MEDICAL', subLabel: 'ଔଷଧ ଭଣ୍ଡାର • 24 HRS', bg: '#f4f4f0', fg: '#1f7a3e', accent: '#1f7a3e' },
  { label: 'GOPALPUR TEA STALL', subLabel: 'ଚା ଓ ଜଳଖିଆ', bg: '#e8b422', fg: '#2a1a0c', accent: '#8a2f1d' },
  { label: 'SHREE GANESH STORES', subLabel: 'କିରାଣା ଦୋକାନ • GROCERY', bg: '#1f7a4c', fg: '#fff8dc', accent: '#f2c94c' },
  { label: 'SRI KRISHNA SWEETS', subLabel: 'ମିଠା ଘର • CHHENA PODA', bg: '#f6e7c8', fg: '#8a2f1d', accent: '#c9251d' },
  { label: 'ODIA DHABA', subLabel: 'ଘରୋଇ ଖାଦ୍ୟ • FRESH FISH THALI', bg: '#7a2f1d', fg: '#ffe9b8', accent: '#e2ac1f' },
  { label: 'GANJAM GRAMYA BANK', subLabel: 'ଗଞ୍ଜାମ ଗ୍ରାମ୍ୟ ବ୍ୟାଙ୍କ', bg: '#1a4e8f', fg: '#ffffff', accent: '#f2c94c' },
  { label: 'MOBILE RECHARGE', subLabel: 'ରିଚାର୍ଜ • ACCESSORIES', bg: '#2b6fd6', fg: '#ffffff', accent: '#ffd23f' },
  { label: 'FRESH FISH MARKET', subLabel: 'ସଜା ମାଛ ଘର', bg: '#1c7f9c', fg: '#faffff', accent: '#c9251d' },
  { label: 'COCONUT WATER', subLabel: 'ଡାବ ପଣସ • TENDER COCONUT', bg: '#2f8b45', fg: '#fffde8', accent: '#e8b422' },
  { label: 'AUTO STAND', subLabel: 'ଅଟୋ ଷ୍ଟାଣ୍ଡ • 24 HRS', bg: '#f0b924', fg: '#1a1a1a', accent: '#1a1a1a' },
  { label: 'ROYAL TAILORS', subLabel: 'ସିଲାଇ ଘର • FABRICS', bg: '#4a2d6b', fg: '#fff3d6', accent: '#f4c542' },
  { label: 'TATA MOTORS SERVICE', subLabel: 'ଗାଡ଼ି ମରାମତି • SPARES', bg: '#1e3d6b', fg: '#ffffff', accent: '#d93b2b' },
  { label: 'FISHING NET SUPPLY', subLabel: 'ଜାଲ ଓ ଦଉଡ଼ି', bg: '#2d5f66', fg: '#f4f1e4', accent: '#e0a526' },
  { label: 'HOTEL SAGAR', subLabel: 'ଲଜ • AC ROOMS', bg: '#8a1f2f', fg: '#ffe9c9', accent: '#e8b93a' },
];

export function createSignboardAtlasTexture(anisotropy: number): THREE.CanvasTexture {
  const cols = 4;
  const rows = 4;
  const tileW = 256;
  const tileH = 128;
  const [canvas, ctx] = makeCanvas(cols * tileW, rows * tileH);
  ctx.fillStyle = '#1b1d20';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < SIGNBOARD_TILES.length; i++) {
    const spec = SIGNBOARD_TILES[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = col * tileW;
    const y = row * tileH;

    ctx.fillStyle = spec.bg;
    ctx.fillRect(x, y, tileW, tileH);
    // Frame + accent band
    ctx.fillStyle = spec.accent;
    ctx.fillRect(x + 4, y + 4, tileW - 8, 7);
    ctx.fillRect(x + 4, y + tileH - 13, tileW - 8, 9);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, y, 4, tileH);
    ctx.fillRect(x + tileW - 4, y, 4, tileH);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = spec.fg;
    const labelSize = spec.label.length > 18 ? 25 : 30;
    ctx.font = `800 ${labelSize}px "Segoe UI", "Arial Black", Arial, sans-serif`;
    // Shrink width to fit tile
    const maxW = tileW - 26;
    let fontSize = labelSize;
    while (ctx.measureText(spec.label).width > maxW && fontSize > 15) {
      fontSize -= 2;
      ctx.font = `800 ${fontSize}px "Segoe UI", "Arial Black", Arial, sans-serif`;
    }
    ctx.fillText(spec.label, x + tileW / 2, y + 54);
    ctx.font = '600 18px "Nirmala UI", "Segoe UI", Arial, sans-serif';
    ctx.fillText(spec.subLabel, x + tileW / 2, y + 92, maxW - 4);

    // Slight grime streak + corner bolts so boards read installed, not printed stickers
    const grime = ctx.createLinearGradient(x, y, x, y + tileH);
    grime.addColorStop(0, 'rgba(0,0,0,0)');
    grime.addColorStop(1, 'rgba(0,0,0,0.2)');
    ctx.fillStyle = grime;
    ctx.fillRect(x, y, tileW, tileH);
    ctx.fillStyle = 'rgba(230,230,230,0.5)';
    for (const [bx, by] of [
      [x + 10, y + 14],
      [x + tileW - 10, y + 14],
      [x + 10, y + tileH - 16],
      [x + tileW - 10, y + tileH - 16],
    ]) {
      ctx.beginPath();
      ctx.arc(bx, by, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/** 8-tile Indian traffic sign / destination board atlas (4x2 grid). */
export function createTrafficSignAtlasTexture(anisotropy: number): THREE.CanvasTexture {
  const tile = 128;
  const cols = 4;
  const rows = 2;
  const [canvas, ctx] = makeCanvas(cols * tile, rows * tile);
  ctx.fillStyle = '#22262b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const drawCircleSign = (idx: number, text: string, ring = '#c9251d', bg = '#f7f5ee') => {
    const x = (idx % cols) * tile + tile / 2;
    const y = Math.floor(idx / cols) * tile + tile / 2;
    ctx.fillStyle = bg;
    ctx.fillRect(x - tile / 2, y - tile / 2, tile, tile);
    ctx.beginPath();
    ctx.arc(x, y, 54, 0, Math.PI * 2);
    ctx.fillStyle = ring;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 39, 0, Math.PI * 2);
    ctx.fillStyle = '#f7f5ee';
    ctx.fill();
    ctx.fillStyle = '#141414';
    ctx.font = '800 40px "Segoe UI", Arial, sans-serif';
    ctx.fillText(text, x, y + 2);
  };

  drawCircleSign(0, '60');
  drawCircleSign(1, '80');

  // Tile 2: Keep Left (blue circle, white down-left arrow)
  {
    const x = 2 * tile + tile / 2;
    const y = tile / 2;
    ctx.fillStyle = '#f7f5ee';
    ctx.fillRect(2 * tile, 0, tile, tile);
    ctx.beginPath();
    ctx.arc(x, y, 54, 0, Math.PI * 2);
    ctx.fillStyle = '#1e5fb4';
    ctx.fill();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-5, -32, 10, 54);
    ctx.beginPath();
    ctx.moveTo(0, 36);
    ctx.lineTo(-20, 10);
    ctx.lineTo(20, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Tile 3: No Overtaking (red ring + two simplified cars side by side)
  {
    const x = 3 * tile + tile / 2;
    const y = tile / 2;
    ctx.fillStyle = '#f7f5ee';
    ctx.fillRect(3 * tile, 0, tile, tile);
    ctx.beginPath();
    ctx.arc(x, y, 54, 0, Math.PI * 2);
    ctx.fillStyle = '#c9251d';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 39, 0, Math.PI * 2);
    ctx.fillStyle = '#f7f5ee';
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(x - 26, y - 6, 22, 16);
    ctx.fillRect(x - 2, y - 20, 22, 16);
    ctx.fillStyle = '#c9251d';
    ctx.fillRect(x - 30, y + 14, 26, 5);
    ctx.fillRect(x - 2, y + 0, 26, 5);
  }

  const drawWarningTriangle = (idx: number, glyph: 'ped' | 'cattle') => {
    const tx = (idx % cols) * tile;
    const ty = Math.floor(idx / cols) * tile;
    const cx = tx + tile / 2;
    const cy = ty + tile / 2 + 4;
    ctx.fillStyle = '#f7f5ee';
    ctx.fillRect(tx, ty, tile, tile);
    ctx.beginPath();
    ctx.moveTo(cx, ty + 12);
    ctx.lineTo(tx + 112, ty + 110);
    ctx.lineTo(tx + 16, ty + 110);
    ctx.closePath();
    ctx.fillStyle = '#d4a017';
    ctx.fill();
    ctx.lineWidth = 9;
    ctx.strokeStyle = '#161616';
    ctx.stroke();
    ctx.fillStyle = '#161616';
    if (glyph === 'ped') {
      ctx.beginPath();
      ctx.arc(cx, cy - 8, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(cx - 6, cy, 12, 24);
      ctx.fillRect(cx - 16, cy + 4, 10, 6);
      ctx.fillRect(cx + 6, cy + 4, 10, 6);
      ctx.fillRect(cx - 12, cy + 24, 8, 20);
      ctx.fillRect(cx + 4, cy + 24, 8, 20);
    } else {
      // Stylised cattle silhouette
      ctx.fillRect(cx - 26, cy + 2, 46, 20);
      ctx.fillRect(cx + 14, cy - 8, 16, 16);
      ctx.fillRect(cx - 22, cy + 22, 7, 20);
      ctx.fillRect(cx + 6, cy + 22, 7, 20);
      ctx.fillRect(cx - 32, cy - 6, 5, 16);
    }
  };
  drawWarningTriangle(4, 'ped');
  drawWarningTriangle(5, 'cattle');

  // Tile 6: Green destination board (GOPALPUR 15 km)
  {
    const tx = 2 * tile;
    const ty = tile;
    ctx.fillStyle = '#17613c';
    ctx.fillRect(tx, ty, tile, tile);
    ctx.strokeStyle = '#f4f7f2';
    ctx.lineWidth = 6;
    ctx.strokeRect(tx + 8, ty + 12, tile - 16, tile - 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 22px "Segoe UI", Arial, sans-serif';
    ctx.fillText('GOPALPUR', tx + tile / 2, ty + 48);
    ctx.font = '700 20px "Segoe UI", Arial, sans-serif';
    ctx.fillText('15 km', tx + tile / 2, ty + 84);
  }

  // Tile 7: NH-16 shield
  {
    const tx = 3 * tile;
    const ty = tile;
    ctx.fillStyle = '#f7f5ee';
    ctx.fillRect(tx, ty, tile, tile);
    ctx.beginPath();
    ctx.moveTo(tx + 24, ty + 18);
    ctx.lineTo(tx + 104, ty + 18);
    ctx.lineTo(tx + 104, ty + 64);
    ctx.quadraticCurveTo(tx + 94, ty + 104, tx + 64, ty + 116);
    ctx.quadraticCurveTo(tx + 34, ty + 104, tx + 24, ty + 64);
    ctx.closePath();
    ctx.fillStyle = '#f2c230';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#1c1c1c';
    ctx.stroke();
    ctx.fillStyle = '#141414';
    ctx.font = '800 40px "Segoe UI", Arial, sans-serif';
    ctx.fillText('NH 16', tx + 64, ty + 66, 78);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}
