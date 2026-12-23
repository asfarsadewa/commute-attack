/**
 * Commute Attack — 12-Station Australian 15–20 Minute Express Line
 * 4 Time-of-Day Zones (3 stations per zone), paired with 4 full-length Lyria 4 BGM tracks
 * and 4 Nano Banana 3 scenic transit backdrops.
 */

export const ZONES = [
  {
    id: 'dawn',
    index: 0,
    name: 'Morning Platform',
    lineCode: 'T1',
    accent: '#38bdf8',
    accentSoft: 'rgba(56, 189, 248, 0.22)',
    bgTint: '#0b1420',
    bgmUrl: '/assets/bgm/zone1_dawn.mp3',
    artUrl: '/assets/art/zone1_dawn.png',
    fallbackGradient: 'linear-gradient(135deg, #102a43 0%, #1d4e89 55%, #f59e0b 100%)',
  },
  {
    id: 'city',
    index: 1,
    name: 'Harbour Flow',
    lineCode: 'M2',
    accent: '#2dd4bf',
    accentSoft: 'rgba(45, 212, 191, 0.22)',
    bgTint: '#09181a',
    bgmUrl: '/assets/bgm/zone2_city.mp3',
    artUrl: '/assets/art/zone2_city.png',
    fallbackGradient: 'linear-gradient(135deg, #0b252e 0%, #0f766e 58%, #38bdf8 100%)',
  },
  {
    id: 'sunset',
    index: 2,
    name: 'Golden Rush',
    lineCode: 'E3',
    accent: '#fb923c',
    accentSoft: 'rgba(251, 146, 60, 0.24)',
    bgTint: '#1c1012',
    bgmUrl: '/assets/bgm/zone3_sunset.mp3',
    artUrl: '/assets/art/zone3_sunset.png',
    fallbackGradient: 'linear-gradient(135deg, #3b1224 0%, #c2410c 55%, #fbbf24 100%)',
  },
  {
    id: 'neon',
    index: 3,
    name: 'Midnight Express',
    lineCode: 'X4',
    accent: '#c084fc',
    accentSoft: 'rgba(192, 132, 252, 0.24)',
    bgTint: '#120d21',
    bgmUrl: '/assets/bgm/zone4_neon.mp3',
    artUrl: '/assets/art/zone4_neon.png',
    fallbackGradient: 'linear-gradient(135deg, #0f0724 0%, #4c1d95 55%, #ec4899 100%)',
  },
];

/**
 * 12 stations paced for an engaging 15–20 minute commute.
 * Goal types:
 *  - 'tile'   : Forge a tile of at least `target` value
 *  - 'chains' : Trigger `target` Slam Chains (x2+) during this station
 *  - 'locks'  : Shatter `target` Signal Locks using Slam pulses during this station
 *  - 'chain3' : Hit at least one x3+ Express Chain during this station
 *  - 'score'  : Reach cumulative run score of `target`
 */
