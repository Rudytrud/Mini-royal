export type ThemeId = 'classic' | 'winter';
export const ACTIVE_THEME: ThemeId = 'winter';

interface Palette {
  snow: { surface: number; shade: number; drift: number };
  sky: { zenith: number; mid: number; horizon: number; haze: number };
  light: { sun: number; fill: number; bounce: number; ground: number; strength: number };
  water: { shallow: number; mid: number; deep: number; far: number; foam: number; river: number; channel: number };
  snowfall: Record<'low' | 'medium' | 'high', number>;
}

export const palettes: Record<ThemeId, Palette> = {
  classic: {
    snow: { surface: 0x7fa137, shade: 0x5a8526, drift: 0xa7a04c },
    sky: { zenith: 0x2a5fae, mid: 0x86b4e8, horizon: 0xffc488, haze: 0xf0bf94 },
    light: { sun: 0xffc480, fill: 0xb4d0f4, bounce: 0x7a6243, ground: 0x6b5a3a, strength: 3.5 },
    water: { shallow: 0x3fd1c8, mid: 0x1a8aa2, deep: 0x14648c, far: 0x0b3f6e, foam: 0xf4f1e8, river: 0x5f9f7e, channel: 0x2a6a5c },
    snowfall: { low: 0, medium: 0, high: 0 },
  },
  winter: {
    snow: { surface: 0xfff5df, shade: 0x98b1ce, drift: 0xdfeaf4 },
    sky: { zenith: 0x214e93, mid: 0x86bce7, horizon: 0xffc1af, haze: 0xc0d7ee },
    light: { sun: 0xffd4a2, fill: 0xadd5ff, bounce: 0x849dc0, ground: 0x819bb5, strength: 2.85 },
    water: { shallow: 0x469fa9, mid: 0x166579, deep: 0x0c4159, far: 0x082b44, foam: 0xe1faff, river: 0x407e85, channel: 0x164253 },
    snowfall: { low: 600, medium: 1500, high: 3000 },
  },
};

export const winter = (ACTIVE_THEME as ThemeId) === 'winter';
export const palette = palettes[ACTIVE_THEME];
