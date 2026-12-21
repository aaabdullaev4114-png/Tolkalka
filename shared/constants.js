// Constants shared by the Node server and the browser client.
// Everything that affects physics MUST live here so both sides stay deterministic.

export const DT = 1 / 60;            // fixed simulation step (seconds)
export const SNAPSHOT_EVERY = 2;     // broadcast a snapshot every N ticks (30 Hz)

// --- player body ---
export const R = 0.45;               // radius
export const H = 1.6;                // height

// --- movement ---
export const GRAVITY = -28;
export const JUMP_V = 10.2;
export const MAX_SPEED = 7.2;
export const AIR_CTRL = 0.55;
export const COYOTE = 0.09;
export const STEP_UP = 0.3;          // free step-up height
export const EDGE = 0.18;            // how far the body centre may hang over an edge

// --- dash / push ---
export const DASH_TIME = 0.2;
export const DASH_SPEED = 17;
export const DASH_COOLDOWN = 1.1;
export const PUSH_COOLDOWN = 0.7;
export const PUSH_RANGE = 2.1;
export const PUSH_CONE = 0.25;       // min dot(facing, toTarget)
export const PUSH_FORCE = 10.5;
export const DASH_FORCE = 13;
export const KNOCK_UP = 4.2;

// --- rules ---
export const DEATH_Y = -9;
export const RESPAWN_DELAY = 2.0;
export const INVULN_TIME = 2.0;
export const ROUND_TIME = 150;       // seconds (2.5 min)
export const COUNTDOWN_TIME = 3;
export const AUTO_START = 12;       // quick-play rooms: seconds before auto start once 2+ players are present
export const AUTO_START_FULL = 5;  // ... when the room is full
export const LAST_HIT_WINDOW = 4;    // seconds in which a knock-off is credited
export const MAX_PLAYERS = 4;
export const MIN_PLAYERS = 2;
export const NAME_MAX = 14;

export const COLORS = [
  { hex: 0xff4d6d, css: '#ff4d6d' },
  { hex: 0x4dabf7, css: '#4dabf7' },
  { hex: 0x51cf66, css: '#51cf66' },
  { hex: 0xffd43b, css: '#ffd43b' },
];

// input flag bits (network format)
export const F_JUMP = 1;
export const F_DASH = 2;
export const F_PUSH = 4;

export const BOT_WAIT = 6;    // quick play: seconds alone in a public lobby before bots join
export const BOT_TOTAL = 3;   // ... players in the room after bots join (1 human + 2 bots)