export const STATIONS = [
  {
    num: 1,
    code: 'STN 01',
    name: 'Suburban Dawn',
    zoneIndex: 0,
    goalType: 'tile',
    target: 32,
    locksToSpawn: 0,
    label: 'Forge a 32 core',
    flavor: 'First service out of the suburbs.',
  },
  {
    num: 2,
    code: 'STN 02',
    name: 'Bayside Crossing',
    zoneIndex: 0,
    goalType: 'chains',
    target: 2,
    locksToSpawn: 0,
    label: 'Land 2 Slam Chains',
    flavor: 'Leave a 2-cell runway to charge a slam.',
  },
  {
    num: 3,
    code: 'STN 03',
    name: 'Inner West',
    zoneIndex: 0,
    goalType: 'tile',
    target: 64,
    locksToSpawn: 0,
    label: 'Forge a 64 core',
    flavor: 'Picking up pace along the viaduct.',
  },
  {
    num: 4,
    code: 'STN 04',
    name: 'Harbour Viaduct',
    zoneIndex: 1,
    goalType: 'locks',
    target: 2,
    locksToSpawn: 2,
    label: 'Shatter 2 Signal Locks',
    flavor: 'Slam pulses blast straight through locks.',
  },
  {
    num: 5,
    code: 'STN 05',
    name: 'Circular Concourse',
    zoneIndex: 1,
    goalType: 'tile',
    target: 128,
    locksToSpawn: 1,
    label: 'Forge a 128 core',
    flavor: 'Ferry breeze meets express rails.',
  },
  {
    num: 6,
    code: 'STN 06',
    name: 'Central Express',
    zoneIndex: 1,
    goalType: 'chain3',
    target: 1,
    locksToSpawn: 1,
    label: 'Hit an Express ×3 Chain',
    flavor: 'Line up two matching sightlines.',
  },
  {
    num: 7,
    code: 'STN 07',
    name: 'Flinders Junction',
    zoneIndex: 2,
    goalType: 'tile',
    target: 256,
    locksToSpawn: 1,
    label: 'Forge a 256 core',
    flavor: 'Afternoon light across the concourse.',
  },
  {
    num: 8,
    code: 'STN 08',
    name: 'River Loop',
    zoneIndex: 2,
    goalType: 'locks',
    target: 3,
    locksToSpawn: 3,
    label: 'Shatter 3 Signal Locks',
    flavor: 'Clear peak-hour rail congestion.',
  },
  {
    num: 9,
    code: 'STN 09',
    name: 'Sunset Overpass',
    zoneIndex: 2,
    goalType: 'tile',
    target: 512,
    locksToSpawn: 1,
    label: 'Forge a 512 core',
    flavor: 'Golden hour velocity across the bay.',
  },
  {
    num: 10,
    code: 'STN 10',
    name: 'Twilight Tunnel',
    zoneIndex: 3,
    goalType: 'chains',
    target: 4,
    locksToSpawn: 2,
    label: 'Land 4 Slam Chains',
    flavor: 'Subterranean express signals active.',
  },
  {
    num: 11,
    code: 'STN 11',
    name: 'Neon Interchange',
    zoneIndex: 3,
    goalType: 'tile',
    target: 1024,
    locksToSpawn: 1,
    label: 'Forge a 1024 core',
    flavor: 'All lines converging at full speed.',
  },
  {
    num: 12,
    code: 'STN 12',
    name: 'Terminal 2048',
    zoneIndex: 3,
    goalType: 'tile',
    target: 2048,
    locksToSpawn: 2,
    label: 'Forge the 2048 Express',
    flavor: 'Final approach into Grand Terminal.',
  },
];

export const TILE_STYLES = {
  2: { label: 'LOCAL', bg: '#f1f5f9', fg: '#0f172a', rim: '#cbd5e1', glow: 'rgba(148,163,184,0.35)' },
  4: { label: 'METRO', bg: '#fef3c7', fg: '#451a03', rim: '#fcd34d', glow: 'rgba(251,191,36,0.4)' },
  8: { label: 'RAPID', bg: '#fdba74', fg: '#431407', rim: '#fb923c', glow: 'rgba(249,115,22,0.45)' },
  16: { label: 'DIRECT', bg: '#fb7185', fg: '#fff1f2', rim: '#f43f5e', glow: 'rgba(244,63,94,0.5)' },
  32: { label: 'TURBO', bg: '#f43f5e', fg: '#ffffff', rim: '#be123c', glow: 'rgba(244,63,94,0.58)' },
  64: { label: 'BULLET', bg: '#38bdf8', fg: '#082f49', rim: '#0284c7', glow: 'rgba(56,189,248,0.6)' },
  128: { label: 'MAGLEV', bg: '#2dd4bf', fg: '#042f2e', rim: '#0d9488', glow: 'rgba(45,212,191,0.65)' },
  256: { label: 'HYPER', bg: '#a78bfa', fg: '#1e1b4b', rim: '#7c3aed', glow: 'rgba(167,139,250,0.7)', emblem: '/assets/art/emblem_256.png' },
  512: { label: 'APEX', bg: '#e879f9', fg: '#3b0764', rim: '#c026d3', glow: 'rgba(232,121,249,0.75)', emblem: '/assets/art/emblem_512.png' },
  1024: { label: 'NOVA', bg: '#fbbf24', fg: '#1c1917', rim: '#f59e0b', glow: 'rgba(251,191,36,0.85)', emblem: '/assets/art/emblem_1024.png' },
  2048: { label: 'EXPRESS', bg: '#ffffff', fg: '#090d16', rim: '#38bdf8', glow: 'rgba(56,189,248,0.95)', emblem: '/assets/art/emblem_2048.png' },
};

export function getTileStyle(value) {
  if (TILE_STYLES[value]) return TILE_STYLES[value];
  return {
    label: 'PRISM',
    bg: '#111827',
    fg: '#f8fafc',
    rim: '#c084fc',
    glow: 'rgba(192,132,252,0.95)',
    emblem: '/assets/art/emblem_2048.png',
  };
}
