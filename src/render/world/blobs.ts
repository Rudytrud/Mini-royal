// 'low' quality only (no shadow maps): soft fake contact shadows under trees, rocks, buildings
// and props, offset away from the sun, so the island still reads as grounded on weak phones.
import * as THREE from 'three';
import { MAP, heightAt, surfaceY } from '../../shared/map';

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
