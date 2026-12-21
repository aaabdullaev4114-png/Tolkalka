// Three arenas. Geometry is a list of axis-aligned boxes (shared by physics and rendering).
// Box: centre (x,z), size (w,d), vertical range y0..y1, style key k.

const B = (x, z, w, d, y0, y1, k) => ({ x, z, w, d, y0, y1, k });

function prepare(map) {
  for (const b of map.boxes) {
    b.x0 = b.x - b.w / 2; b.x1 = b.x + b.w / 2;
    b.z0 = b.z - b.d / 2; b.z1 = b.z + b.d / 2;
  }
  for (const p of map.pools) {
    p.x0 = p.x - p.w / 2; p.x1 = p.x + p.w / 2;
    p.z0 = p.z - p.d / 2; p.z1 = p.z + p.d / 2;
  }
  map.spawns = map.spawns.map(([x, z]) => {
    let y = 0;
    for (const b of map.boxes) {
      if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && b.y1 > y) y = b.y1;
    }
    return { x, y, z, ry: Math.atan2(-x, -z) };
  });
  return map;
}

// ---------- MAP 1: CLASSIC ARENA ----------
const classic = prepare({
  id: 'classic',
  physics: { accel: 46, decel: 38, knockDecel: 12, bounce: 0.15 },
  boxes: [
    B(0, 0, 26, 26, -1.4, 0, 'floor'),
    B(0, 0, 8, 8, 0, 0.6, 'plat'),
    B(0, 0, 4, 4, 0.6, 1.2, 'plat2'),
    B(-7, -7, 1.6, 1.6, 0, 2.6, 'pillar'),
    B(7, -7, 1.6, 1.6, 0, 2.6, 'pillar'),
    B(-7, 7, 1.6, 1.6, 0, 2.6, 'pillar'),
    B(7, 7, 1.6, 1.6, 0, 2.6, 'pillar'),
    B(-10, 0, 2, 2, 0, 1.2, 'crate'),
    B(10, 0, 2, 2, 0, 1.2, 'crate'),
    B(0, -10, 2, 2, 0, 1.2, 'crate'),
    B(0, 10, 2, 2, 0, 1.2, 'crate'),
  ],
  pools: [],
  lavaY: null,
  spawns: [[-9.5, -9.5], [9.5, -9.5], [-9.5, 9.5], [9.5, 9.5]],
  bounds: { x: 14, z: 14 },
  camDist: 30,
  theme: {
    deco: 'clouds',
    sky: 0x8fd3ff, fogNear: 60, fogFar: 160,
    hemi: [0xffffff, 0x9ab8e8, 1.7], sun: [0xfff3d6, 2.2],
    styles: {
      floor: { top: ['#7bd88f', '#6ccb82'], side: '#3f9f5f' },
      plat: { top: ['#ffd166', '#ffe08f'], side: '#d9a640' },
      plat2: { top: ['#ff8fab', '#ffa8be'], side: '#d9607f' },
      pillar: { top: ['#b197fc', '#b197fc'], side: '#7e5fd6' },
      crate: { top: ['#ff9f43', '#ffb86b'], side: '#d9741b' },
    },
  },
});

