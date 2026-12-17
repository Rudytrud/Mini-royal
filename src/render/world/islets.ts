// Offshore islets and sea stacks (purely decorative, outside the playable coastline) so the ocean
// around the island is not an empty void. One merged mesh with the uber rock material (moss on top).
import * as THREE from 'three';
import { Parts, M, h1, displace } from './geom';

export interface Islet { x: number; z: number; r: number; h: number }
/** x/z centre, r = waterline radius, h = height above water. Kept well outside coastRadius (~185). */
export const ISLETS: Islet[] = [
  { x: -152, z: -150, r: 10, h: 7 }, { x: -168, z: -132, r: 4, h: 5 },
  { x: 152, z: -152, r: 8, h: 6 }, { x: 166, z: -140, r: 3, h: 3.5 },
  { x: -218, z: 26, r: 11, h: 8 }, { x: -206, z: 50, r: 4.5, h: 4 },
  { x: 176, z: 124, r: 8, h: 5.5 }, { x: 214, z: -18, r: 5, h: 4 },
  { x: -42, z: -214, r: 6.5, h: 5 }, { x: -150, z: 168, r: 7, h: 6 }, { x: -134, z: 180, r: 3, h: 3 },
  { x: 92, z: 196, r: 4, h: 3 },
];
/** decorative pine spots on top of the larger islets [x, y, z] */
export const ISLET_PINES: [number, number, number][] = [];

export function buildIslets(parent: THREE.Object3D, mat: THREE.Material, shadows: boolean): THREE.Mesh {
  ISLET_PINES.length = 0;
  const P = new Parts();
  ISLETS.forEach((it, i) => {
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 3);
    g = displace(g, 0.32, 1.4, i * 7.3 + 2, true);
    const p = g.attributes.position as THREE.BufferAttribute;
    const top = 0.78;
    for (let k = 0; k < p.count; k++) {
      let x = p.getX(k), y = p.getY(k), z = p.getZ(k);
      // flattened, slightly domed top (grassy plateau) + steep cliffy sides + sunk base
      if (y > top) y = top + (y - top) * 0.25;
      if (y < -0.2) y = -0.2 + (y + 0.2) * 0.4;
      const sides = 1 + 0.12 * Math.sin(Math.atan2(z, x) * 3 + i);
      x *= sides; z *= sides;
      p.setXYZ(k, x * it.r, (y + 0.2) / (top + 0.2) * (it.h + 2) - 2, z * it.r);
    }
    g.computeVertexNormals();
    g.translate(it.x, 0, it.z);
    P.add(g, null, new THREE.Color(0x938878).multiplyScalar(0.85 + h1(i) * 0.25), M.rock);
    g.dispose();
    // a few loose boulders at the waterline
    for (let k = 0; k < 4; k++) {
      const a = h1(i * 11 + k) * Math.PI * 2, d = it.r * (1.0 + h1(i + k * 3) * 0.35), rr = 0.6 + h1(i * 3 + k) * Math.min(1.6, it.r * 0.2);
      let b: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 1);
      b = displace(b, 0.3, 1.6, i * 3 + k, true);
      b.scale(rr, rr * 0.8, rr); b.translate(it.x + Math.cos(a) * d, -0.2, it.z + Math.sin(a) * d);
      P.add(b, null, 0x857b6e, M.rock); b.dispose();
    }
    if (it.r >= 6) {
      const n = Math.round(it.r * 0.5);
      for (let k = 0; k < n; k++) {
        const a = h1(i * 5 + k * 1.7) * Math.PI * 2, d = Math.sqrt(h1(i * 9 + k)) * it.r * 0.45;
        ISLET_PINES.push([it.x + Math.cos(a) * d, it.h - 0.4, it.z + Math.sin(a) * d]);
      }
    }
  });
  const g = P.merge()!;
  const m = new THREE.Mesh(g, mat);
  m.name = 'islets'; m.castShadow = shadows; m.receiveShadow = true;
  m.matrixAutoUpdate = false; m.updateMatrix();
  parent.add(m);
  return m;
}
