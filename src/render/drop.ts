import * as THREE from 'three';
import { BALANCE } from '../shared/balance';
import { winter } from '../shared/theme';
import type { MatchSnapshot } from '../shared/types';
import { Parts } from './world/geom';

const gold = 0xffbf33, red = 0xe02035, cream = 0xfff0ce, ink = 0x17283d;
const sides = [-1, 1];
function oval(p: Parts, x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
  const g = new THREE.SphereGeometry(1, 14, 9).scale(w, h, d).translate(x, y, z);
  p.add(g, null, color, 0);
  g.dispose();
}

// Local nose points along +Z. Only the two propellers move independently.
function plane(p: Parts, blades: Parts) {
  const silver = 0xc7d4dc, blue = 0x375675;
  oval(p, 0, 0, 0, 1.4, 1.38, 7.7, silver);
  oval(p, 0, 0.85, 4.4, 1.09, 0.51, 1.85, ink);
  p.beam(0, 1.38, 3.2, 0, 1.12, 6, 0.09, silver, 0);
  p.beam(0, 0, -5.5, 0, 3.3, -7.2, 0.28, blue, 0, 2);
  p.cbox(0, 3.2, -7.2, 0.32, 0.34, 2.15, gold, 0);
  for (const s of sides) {
    p.cbox(s * 5, 0.18, 0.3, 10.2, 0.34, 2.7, blue, 0, s * 0.14);
    p.cbox(s * 9.65, 0.2, -0.36, 0.92, 0.36, 2.74, gold, 0, s * 0.14);
    p.cbox(s * 2, 0.34, -5.95, 4.2, 0.25, 1.45, silver, 0, s * 0.17);
    p.hcyl(4 * s, 0.35, 1, 0.8, 3.6, 16, 'z', silver, 0);
    p.hcyl(4 * s, 0.35, 2.68, 0.84, 0.38, 16, 'z', gold, 0);
    oval(p, 4 * s, 0.35, 3, 0.38, 0.38, 0.65, ink);
    for (let j = -3; j <= 2; j++) oval(p, s * 1.19, 0.57, j, 0.18, 0.23, 0.28, ink);
  }
  for (let j = 0; j < 3; j++) {
    const a = j * 2 * Math.PI / 3, x = Math.cos(a), y = Math.sin(a);
    blades.beam(0, 0, 0, x * 1.7, y * 1.7, 0, 0.23, ink, 0, 0.1);
    blades.beam(x * 1.7, y * 1.7, 0, x * 2, y * 2, 0, 0.23, gold, 0, 0.1);
  }
}

function sleigh(p: Parts) {
  oval(p, 0, 0, -3.7, 2.2, 1.35, 3.8, red);
  oval(p, 0, 1.35, -4.9, 1.83, 1.86, 1.68, 0x922134);
  p.cyl(0, 2.85, -4.9, 0.82, 0.33, 0.9, 12, red, 0);
  p.cyl(0, 3, -4.9, 0.53, 0.5, 0.24, 12, gold, 0);
  for (const s of sides) {
    const x = 1.62 * s;
    const points = [[-7.6, 2.4], [-6.6, 1.7], [-5.4, 1.2], [-3, 0.7], [-1, 1.2], [0, 2]];
    for (let i = 1; i < points.length; i++) {
      const [a, b] = points[i - 1], [c, d] = points[i];
      p.quad([x,-0.6,a],[x,b,a],[x,d,c],[x,-0.6,c],red,0);
      p.beam(x,b,a,x,d,c,0.21,gold,0);
    }
    p.beam(x,-1.8,-7.6,x,-1.8,0,0.2,gold,0);
    for (const z of [-6,-2]) p.beam(x,-1.8,z,x,-0.55,z+0.7,0.22,gold,0);
    const curl = new THREE.TorusGeometry(0.76,0.12,6,18,Math.PI * 1.42);
    curl.rotateZ(-Math.PI / 2).rotateY(-Math.PI / 2).translate(x,-1.04,0);
    p.add(curl,null,gold,0); curl.dispose();
    p.beam(x,1.3,-1,x,0.6,5,0.075,gold,0);
    p.beam(x,0.6,5,0,0.6,7.8,0.075,gold,0);
    p.cbox(s * 0.72,1.25,-2.5,1.3,1.4,1.35,s < 0 ? 0x119065 : 0x188bb5,0);
    p.cbox(s * 0.72,1.25,-2.5,0.23,1.45,1.4,gold,0);
    p.cbox(s * 0.72,1.25,-2.5,1.35,1.45,0.23,gold,0);
  }
  for (const [x,z] of [[-1.6,1.6],[1.6,1.6],[-1.6,4.6],[1.6,4.6],[0,7.6]]) {
    const fur = 0xa75926;
    oval(p,x,0.25,z,0.59,0.65,1.07,fur);
    oval(p,x,0.56,z-0.92,0.24,0.28,0.37,cream);
    oval(p,x,1.12,z+0.8,0.57,0.59,0.62,fur);
    oval(p,x,1,z+1.22,0.37,0.32,0.4,cream);
    p.cyl(x,0.65,z+0.64,0.49,0.53,0.18,12,red,0);
    for (const s of sides) {
      oval(p,x+0.41*s,1.28,z+1.1,0.082,0.11,0.1,ink);
      const ax = x + s * 0.3, tip = x + s * 0.84;
      p.beam(ax,1.5,z+0.7,tip,2.34,z+0.39,0.12,cream,0);
      p.beam(x+s*0.58,1.95,z+0.54,x+s*0.46,2.32,z+0.5,0.1,cream,0);
      for (const end of sides) {
        p.beam(ax,0,z+end*0.45,ax,-0.8,z+end,0.21,fur,0);
        p.cbox(ax,-0.82,z+end,0.25,0.26,0.3,ink,0);
      }
    }
    if (x) oval(p,x,1.13,z+1.52,0.16,0.15,0.17,ink);
  }
}

