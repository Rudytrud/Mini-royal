// Loads the five CC0 KayKit base characters once and prepares the shared animation clips.
// All bases share one rig + identical clip set, so clips are taken from one file and shared.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type BaseName = 'Knight' | 'Barbarian' | 'Mage' | 'Rogue' | 'Rogue_Hooded';
export const BASE_NAMES: BaseName[] = ['Knight', 'Barbarian', 'Mage', 'Rogue', 'Rogue_Hooded'];

/** Bones driven by the upper-body layer (aim/shoot/reload/heal overlay). */
export const UPPER_BONES = new Set([
  'spine', 'chest', 'head',
  'upperarm.l', 'lowerarm.l', 'wrist.l', 'hand.l', 'handslot.l',
  'upperarm.r', 'lowerarm.r', 'wrist.r', 'hand.r', 'handslot.r',
].map((n) => THREE.PropertyBinding.sanitizeNodeName(n)));

export interface ClipSet {
  full: Map<string, THREE.AnimationClip>;
  upper: Map<string, THREE.AnimationClip>;
  lower: Map<string, THREE.AnimationClip>;
}
export interface BaseAssets {
  gltf: Record<BaseName, GLTF>;
  clips: ClipSet;
}

let loading: Promise<BaseAssets> | null = null;

function boneOf(trackName: string): string { return trackName.slice(0, trackName.lastIndexOf('.')); }

function prepClips(src: THREE.AnimationClip[]): ClipSet {
  const full = new Map<string, THREE.AnimationClip>(), upper = new Map<string, THREE.AnimationClip>(), lower = new Map<string, THREE.AnimationClip>();
  for (const c of src) {
    // drop scale tracks (all ~1) and positional tracks except hips: fewer bindings, and lets us scale bones freely.
    const tracks = c.tracks.filter((t) => {
      const prop = t.name.slice(t.name.lastIndexOf('.') + 1);
      if (prop === 'scale') return false;
      if (prop === 'position') return boneOf(t.name) === 'hips';
      return true;
    });
    const f = new THREE.AnimationClip(c.name, c.duration, tracks);
    full.set(c.name, f);
    upper.set(c.name, new THREE.AnimationClip(c.name + '#U', c.duration, tracks.filter((t) => UPPER_BONES.has(boneOf(t.name)))));
    lower.set(c.name, new THREE.AnimationClip(c.name + '#L', c.duration, tracks.filter((t) => !UPPER_BONES.has(boneOf(t.name)))));
  }
  return { full, upper, lower };
}

export function loadBaseAssets(root = 'assets/characters/'): Promise<BaseAssets> {
  if (loading) return loading;
  const loader = new GLTFLoader();
  loading = Promise.all(BASE_NAMES.map((n) => loader.loadAsync(root + n + '.json'))).then((list) => {
    const gltf = {} as Record<BaseName, GLTF>;
    BASE_NAMES.forEach((n, i) => (gltf[n] = list[i]));
    return { gltf, clips: prepClips(list[3].animations) };
  });
  return loading;
}