// ---------- MAP 2: LAVA ARENA ----------
const lava = prepare({
  id: 'lava',
  physics: { accel: 46, decel: 38, knockDecel: 12, bounce: 0.1 },
  boxes: [
    B(0, 0, 12, 12, -1.6, 0, 'rock'),
    B(0, 0, 2, 2, 0, 1.4, 'rock2'),
    // bridges
    B(0, -8.5, 2.4, 5, -0.6, 0, 'bridge'),
    B(0, 8.5, 2.4, 5, -0.6, 0, 'bridge'),
    B(-8.5, 0, 5, 2.4, -0.6, 0, 'bridge'),
    B(8.5, 0, 5, 2.4, -0.6, 0, 'bridge'),
    // outer platforms (spawns)
    B(0, -13.5, 6, 5, -1.6, 0, 'rock'),
    B(0, 13.5, 6, 5, -1.6, 0, 'rock'),
    B(-13.5, 0, 5, 6, -1.6, 0, 'rock'),
    B(13.5, 0, 5, 6, -1.6, 0, 'rock'),
    // obsidian blocks on outer platforms
    B(0, -14.2, 1.4, 1.4, 0, 1.0, 'obsidian'),
    B(0, 14.2, 1.4, 1.4, 0, 1.0, 'obsidian'),
    B(-14.2, 0, 1.4, 1.4, 0, 1.0, 'obsidian'),
    B(14.2, 0, 1.4, 1.4, 0, 1.0, 'obsidian'),
    // risky floating stones
    B(-9.5, -9.5, 2.6, 2.6, -0.8, 0.3, 'stone'),
    B(9.5, -9.5, 2.6, 2.6, -0.8, 0.3, 'stone'),
    B(-9.5, 9.5, 2.6, 2.6, -0.8, 0.3, 'stone'),
    B(9.5, 9.5, 2.6, 2.6, -0.8, 0.3, 'stone'),
  ],
  pools: [
    { x: -3.4, z: -3.4, w: 2.8, d: 2.8, y: 0 },
    { x: 3.4, z: -3.4, w: 2.8, d: 2.8, y: 0 },
    { x: -3.4, z: 3.4, w: 2.8, d: 2.8, y: 0 },
    { x: 3.4, z: 3.4, w: 2.8, d: 2.8, y: 0 },
  ],
  lavaY: -0.9,
  spawns: [[0, -12.4], [12.4, 0], [0, 12.4], [-12.4, 0]],
  bounds: { x: 17, z: 17 },
  camDist: 36,
  theme: {
    deco: 'embers',
    sky: 0x3a0d12, fogNear: 40, fogFar: 120,
    hemi: [0xffb27a, 0x601818, 1.5], sun: [0xffc08a, 1.6],
    styles: {
      rock: { top: ['#5a4a58', '#665462'], side: '#33262f' },
      rock2: { top: ['#7a6578', '#7a6578'], side: '#4a3a48' },
      bridge: { top: ['#8a7384', '#967e90'], side: '#4d3a48' },
      obsidian: { top: ['#2a2233', '#2a2233'], side: '#1a1422' },
      stone: { top: ['#a24a4a', '#b45656'], side: '#6a2a2a' },
    },
  },
});

// ---------- MAP 3: ICE ARENA ----------
const ice = prepare({
  id: 'ice',
  physics: { accel: 9, decel: 1.4, knockDecel: 3.2, bounce: 0.45 },
  boxes: [
    B(0, 0, 15, 15, -1.4, 0, 'ice'),
    B(0, -12.4, 8, 5, -1.2, 0, 'ice2'),
    B(0, 12.4, 8, 5, -1.2, 0, 'ice2'),
    B(-12.4, 0, 5, 8, -1.2, 0, 'ice2'),
    B(12.4, 0, 5, 8, -1.2, 0, 'ice2'),
    // snowdrifts
    B(-4, -4, 2.4, 2.4, 0, 1.5, 'snow'),
    B(4, -4, 2.4, 2.4, 0, 1.5, 'snow'),
    B(-4, 4, 2.4, 2.4, 0, 1.5, 'snow'),
    B(4, 4, 2.4, 2.4, 0, 1.5, 'snow'),
    // low bouncy ice walls (plus shape)
    B(0, 0, 6, 0.9, 0, 1.3, 'wall'),
    B(0, 0, 0.9, 6, 0, 1.3, 'wall'),
  ],
  pools: [],
  lavaY: null,
  spawns: [[-6, -6], [6, -6], [-6, 6], [6, 6]],
  bounds: { x: 15.5, z: 15.5 },
  camDist: 32,
  theme: {
    deco: 'snow',
    sky: 0xbfe9ff, fogNear: 50, fogFar: 150,
    hemi: [0xffffff, 0xa8d4f0, 1.8], sun: [0xeaf6ff, 2.0],
    styles: {
      ice: { top: ['#b6e8ff', '#cdf0ff'], side: '#78c2e8' },
      ice2: { top: ['#a3dcff', '#bfeaff'], side: '#6ab4de' },
      snow: { top: ['#ffffff', '#f1f8ff'], side: '#cfe3f0' },
      wall: { top: ['#7cc8f2', '#93d4f7'], side: '#4f9fcf' },
    },
  },
});

export const MAPS = { classic, lava, ice };
export const MAP_IDS = ['classic', 'lava', 'ice'];