function transport() {
  const snowy = winter;
  const root = new THREE.Group(), body = new Parts(), blades = new Parts();
  root.name = snowy ? 'Santa sleigh' : 'Transport plane';
  if (snowy) sleigh(body); else plane(body, blades);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.58 });
  root.add(new THREE.Mesh(body.merge()!, mat));
  const props: THREE.Mesh[] = [];
  if (snowy) {
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.27,12,8),new THREE.MeshBasicMaterial({ color: 0xff1021, toneMapped: false }));
    nose.position.set(0,1.12,9.12);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.48,12,8),new THREE.MeshBasicMaterial({ color: 0xff2411, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
    nose.add(halo); root.add(nose);
  } else {
    const g = blades.merge()!;
    for (const s of sides) {
      const prop = new THREE.Mesh(g, mat);
      prop.position.set(s*4,0.35,3);
      root.add(prop); props.push(prop);
    }
  }
  const particles = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1),
    new THREE.MeshBasicMaterial({ color: snowy ? 0xffdd75 : 0xe2faff, transparent: true,
      opacity: snowy ? 0.9 : 0.17, depthWrite: false, blending: THREE.AdditiveBlending }), 64);
  particles.frustumCulled = false;
  root.add(particles);
  const m = new THREE.Matrix4();
  return {
    root, snowy,
    update(t: number) {
      for (const prop of props) prop.rotation.z = t * 37;
      for (let i = 0; i < 64; i++) {
        const u = (i / 64 + t * 1.6) % 1;
        const size = snowy ? (0.04 + 0.14 * Math.abs(Math.sin(i + t * 7))) * (1-u) : 0.16 * (1-u);
        m.makeScale(size, size * (snowy ? 1.9 : 1), snowy ? size : 0.84);
        m.setPosition((i % 2 ? 1 : -1) * (snowy ? 1.5 : 4) + Math.sin(i * 41) * u,
          Math.cos(i * 67) * u, -(snowy ? 6 : 1) - u * 14);
        particles.setMatrixAt(i, m);
      }
      particles.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      root.removeFromParent();
      particles.dispose();
      const resources = new Set<THREE.Material | THREE.BufferGeometry>();
      root.traverse(o => { if (o instanceof THREE.Mesh) { resources.add(o.geometry); resources.add(o.material); } });
      for (const r of resources) r.dispose();
    },
  };
}

// All parachutes share two draws, one for tinted gores, one for trim and suspension lines.
export class DropView {
  private ship?: ReturnType<typeof transport>;
  private panels: THREE.InstancedMesh;
  private trim: THREE.InstancedMesh;
  private matrix = new THREE.Matrix4();
  private color = new THREE.Color();

  constructor(private parent: THREE.Group) {
    const fabric = new Parts(), trim = new Parts();
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8;
      const g = new THREE.SphereGeometry(1, 3, 6, a, Math.PI / 8, 0, Math.PI / 2);
      g.scale(3.1,1.68,2.3).translate(0,4.25,0);
      (i % 2 ? fabric : trim).add(g, null, 0xffffff, 0); g.dispose();
      if (i % 2 === 0) trim.beam(-3.1*Math.cos(a),4.25,2.3*Math.sin(a),-0.36*Math.cos(a),1.5,0,0.035,ink,0);
    }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.panels = new THREE.InstancedMesh(fabric.merge()!, mat, BALANCE.fighters);
    this.trim = new THREE.InstancedMesh(trim.merge()!, mat, BALANCE.fighters);
    this.panels.setColorAt(0, this.color);
    this.panels.frustumCulled = this.trim.frustumCulled = false;
    parent.add(this.panels, this.trim);
  }

  get position() { return this.ship?.root.position ?? null; }

  sync(prev: MatchSnapshot, next: MatchSnapshot, alpha: number) {
    this.panels.count = this.trim.count = 0;
    if (this.ship && (this.ship.snowy !== winter || (next.phase !== 'deploy' && next.phase !== 'prep'))) {
      this.ship.dispose(); this.ship = undefined;
    }
    const f = next.flight;
    if (!f || (next.phase !== 'deploy' && next.phase !== 'prep')) return;
    if (!this.ship) { this.ship = transport(); this.parent.add(this.ship.root); }
    const before = prev.flight ?? f;
    const ship = this.ship.root;
    ship.position.set(before.pos.x + (f.pos.x-before.pos.x)*alpha, BALANCE.drop.altitude, before.pos.z + (f.pos.z-before.pos.z)*alpha);
    ship.rotation.y = Math.atan2(f.end.x-f.start.x, f.end.z-f.start.z);
  }

  canopy(pos: THREE.Vector3, angle: number, accent: number) {
    const i = this.panels.count++;
    this.trim.count++;
    this.matrix.makeRotationY(Math.PI / 2 - angle).setPosition(pos);
    this.panels.setMatrixAt(i, this.matrix); this.trim.setMatrixAt(i, this.matrix);
    this.panels.setColorAt(i, this.color.set(accent));
  }

  update(t: number) {
    this.ship?.update(t);
    if (!this.panels.count) return;
    this.panels.instanceMatrix.needsUpdate = this.trim.instanceMatrix.needsUpdate = true;
    this.panels.instanceColor!.needsUpdate = true;
  }
}
