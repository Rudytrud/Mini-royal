// 'low' quality only (no shadow maps): soft fake contact shadows under trees, rocks, buildings
// and props, offset away from the sun, so the island still reads as grounded on weak phones.
import * as THREE from 'three';
import { MAP, heightAt, surfaceY } from '../../shared/map';
import { LIGHT_POOLS, KERBS, AWN_SHADOWS } from './buildings';
import { polyDist as distRoad } from '../../shared/map';
const hh = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

export function buildBlobShadows(parent: THREE.Object3D, sunDir: THREE.Vector3) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)'); grd.addColorStop(0.55, 'rgba(0,0,0,0.32)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: 0x1a2a3a, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const off = new THREE.Vector2(sunDir.x, sunDir.z).normalize(); // shadows fall along the sun direction
  const items: [number, number, number, number, number][] = []; // x, z, sx, sz, shift
  for (const o of MAP.obstacles) {
    if (o.kind === 'tree') items.push([o.x, o.z, 6.5, 5.2, 2.6]);
    else if (o.kind === 'pine') items.push([o.x, o.z, 4.8, 4.2, 2.0]);
    else if (o.r > 0) items.push([o.x, o.z, o.r * 2.9, o.r * 2.6, o.r * 0.6]);
    else { const rot = Math.abs(Math.sin(o.rot)) > 0.5; items.push([o.x, o.z, (rot ? o.d : o.w) + 1.6, (rot ? o.w : o.d) + 1.6, Math.min(2, o.h * 0.4)]); }
  }
  for (const b of MAP.buildings) items.push([b.x, b.z, b.w + 3.5, b.d + 3.5, 1.8]);
  const im = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  items.forEach(([x, z, sx, sz, sh], i) => {
    const px = x + off.x * sh, pz = z + off.y * sh;
    p.set(px, Math.max(surfaceY(px, pz), heightAt(px, pz)) + 0.06, pz);
    m.compose(p, q, s.set(sx, 1, sz)); im.setMatrixAt(i, m);
  });
  im.name = 'blob-shadows'; im.renderOrder = 1; im.computeBoundingSphere();
  parent.add(im);
  return im;
}

/**
 * medium / high: baked contact-AO "skirts" — soft dark gradients hugging the base of every building
 * (outside, and along the inner walls of accessible ones so interiors read grounded when the roof
 * fades) and of box / round colliders. Terrain-conforming quad strips with per-vertex alpha, one
 * draw call, no lighting. Complements the sun shadow map, which has no ambient term.
 */
