import * as THREE from 'three';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, ctx: c.getContext('2d')! };
}

function toTex(c: HTMLCanvasElement, repeat = 1, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 16;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Brushed CNC aluminum / anodized gunmetal with micro-scratches
export function makeGunmetalHD() {
  const S = 1024;
  const { c, ctx } = canvas(S, S);
  ctx.fillStyle = '#23272d';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 48000; i++) {
    const v = 25 + Math.random() * 38;
    ctx.fillStyle = `rgba(${v},${v + 3},${v + 7},${0.08 + Math.random() * 0.18})`;
    ctx.fillRect(Math.random() * S, Math.random() * S, 8 + Math.random() * 60, 1);
  }
  // Fine machining marks & subtle edge scuffs
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    ctx.strokeStyle = `rgba(170,180,195,${0.04 + Math.random() * 0.12})`;
    ctx.lineWidth = 0.6 + Math.random() * 1.2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (Math.random() - 0.5) * 120, y + (Math.random() - 0.5) * 6); ctx.stroke();
  }
  return toTex(c);
}

// Cerakote / polymer stipple with realistic molded grain
export function makePolymerHD(base = '#191b1f') {
  const S = 512;
  const { c, ctx } = canvas(S, S);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 60000; i++) {
    const a = 0.04 + Math.random() * 0.16;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 0.55})`;
    const x = Math.random() * S, y = Math.random() * S;
    ctx.fillRect(x, y, 2, 2);
  }
  // Molded stipple dots in clusters
  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.arc(x, y, 1.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath(); ctx.arc(x - 0.5, y - 0.5, 0.8, 0, Math.PI * 2); ctx.fill();
  }
  return toTex(c);
}

// 2x2 Twill Carbon Fiber weave
export function makeCarbonFiberHD() {
  const S = 512;
  const { c, ctx } = canvas(S, S);
  ctx.fillStyle = '#111418';
  ctx.fillRect(0, 0, S, S);
  const cell = 16;
  for (let y = 0; y < S; y += cell) {
    for (let x = 0; x < S; x += cell) {
      const phase = ((x / cell) + (y / cell)) % 4;
      const g = ctx.createLinearGradient(x, y, x + cell, y + cell);
      if (phase < 2) {
        g.addColorStop(0, '#1e242b'); g.addColorStop(0.5, '#3b4450'); g.addColorStop(1, '#12161b');
      } else {
        g.addColorStop(0, '#14181d'); g.addColorStop(0.5, '#2b333c'); g.addColorStop(1, '#101318');
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cell - 1, cell - 1);
    }
  }
  return toTex(c);
}

// Knurled diamond metal for scope turrets, grips & adjusters
export function makeKnurlHD() {
  const S = 256;
  const { c, ctx } = canvas(S, S);
  ctx.fillStyle = '#2a2e34';
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 2.5;
  for (let i = -S; i < S * 2; i += 12) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + S, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i + S, 0); ctx.lineTo(i, S); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(190,200,215,0.22)';
  ctx.lineWidth = 1;
  for (let i = -S; i < S * 2; i += 12) {
    ctx.beginPath(); ctx.moveTo(i + 2, 0); ctx.lineTo(i + S + 2, S); ctx.stroke();
  }
  return toTex(c);
}

// High-res military ripstop camo with detailed brush strokes & digital pixels
export function makeCamoHD(colors: string[], digital = false) {
  const S = 1024;
  const { c, ctx } = canvas(S, S);
  ctx.fillStyle = colors[0];
  ctx.fillRect(0, 0, S, S);
  for (let p = 1; p < colors.length; p++) {
    ctx.fillStyle = colors[p];
    for (let i = 0; i < 110; i++) {
      const x = Math.random() * S, y = Math.random() * S;
      const rx = 24 + Math.random() * 110, ry = 10 + Math.random() * 44;
      const rot = (Math.random() - 0.5) * 1.4;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        ctx.beginPath(); ctx.ellipse(x + ox, y + oy, rx, ry, rot, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  if (digital) {
    for (let i = 0; i < 4500; i++) {
      ctx.fillStyle = colors[Math.floor(Math.random() * colors.length)];
      ctx.fillRect(Math.floor(Math.random() * 64) * 16, Math.floor(Math.random() * 64) * 16, 16, 16);
    }
  } else {
    for (let i = 0; i < 4000; i++) {
      ctx.fillStyle = colors[Math.floor(Math.random() * colors.length)];
      ctx.globalAlpha = 0.35 + Math.random() * 0.4;
      const x = Math.random() * S, y = Math.random() * S;
      ctx.fillRect(x, y, 4 + Math.random() * 24, 2 + Math.random() * 8);
    }
    ctx.globalAlpha = 1;
  }
  // Ripstop grid weave
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  for (let i = 0; i < S; i += 12) {
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(S, i); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke();
  }
  return toTex(c);
}

// Weathered corrugated shipping container steel with rust streaks & stencils
export function makeContainerHD(base: string, rust: string, label: string) {
  const S = 1024;
  const { c, ctx } = canvas(S, S);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  // Vertical corrugation ribs with directional lighting
  const rib = 64;
  for (let x = 0; x < S; x += rib) {
    const g = ctx.createLinearGradient(x, 0, x + rib, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.32)');
    g.addColorStop(0.22, 'rgba(255,255,255,0.13)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.02)');
    g.addColorStop(0.85, 'rgba(0,0,0,0.28)');
    g.addColorStop(1, 'rgba(255,255,255,0.05)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, rib, S);
  }
  // Rust drips & chipped paint
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    ctx.fillStyle = Math.random() > 0.45 ? rust : 'rgba(25,20,16,0.28)';
    ctx.globalAlpha = 0.08 + Math.random() * 0.35;
    ctx.fillRect(x, y, 2 + Math.random() * 18, 1 + Math.random() * 40);
  }
  ctx.globalAlpha = 1;
  // Industrial stencil
  ctx.fillStyle = 'rgba(240,235,220,0.55)';
  ctx.font = 'bold 74px monospace';
  ctx.fillText(label, 64, 380);
  ctx.font = 'bold 32px monospace';
  ctx.fillText('MAX GROSS 30,480 KG  •  ISO 668', 68, 440);
  // Corner castings & bolts
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, 0, 46, 46); ctx.fillRect(S - 46, 0, 46, 46);
  return toTex(c);
}

// Layered mountain rock cliff face
export function makeRockHD() {
  const S = 1024;
  const { c, ctx } = canvas(S, S);
  ctx.fillStyle = '#6d6253';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 700; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    const w = 30 + Math.random() * 190, h = 12 + Math.random() * 70;
    const v = 65 + Math.random() * 65;
    ctx.fillStyle = `rgba(${v},${v - 8},${v - 18},${0.2 + Math.random() * 0.4})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w * 0.4, y - h * 0.5);
    ctx.lineTo(x + w, y + h * 0.2);
    ctx.lineTo(x + w * 0.6, y + h);
    ctx.closePath();
    ctx.fill();
    // Fracture shadow line
    ctx.strokeStyle = 'rgba(22,18,14,0.35)';
    ctx.lineWidth = 1 + Math.random() * 3;
    ctx.stroke();
  }
  for (let i = 0; i < 30000; i++) {
    const v = Math.random() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},0.06)`;
    ctx.fillRect(Math.random() * S, Math.random() * S, 2, 2);
  }
  return toTex(c);
}

// Generate tangent-space normal map from any luminance texture (Sobel filter)
export function normalFromTexture(tex: THREE.Texture, strength = 2.2): THREE.CanvasTexture {
  const img = tex.image as HTMLCanvasElement | HTMLImageElement;
  const S = 512;
  const { c, ctx } = canvas(S, S);
  ctx.drawImage(img, 0, 0, S, S);
  const src = ctx.getImageData(0, 0, S, S).data;
  const lum = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) lum[i] = (src[i * 4] * 0.299 + src[i * 4 + 1] * 0.587 + src[i * 4 + 2] * 0.114) / 255;
  const out = ctx.createImageData(S, S);
  const d = out.data;
  for (let y = 0; y < S; y++) {
    const ym = (y - 1 + S) % S, yp = (y + 1) % S;
    for (let x = 0; x < S; x++) {
      const xm = (x - 1 + S) % S, xp = (x + 1) % S;
      const dx = (lum[ym * S + xp] + 2 * lum[y * S + xp] + lum[yp * S + xp] - (lum[ym * S + xm] + 2 * lum[y * S + xm] + lum[yp * S + xm])) * strength;
      const dy = (lum[yp * S + xm] + 2 * lum[yp * S + x] + lum[yp * S + xp] - (lum[ym * S + xm] + 2 * lum[ym * S + x] + lum[ym * S + xp])) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx /= l; ny /= l; nz /= l;
      const idx = (y * S + x) * 4;
      d[idx] = (nx * 0.5 + 0.5) * 255;
      d[idx + 1] = (ny * 0.5 + 0.5) * 255;
      d[idx + 2] = (nz * 0.5 + 0.5) * 255;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
  t.repeat.copy(tex.repeat);
  return t;
}

// Roughness from luminance (inverse-ish: brighter metal = smoother)
export function roughFromTexture(tex: THREE.Texture, baseRough = 0.55): THREE.CanvasTexture {
  const img = tex.image as HTMLCanvasElement | HTMLImageElement;
  const S = 256;
  const { c, ctx } = canvas(S, S);
  ctx.drawImage(img, 0, 0, S, S);
  const d = ctx.getImageData(0, 0, S, S);
  const p = d.data;
  for (let i = 0; i < S * S; i++) {
    const l = (p[i * 4] * 0.299 + p[i * 4 + 1] * 0.587 + p[i * 4 + 2] * 0.114) / 255;
    const r = Math.max(0.08, Math.min(1, baseRough + (0.5 - l) * 0.45)) * 255;
    p[i * 4] = r; p[i * 4 + 1] = r; p[i * 4 + 2] = r; p[i * 4 + 3] = 255;
  }
  ctx.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.copy(tex.repeat);
  return t;
}

export function hdStandard(albedo: THREE.Texture, opts: { metalness?: number; roughness?: number; bumpScale?: number; envMap?: THREE.Texture | null; normalStrength?: number; baseRough?: number } = {}) {
  return new THREE.MeshStandardMaterial({
    map: albedo,
    normalMap: normalFromTexture(albedo, opts.normalStrength ?? 2.0),
    normalScale: new THREE.Vector2(opts.bumpScale ?? 0.7, opts.bumpScale ?? 0.7),
    roughnessMap: roughFromTexture(albedo, opts.baseRough ?? opts.roughness ?? 0.6),
    roughness: 1,
    metalness: opts.metalness ?? 0.3,
    envMap: opts.envMap ?? null,
    envMapIntensity: 0.75,
  });
}