export function buildContactAO(parent: THREE.Object3D) {
  const pos: number[] = [], col: number[] = [];
  const C = [0.07, 0.055, 0.045];
  const yAt = (x: number, z: number, fixed?: number) => (fixed !== undefined ? fixed : Math.max(surfaceY(x, z), heightAt(x, z)) + 0.05);
  const vtx = (x: number, z: number, a: number, fixed?: number) => {
    const h = heightAt(x, z);
    pos.push(x, yAt(x, z, fixed), z); col.push(C[0], C[1], C[2], fixed === undefined && h < 0.25 ? 0 : a);
  };
  const quad = (p: number[][]) => { for (const i of [0, 1, 2, 0, 2, 3]) vtx(p[i][0], p[i][1], p[i][2], p[i][3]); };
  /** gradient ring around a (possibly rotated) rectangle: inner edge alpha a, fading over `spread`.
   *  inward = true draws it on the inside (towards the centre) instead. */
  const rectRing = (cx: number, cz: number, hw: number, hd: number, rot: number, spread: number, a: number, inward = false, fixed?: number) => {
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const W = (lx: number, lz: number): [number, number] => [cx + lx * cs + lz * sn, cz - lx * sn + lz * cs];
    const sides: [number, number, number, number, number, number][] = [ // edge start, edge end, outward normal (local)
      [-hw, -hd, hw, -hd, 0, -1], [hw, -hd, hw, hd, 1, 0], [hw, hd, -hw, hd, 0, 1], [-hw, hd, -hw, -hd, -1, 0]];
    const sp = inward ? -spread : spread;
    for (const [ax, az, bx, bz, nx, nz] of sides) {
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 1.2));
      // inward rings are shortened at the corners so neighbouring strips don't double up
      const t0 = inward ? spread / L : 0, t1 = inward ? 1 - spread / L : 1;
      for (let i = 0; i < n; i++) {
        const u0 = t0 + ((t1 - t0) * i) / n, u1 = t0 + ((t1 - t0) * (i + 1)) / n;
        const p0 = [ax + (bx - ax) * u0, az + (bz - az) * u0], p1 = [ax + (bx - ax) * u1, az + (bz - az) * u1];
        const i0 = W(p0[0], p0[1]), i1 = W(p1[0], p1[1]), o0 = W(p0[0] + nx * sp, p0[1] + nz * sp), o1 = W(p1[0] + nx * sp, p1[1] + nz * sp);
        const q = [[i0[0], i0[1], a, fixed], [o0[0], o0[1], 0, fixed], [o1[0], o1[1], 0, fixed], [i1[0], i1[1], a, fixed]] as number[][];
        quad(inward ? [q[0], q[3], q[2], q[1]] : q);
      }
      if (!inward) { // rounded outer corner fan at the edge end
        const c = W(bx, bz), a0 = Math.atan2(nz, nx);
        for (let k = 0; k < 4; k++) {
          const t0 = a0 + (k / 4) * (Math.PI / 2), t1 = a0 + ((k + 1) / 4) * (Math.PI / 2);
          const e0 = W(bx + Math.cos(t0) * spread, bz + Math.sin(t0) * spread), e1 = W(bx + Math.cos(t1) * spread, bz + Math.sin(t1) * spread);
          for (const p of [[c[0], c[1], a], [e0[0], e0[1], 0], [e1[0], e1[1], 0]]) vtx(p[0], p[1], p[2]);
        }
      }
    }
  };
  const ring = (cx: number, cz: number, r: number, spread: number, a: number) => {
    const n = Math.max(10, Math.round(r * 10));
    for (let i = 0; i < n; i++) {
      const t0 = (i / n) * Math.PI * 2, t1 = ((i + 1) / n) * Math.PI * 2;
      quad([[cx + Math.cos(t0) * r, cz + Math.sin(t0) * r, a], [cx + Math.cos(t1) * r, cz + Math.sin(t1) * r, a], [cx + Math.cos(t1) * (r + spread), cz + Math.sin(t1) * (r + spread), 0], [cx + Math.cos(t0) * (r + spread), cz + Math.sin(t0) * (r + spread), 0]]);
    }
  };
  for (const b of MAP.buildings) {
    const t = b.accessible ? 0.175 : 0;
    const big = b.style === 'warehouse' || b.style === 'barn';
    const a = b.style === 'tower' ? 0.3 : b.style === 'lighthouse' ? 0.45 : 0.6;
    // tight dark contact band (0.5 m) + 1.5 m gradient: reads at gameplay distance
    rectRing(b.x, b.z, b.w / 2 + t + 0.1, b.d / 2 + t + 0.1, 0, 0.5, a * 0.8);
    rectRing(b.x, b.z, b.w / 2 + t + 0.1, b.d / 2 + t + 0.1, 0, big ? 1.8 : 1.5, a * 0.7);
    // broad soft radial falloff under the whole footprint (ambient occlusion of the open sky)
    if (b.style !== 'tower') rectRing(b.x, b.z, b.w / 2 + t + 0.07, b.d / 2 + t + 0.07, 0, big ? 4.2 : 3.4, 0.2);
    if (b.accessible) {
      let mx = -1e9; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) mx = Math.max(mx, heightAt(b.x - b.w / 2 + (b.w * i) / 6, b.z - b.d / 2 + (b.d * j) / 6));
      const fixed = b.style === 'shed' && b.region === 'harbor' ? Math.max(mx, 0.2, 1.6) + 0.06 : undefined;
      // inner wall-floor junction (floor follows heightAt + 0.04)
      const innerY = fixed;
      const cs = 0.175;
      if (innerY === undefined) {
        // conform to the floor: use a fixed lift above terrain
        rectRingFloor(b.x, b.z, b.w / 2 - cs, b.d / 2 - cs, 0.75, 0.34);
      } else rectRing(b.x, b.z, b.w / 2 - cs, b.d / 2 - cs, 0, 0.75, 0.34, true, innerY);
    }
  }
  function rectRingFloor(cx: number, cz: number, hw: number, hd: number, spread: number, a: number) {
    const start = pos.length;
    rectRing(cx, cz, hw, hd, 0, spread, a, true);
    for (let i = start; i < pos.length; i += 3) pos[i + 1] = heightAt(pos[i], pos[i + 2]) + 0.075;
  }
  for (const o of MAP.obstacles) {
    if (o.kind === 'tree' || o.kind === 'pine' || o.kind === 'rock' || o.h < 0.3) continue;
    if (o.r > 0) {
      for (let i = 0; i < 12; i++) { const t0 = (i / 12) * Math.PI * 2, t1 = ((i + 1) / 12) * Math.PI * 2; for (const p of [[o.x, o.z], [o.x + Math.cos(t0) * o.r, o.z + Math.sin(t0) * o.r], [o.x + Math.cos(t1) * o.r, o.z + Math.sin(t1) * o.r]]) vtx(p[0], p[1], 0.38); }
      ring(o.x, o.z, o.r, Math.min(0.6, 0.25 + o.r * 0.3), 0.38);
    }
    else {
      // filled soft shadow under the footprint (cars, containers, crates don't float) + edge falloff
      const hw = o.w / 2, hd = o.d / 2, cs = Math.cos(o.rot), sn = Math.sin(o.rot);
      const W = (lx: number, lz: number) => [o.x + lx * cs + lz * sn, o.z - lx * sn + lz * cs];
      const p = [W(-hw, -hd), W(hw, -hd), W(hw, hd), W(-hw, hd)];
      quad(p.map((q) => [q[0], q[1], 0.4]));
      rectRing(o.x, o.z, hw, hd, o.rot, Math.min(0.8, 0.35 + o.h * 0.12), 0.4);
    }
  }
  // grime on the concrete aprons (military + harbor + industrial): oil stains and tyre-dirt blotches
  for (const id of ['military', 'harbor', 'industrial']) {
    const g = MAP.regions.find((r) => r.id === id); if (!g) continue;
    for (let i = 0; i < 70; i++) {
      const a = hh(i * 7.1 + g.radius) * Math.PI * 2, d = Math.sqrt(hh(i * 3.3 + g.center.x)) * g.radius * 0.95;
      const x = g.center.x + Math.cos(a) * d, z = g.center.z + Math.sin(a) * d;
      if (heightAt(x, z) < 0.6 || MAP.roads.some((r) => distRoad(x, z, r.pts) < r.width / 2 + 0.3)) continue;
      if (MAP.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + 0.6 && Math.abs(z - b.z) < b.d / 2 + 0.6)) continue;
      const big = hh(i * 1.7) > 0.7, r0 = big ? 1.2 + hh(i) * 1.6 : 0.35 + hh(i * 9.1) * 0.6, k = big ? 0.18 : 0.32, n = 12;
      for (let j = 0; j < n; j++) {
        const t0 = (j / n) * Math.PI * 2, t1 = ((j + 1) / n) * Math.PI * 2, ra = r0 * (0.7 + 0.5 * hh(i * 31 + j)), rb = r0 * (0.7 + 0.5 * hh(i * 31 + ((j + 1) % n)));
        for (const p of [[x, z, k], [x + Math.cos(t0) * ra, z + Math.sin(t0) * ra * 0.8, 0], [x + Math.cos(t1) * rb, z + Math.sin(t1) * rb * 0.8, 0]]) vtx(p[0], p[1], p[2]);
      }
    }
  }
  // soft ground shadow under shop awnings
  for (const [x0, x1, z0, z1] of AWN_SHADOWS) {
    quad([[x0, z0, 0.26], [x1, z0, 0.26], [x1, z1, 0.26], [x0, z1, 0.26]]);
    rectRing((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, 0, 0.45, 0.26);
  }
  // gutter AO strip on the road side of every kerb
  for (const [x, z, rot, rx, rz] of KERBS) {
    const tx = Math.sin(rot), tz = Math.cos(rot), hl = 0.6, x0 = x + rx * 0.13, z0 = z + rz * 0.13, x1 = x + rx * 0.5, z1 = z + rz * 0.5;
    quad([[x0 - tx * hl, z0 - tz * hl, 0.55], [x0 + tx * hl, z0 + tz * hl, 0.55], [x1 + tx * hl, z1 + tz * hl, 0], [x1 - tx * hl, z1 - tz * hl, 0]]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.computeBoundingSphere();
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'contact-ao'; mesh.renderOrder = 1; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
  parent.add(mesh);
  buildLightPools(parent);
  return mesh;
}

/** warm additive light pools on the ground under street lamps, wall lanterns, floodlights and interior
 *  ceiling lights. Subtle in daylight (golden hour), one draw call. Street-lamp positions mirror
 *  props.ts streetLamps() (same deterministic walk). */
function buildLightPools(parent: THREE.Object3D) {
  const pools = LIGHT_POOLS.slice();
  const regions = MAP.regions.filter((r) => ['coastal', 'rivertown', 'harbor', 'industrial', 'military'].includes(r.id));
  for (const road of MAP.roads) {
    if (road.kind !== 'road') continue;
    let acc = 0, side = 1;
    for (let i = 0; i < road.pts.length - 1; i++) {
      const a = road.pts[i], b = road.pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z);
      const nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
      for (let s = 6; s < l - 6; s += 1) {
        acc += 1; if (acc < 18) continue;
        const x = a.x + (b.x - a.x) * (s / l) + nx * (road.width / 2 + 0.7) * side, z = a.z + (b.z - a.z) * (s / l) + nz * (road.width / 2 + 0.7) * side;
        if (!regions.some((r) => Math.hypot(x - r.center.x, z - r.center.z) < r.radius)) continue;
        if (heightAt(x, z) < 0.5) continue;
        if (MAP.buildings.some((bd) => Math.abs(x - bd.x) < bd.w / 2 + 1 && Math.abs(z - bd.z) < bd.d / 2 + 1)) continue;
        if (MAP.obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < Math.max(o.w, o.d) / 2 + 1)) continue;
        acc = 0; side = -side;
        pools.push([x, heightAt(x, z), z, 3.6, 1.0]);
      }
    }
  }
  if (!pools.length) return;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g2 = cv.getContext('2d')!, grd = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g2.fillStyle = grd; g2.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xffb060, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  const im = new THREE.InstancedMesh(geo, mat, pools.length);
  const m = new THREE.Matrix4(), c = new THREE.Color();
  pools.forEach(([x, y, z, r, k], i) => {
    m.makeScale(r * 2, 1, r * 2).setPosition(x, Math.max(y, surfaceY(x, z)) + 0.08, z); im.setMatrixAt(i, m);
    im.setColorAt(i, c.setScalar(k));
  });
  im.name = 'light-pools'; im.renderOrder = 2; im.computeBoundingSphere();
  parent.add(im);
}
