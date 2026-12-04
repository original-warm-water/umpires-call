// render.js — what the umpire sees: standing just behind the bowler's stumps,
// looking down the pitch at the batter, with the ball travelling at real speed.
//
// Big idea 1: we think in REAL-WORLD METRES in 3D, and only turn that into
// screen pixels at the very last moment, when drawing.
//
//   x = sideways   (0 = middle stump, negative = left of screen, positive = right)
//   y = height     (0 = the ground)
//   z = down the pitch (0 = bowler's stumps, 20.12 = batter's stumps)
//
// Big idea 2: perspective. Things further away look smaller:
//   screen position = real position / distance from the eye
//
// Big idea 3: real time. The ball's position comes from the real number of
// seconds since release, so 140 km/h takes exactly as long as in a real match.
//
// Big idea 4: the stadium never moves, so we paint it ONCE per delivery onto a
// hidden "background" canvas. Each frame we just copy that picture and draw the
// ball on top. Much faster than redrawing thousands of crowd dots 60 times a second.

// ---------- 1. Real-world sizes, in metres ----------
const PITCH_LENGTH = 20.12;      // stumps to stumps
const PITCH_HALF_WIDTH = 1.52;   // the pitch is 3.05 m wide
const CREASE_GAP = 1.22;         // popping crease is 1.22 m in front of the stumps
const STUMP_HEIGHT = 0.711;      // 28 inches
const STUMP_THICKNESS = 0.0381;  // 1.5 inches, the maximum allowed
// The whole wicket is 22.86 cm (9 inches) wide from outside edge to outside edge,
// so the centres of the outer stumps are (22.86 - 3.81) / 2 = 9.525 cm from the middle one
const STUMP_SPACING = 0.09525;
const BALL_RADIUS = 0.036;       // a cricket ball is about 7.2 cm across
const GRAVITY = 9.81;            // metres per second per second, pulling down

// ---------- 2. The camera = the umpire's eyes ----------
// Where a real umpire stands: in line with the stumps, 3–4 m behind them
// (Cricket NSW umpiring guidelines), eyes about 1.7 m up. Because the camera is
// at the real position and we use true perspective (no zoom, no stretching),
// every object has the same size RELATIVE to everything else as the umpire sees:
// the far stumps look exactly this much smaller than the near ones.
const CAMERA = { x: 0, y: 1.7, z: -3.5 };
// The umpire looks slightly down the pitch. The field of view is the smallest
// angle that still fits the whole near stumps (bottom) and floodlights (top),
// so the stumps are drawn as big as possible.
const TILT = 6;                  // degrees looking down
const FIELD_OF_VIEW = 46;        // degrees from the top of the canvas to the bottom

// ---------- 2b. The sun ----------
// Afternoon sun, 45° above the horizon, behind the umpire's left shoulder.
// Every shadow in the scene uses these numbers, so they all agree.
//   dx, dz: which way shadows point along the ground (a direction 1 m long):
//           away from the sun, so forwards and to the right
//   length: how long a shadow is per metre of height = 1 / tan(45°) = 1
const SUN = { dx: 0.5, dz: 0.866, length: 1 / Math.tan(45 * Math.PI / 180) };

// Where does the shadow of a point at height y land on the ground?
function shadowOf(x, y, z) {
  return project(x + SUN.dx * SUN.length * y, 0, z + SUN.dz * SUN.length * y);
}

// ---------- 3. Random numbers ----------
// For each delivery we want different random numbers every time: Math.random().
function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}
function chance(probability) {
  return Math.random() < probability;
}

// For the SCENERY (crowd, clouds, pitch texture) we want the SAME "random" picture
// every time, or the crowd would reshuffle on every ball. A seeded generator does
// that: same seed in → same sequence of numbers out. (Day 5 will use this same
// trick with today's date as the seed, so everyone gets the same 5 balls.)
// This one is a well-known tiny generator called mulberry32. You don't need to
// understand the bit-twiddling: it just scrambles a number into a new one.
function makeRandom(seed) {
  return function () {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;   // a number from 0 to 1
  };
}
let sceneryRandom = makeRandom(1);
function sceneryBetween(min, max) {
  return min + sceneryRandom() * (max - min);
}
function sceneryPick(list) {
  return list[Math.floor(sceneryRandom() * list.length)];
}

// ---------- 4. Canvases ----------
const canvas = document.getElementById("pitch");
const ctx = canvas.getContext("2d");
const info = document.getElementById("info");

// The hidden background canvas (never added to the page)
const bgCanvas = document.createElement("canvas");
const bgCtx = bgCanvas.getContext("2d");

// "pen" is whichever canvas we're currently drawing on. All the drawing
// helpers below use it, so the same code can paint the background or the screen.
let pen = ctx;

let width = 0, height = 0;   // canvas size in CSS pixels
let focal = 0;               // pixels per metre at 1 metre away
let horizonY = 0;            // the screen row where the far-away ground meets the sky
// Math.sin / cos / tan work in RADIANS, not degrees: radians = degrees * PI / 180
const tiltSin = Math.sin(TILT * Math.PI / 180);
const tiltCos = Math.cos(TILT * Math.PI / 180);

function resize() {
  width = canvas.clientWidth;
  height = width * 1.1;      // a bit taller than wide, like a phone screen
  canvas.style.height = height + "px";

  // Draw at the phone's real pixel density so it's sharp, not blurry
  const dpr = window.devicePixelRatio || 1;
  for (const [c, context] of [[canvas, ctx], [bgCanvas, bgCtx]]) {
    c.width = width * dpr;
    c.height = height * dpr;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const halfAngle = (FIELD_OF_VIEW / 2) * Math.PI / 180;
  focal = (height / 2) / Math.tan(halfAngle);
  horizonY = height / 2 - focal * (tiltSin / tiltCos);
}

// ---------- 5. 3D → 2D, and shape helpers ----------
// Turn a 3D point (metres) into a 2D screen point (pixels).
// "size" = how many pixels one metre is at that distance.
function project(x, y, z) {
  const dx = x - CAMERA.x;
  const dy = y - CAMERA.y;
  const dz = z - CAMERA.z;
  // Looking down by TILT degrees = rotating the world up by TILT degrees
  // (the 2D rotation formula from maths class, applied to dz and dy).
  const depth = dz * tiltCos - dy * tiltSin;   // distance straight ahead of the eyes
  const up = dy * tiltCos + dz * tiltSin;      // how far above the centre of our view
  const size = focal / depth;                  // far away → small, close → big
  return {
    sx: width / 2 + dx * size,
    sy: height / 2 - up * size,   // minus: screen y grows DOWNWARDS
    size: size,
    depth: depth,
  };
}

// Fill a shape whose corners are already projected screen points.
function fillShape(points, colour) {
  // A corner behind (or right next to) the eyes breaks the perspective maths,
  // so skip that shape. It's out of view anyway.
  if (points.some(p => p.depth < 1)) return;
  pen.fillStyle = colour;
  pen.beginPath();
  pen.moveTo(points[0].sx, points[0].sy);
  for (const p of points) pen.lineTo(p.sx, p.sy);
  pen.closePath();
  pen.fill();
}

// A flat rectangle lying on the ground (y = 0)
function groundQuad(x1, z1, x2, z2, colour) {
  fillShape([project(x1, 0, z1), project(x2, 0, z1),
             project(x2, 0, z2), project(x1, 0, z2)], colour);
}

// A flat oval lying on the ground (for footmarks and pitch texture)
function groundOval(x, z, rx, rz, colour) {
  const c = project(x, 0, z);
  if (c.depth < 1) return;
  const ry = Math.abs(project(x, 0, z + rz).sy - c.sy);   // squashed by perspective
  pen.fillStyle = colour;
  pen.beginPath();
  pen.ellipse(c.sx, c.sy, Math.max(rx * c.size, 0.4), Math.max(ry, 0.3), 0, 0, Math.PI * 2);
  pen.fill();
}

// An upright rectangle facing the umpire (all at one z), like a wall or a body
function wallRect(x1, x2, y1, y2, z, colour) {
  fillShape([project(x1, y1, z), project(x2, y1, z),
             project(x2, y2, z), project(x1, y2, z)], colour);
}

// A round blob (a head, a glove) centred on a 3D point
function blob(x, y, z, r, colour) {
  const p = project(x, y, z);
  if (p.depth < 1) return;
  pen.fillStyle = colour;
  pen.beginPath();
  pen.arc(p.sx, p.sy, Math.max(r * p.size, 0.6), 0, Math.PI * 2);
  pen.fill();
}

// The stadium is a circle around the middle of the pitch. A point on it is given
// by a radius r, an angle (0° = straight behind the batter) and a height y.
const GROUND_CENTRE_Z = PITCH_LENGTH / 2;
function ringPoint(r, y, angleDeg) {
  const a = angleDeg * Math.PI / 180;
  return project(r * Math.sin(a), y, GROUND_CENTRE_Z + r * Math.cos(a));
}

// A piece of the circle between two angles, from (r1, y1) to (r2, y2).
// Same r twice = an upright wall; same y twice = flat on the ground;
// both different = a sloping tier of seats.
function ringQuad(r1, y1, r2, y2, a1, a2, colour) {
  fillShape([ringPoint(r1, y1, a1), ringPoint(r1, y1, a2),
             ringPoint(r2, y2, a2), ringPoint(r2, y2, a1)], colour);
}

// ---------- 6. Sky ----------
function drawSky() {
  // A real daytime sky is deep blue overhead and pale and hazy near the horizon
  const sky = pen.createLinearGradient(0, 0, 0, horizonY);
  sky.addColorStop(0, "#2f6fc4");
  sky.addColorStop(0.5, "#5f9ce0");
  sky.addColorStop(0.85, "#a9cbee");
  sky.addColorStop(1, "#dbe7f1");
  pen.fillStyle = sky;
  pen.fillRect(0, 0, width, horizonY + 1);

  // Scattered fair-weather clouds. Each cloud is a row of soft puffs:
  // bright white on top, slightly grey and flatter underneath (the sun is above).
  // Clouds lower in the sky are further away, so they're drawn smaller and flatter.
  for (let c = 0; c < 8; c++) {
    const cy = sceneryBetween(0.0, 0.16) * height;
    const far = cy / (0.16 * height);                 // 0 = high up, 1 = near the horizon
    const scale = (1 - 0.6 * far) * sceneryBetween(0.6, 1.2);
    const cx = sceneryBetween(-0.1, 1.1) * width;
    const puffs = 4 + Math.floor(sceneryRandom() * 6);
    for (let p = 0; p < puffs; p++) {
      const px = cx + (p - puffs / 2) * 0.03 * width * scale + sceneryBetween(-0.01, 0.01) * width;
      const r = sceneryBetween(0.025, 0.05) * width * scale;
      const py = cy - Math.sin((p / (puffs - 1 || 1)) * Math.PI) * r * 0.6;   // domed top
      // Grey-ish underside
      const under = pen.createRadialGradient(px, py + r * 0.35, 0, px, py + r * 0.35, r);
      under.addColorStop(0, "rgba(205, 215, 228, 0.55)");
      under.addColorStop(1, "rgba(205, 215, 228, 0)");
      pen.fillStyle = under;
      pen.fillRect(px - r, py - r * 0.65, r * 2, r * 2);
      // Bright sunlit top
      const top = pen.createRadialGradient(px, py, 0, px, py, r);
      top.addColorStop(0, "rgba(255, 255, 255, 0.85)");
      top.addColorStop(0.6, "rgba(255, 255, 255, 0.5)");
      top.addColorStop(1, "rgba(255, 255, 255, 0)");
      pen.fillStyle = top;
      pen.fillRect(px - r, py - r, r * 2, r * 2);
    }
  }
}

// ---------- 7. Grass ----------
function drawGrass() {
  pen.fillStyle = "#4b8534";
  pen.fillRect(0, horizonY, width, height - horizonY);
  // Mowing stripes run the same way as the pitch. Perspective makes these
  // parallel stripes look like they meet far away, like rail tracks.
  for (let x = -150; x < 150; x += 14) {
    groundQuad(x, -2, x + 7, 250, "#58943d");
  }
}

// Haze: far-away grass looks paler, because you see it through more air
function drawHaze() {
  const haze = pen.createLinearGradient(0, horizonY, 0, horizonY + height * 0.12);
  haze.addColorStop(0, "rgba(200, 215, 205, 0.45)");
  haze.addColorStop(1, "rgba(200, 215, 205, 0)");
  pen.fillStyle = haze;
  pen.fillRect(0, horizonY, width, height * 0.12);
}

// ---------- 8. The stadium ----------
const BOUNDARY_R = 72;            // advertising boards along the boundary
const ROPE_R = 67;                // boundary rope, a few metres inside the boards
const SEAT_COLOUR = "#38597d";    // one colour for every seat, like most grounds
// Fans in team shirts: blues, yellows, greens, oranges, reds, whites
const JERSEYS = ["#1f4fb4", "#2a6be0", "#f2c418", "#ffd84a", "#1d8a3a", "#0f6b2e",
  "#ff7a1a", "#d6302b", "#f4f4f4", "#ffffff", "#e64a8c", "#7b2fbf", "#12233f", "#9fd3f5"];
const SKINS = ["#f1cfb4", "#e0b899", "#c68e65", "#a86f48", "#7a4a2e"];
const HATS = ["#f6f1e3", "#e9dcc0", "#ffffff", "#f2c418", "#1f4fb4", "#d6302b"];

// Each stand slice faces the middle of the ground. Is it facing the sun, or is the
// sun behind it? "k" is how far a shadow moves OUTWARDS (away from the field) per
// metre it falls. Positive = sun in front of the stand; negative = sun behind it.
function shadowOutwards(angleDeg) {
  const a = angleDeg * Math.PI / 180;
  return SUN.dx * Math.sin(a) + SUN.dz * Math.cos(a);
}

// One spectator: shirt, head, and sometimes a sun hat. They're ~100 m away,
// so each one is only a few pixels, but together they make a crowd.
function spectator(p) {
  const w = 0.44 * p.size, body = 0.42 * p.size, head = 0.11 * p.size;
  pen.fillStyle = sceneryPick(JERSEYS);
  pen.fillRect(p.sx - w / 2, p.sy - body, w, body);
  const hy = p.sy - body - head * 0.9;
  pen.fillStyle = sceneryPick(SKINS);
  pen.fillRect(p.sx - head, hy - head, head * 2, head * 2);
  if (sceneryRandom() < 0.35) {
    pen.fillStyle = sceneryPick(HATS);
    pen.fillRect(p.sx - head * 1.7, hy - head * 0.5, head * 3.4, head * 0.5);   // brim
    pen.fillRect(p.sx - head, hy - head * 1.3, head * 2, head * 0.9);           // crown
  }
}

// A tier of seats: a sloping strip, darker row edges, and a packed crowd
function seatTier(r1, y1, r2, y2, a1, a2, rows, howFull) {
  ringQuad(r1, y1, r2, y2, a1, a2, SEAT_COLOUR);
  for (let i = 0; i < rows; i++) {
    const f = i / rows;
    const r = r1 + (r2 - r1) * f;
    const y = y1 + (y2 - y1) * f;
    ringQuad(r, y, r + 0.3, y + 0.2, a1, a2, "rgba(0, 0, 0, 0.3)");   // concrete step edge

    const mid = (i + 0.5) / rows;
    const rowR = r1 + (r2 - r1) * mid;
    const rowY = y1 + (y2 - y1) * mid;
    const seats = 9;
    for (let k = 0; k < seats; k++) {
      const filled = sceneryRandom() < howFull;
      const angle = a1 + (k + sceneryBetween(0.3, 0.7)) * (a2 - a1) / seats;
      const p = ringPoint(rowR, rowY, angle);
      if (filled && p.depth > 1) spectator(p);
      else sceneryRandom(), sceneryRandom(), sceneryRandom();   // keep the sequence the same
    }
  }
}

// Where on a sloping tier does the roof's shadow start? Everything beyond it is shaded.
// We trace a sunbeam that just grazes the roof edge (at radius 88, height 17) down
// until it hits the tier, whose surface is y = y1 + slope * (r - r1).
function shadeStart(k, r1, y1, r2, y2) {
  const slope = (y2 - y1) / (r2 - r1);
  // beam: r = 88 + k * (17 - y)  →  solve together with the tier's line
  const r = (88 + k * (17 - y1 + slope * r1)) / (1 + k * slope);
  return Math.min(Math.max(r, r1), r2);
}

// One 3° slice of the stands, drawn back-to-front so near parts cover far ones
function drawStandSlice(a1, a2) {
  const k = shadowOutwards(a1 + 1.5) * SUN.length;
  const backlit = k <= 0;                       // sun behind the stand: its face is in shade
  const SHADE = "rgba(10, 18, 36, 0.55)";
  const SUNLIT = "rgba(255, 236, 190, 0.10)";   // warm afternoon light

  ringQuad(103, 13, 103, 15.5, a1, a2, "#7d848c");     // back wall
  seatTier(92, 7.5, 102, 13, a1, a2, 5, 0.9);          // upper tier
  // Roof shadow across the upper seats: sharp-edged, darker where the sun is lower
  if (backlit) {
    ringQuad(92, 7.5, 102, 13, a1, a2, SHADE);
  } else {
    const rs = shadeStart(k, 92, 7.5, 102, 13);
    const ys = 7.5 + (13 - 7.5) * (rs - 92) / 10;
    ringQuad(92, 7.5, rs, ys, a1, a2, SUNLIT);         // front rows still in the sun
    ringQuad(rs, ys, 102, 13, a1, a2, SHADE);
  }
  ringQuad(88, 16, 104, 15.5, a1, a2, "#555c65");      // underside of the roof
  ringQuad(88, 16, 104, 15.5, a1, a1 + 0.3, "#3f454d"); // a steel roof beam
  ringQuad(88, 16, 88, 17, a1, a2, "#e6e8eb");         // white front edge (fascia)
  ringQuad(92, 6, 92, 7.5, a1, a2, "#c3c8ce");         // concrete between tiers
  ringQuad(92, 6.3, 92, 7.2, a1, a2, "#2b3846");       // glass of the hospitality boxes
  for (let m = a1; m < a2 - 0.1; m += 1) {
    ringQuad(92, 6.3, 92, 7.2, m, m + 0.1, "#8c959e"); // window frames
  }
  seatTier(80, 1.2, 92, 6, a1, a2, 6, 0.93);           // lower tier
  ringQuad(80, 1.2, 92, 6, a1, a2, backlit ? SHADE : SUNLIT);
  ringQuad(80, 0, 80, 1.2, a1, a2, backlit ? "#8f959c" : "#c4c9cf");   // front wall

  // Aisles: concrete stairs cutting up through the seats every 12°
  if (Math.round(a1) % 12 === 0) {
    const s1 = a1 + 0.4, s2 = a1 + 1.0;
    const stairs = backlit ? "#7c838b" : "#a7adb4";
    ringQuad(80, 1.2, 92, 6, s1, s2, stairs);
    ringQuad(92, 7.5, 102, 13, s1, s2, stairs);
    for (let i = 1; i < 10; i++) {
      const f = i / 10;
      ringQuad(80 + 12 * f, 1.2 + 4.8 * f, 80.2 + 12 * f, 1.25 + 4.8 * f, s1, s2, "rgba(0,0,0,0.25)");
    }
  }

  // Advertising boards: dark panels, alternating slightly every 4°
  const board = Math.floor(a1 / 4) % 2 === 0 ? "#15233d" : "#1f3357";
  ringQuad(BOUNDARY_R, 0, BOUNDARY_R, 1, a1, a2, board);
  ringQuad(BOUNDARY_R, 0.9, BOUNDARY_R, 1, a1, a2, "#d9dde3");     // thin top edge
  ringQuad(ROPE_R, 0.02, ROPE_R + 0.35, 0.02, a1, a2, "#e9eef5");  // boundary rope
}

// Shadows the stands throw onto the outfield (where the sun is behind them).
// Each slice's roof edge, 17 m up, lands on the ground SUN.dx*17, SUN.dz*17 away.
function drawStandShadows() {
  for (let a = -180; a < 180; a += 3) {
    const corners = [];
    for (const ang of [a, a + 3.05]) {
      const t = ang * Math.PI / 180;
      corners.push({ x: 80 * Math.sin(t), z: GROUND_CENTRE_Z + 80 * Math.cos(t) });
    }
    const roof = corners.map(c => ({
      x: c.x * 88 / 80 + SUN.dx * SUN.length * 17,
      z: GROUND_CENTRE_Z + (c.z - GROUND_CENTRE_Z) * 88 / 80 + SUN.dz * SUN.length * 17,
    }));
    fillShape([project(corners[0].x, 0, corners[0].z), project(corners[1].x, 0, corners[1].z),
               project(roof[1].x, 0, roof[1].z), project(roof[0].x, 0, roof[0].z)],
              "rgba(12, 35, 12, 0.32)");
  }
  // The sightscreen's shadow too
  const z = GROUND_CENTRE_Z + BOUNDARY_R - 1, h = 7.3;
  const sx = SUN.dx * SUN.length * h, sz = SUN.dz * SUN.length * h;
  fillShape([project(-9.3, 0, z), project(9.3, 0, z),
             project(9.3 + sx, 0, z + sz), project(-9.3 + sx, 0, z + sz)], "rgba(12, 35, 12, 0.32)");
}

function drawStands() {
  const slices = [];
  for (let a = -180; a < 180; a += 3) slices.push(a);
  // Painter's algorithm: farthest slices first, nearest last.
  // sort() takes a compare function: (p, q) => positive means q comes first.
  const distance = a => ringPoint(90, 0, a + 1.5).depth;
  slices.sort((p, q) => distance(q) - distance(p));
  for (const a of slices) drawStandSlice(a, a + 3.05);   // tiny overlap: no gaps
}

// The big white screen behind the batter, so they can see the red ball
function drawSightscreen() {
  const z = GROUND_CENTRE_Z + BOUNDARY_R - 1;
  wallRect(-9.3, 9.3, 0, 7.3, z, "#9aa1a9");    // grey frame
  wallRect(-9, 9, 0.3, 7, z, "#f4f4f1");        // white screen
}

// Floodlight towers, like at big cricket grounds: a tall tapered steel mast and,
// on top, a big frame of lamps TILTED forwards so they point down at the pitch.
// It's daytime, so the lights are OFF: the lamp glass is just dull grey.
// They are 200 m away, so colours are a little pale and bluish (seen through air).
function drawFloodlight(angleDeg) {
  const r = 200;
  const a = angleDeg * Math.PI / 180;
  const x = r * Math.sin(a);
  const z = GROUND_CENTRE_Z + r * Math.cos(a);

  const HEAD_BOTTOM = 49, HEAD_TOP = 60;     // metres above the ground: a 60 m pylon
  const HALF_WIDTH = 11;
  const TILT_BACK = 3;     // the top of the head leans 3 m further away than the bottom

  // A point on the (tilted) lamp panel: u from -1 (left) to 1 (right), v from 0 (bottom) to 1 (top)
  const panel = (u, v) => project(x + u * HALF_WIDTH, HEAD_BOTTOM + v * (HEAD_TOP - HEAD_BOTTOM),
                                  z + v * TILT_BACK);

  // Mast: a steel tube, wider at the base. Shaded darker on one side so it looks round.
  const base = project(x, 0, z + 1.5);
  const mastShade = pen.createLinearGradient(base.sx - 2.2 * base.size, 0, base.sx + 2.2 * base.size, 0);
  mastShade.addColorStop(0, "#8c949c");
  mastShade.addColorStop(0.45, "#bcc3ca");
  mastShade.addColorStop(1, "#7e868f");
  fillShape([project(x - 1.3, 0, z + 1.5), project(x + 1.3, 0, z + 1.5),
             project(x + 0.6, HEAD_BOTTOM - 2, z + 1.5), project(x - 0.6, HEAD_BOTTOM - 2, z + 1.5)], mastShade);

  // Support struts from the top of the mast out to the bottom corners of the head
  pen.strokeStyle = "#7d858e";
  pen.lineWidth = Math.max(0.35 * base.size, 0.8);
  const mastTop = project(x, HEAD_BOTTOM - 6, z + 1.5);
  for (const u of [-0.85, 0.85]) {
    const corner = panel(u, 0);
    pen.beginPath();
    pen.moveTo(mastTop.sx, mastTop.sy);
    pen.lineTo(corner.sx, corner.sy);
    pen.stroke();
  }

  // Back frame of the head
  fillShape([panel(-1, 0), panel(1, 0), panel(1, 1), panel(-1, 1)], "#3b4249");

  // Rows of lamps. Each one is a round reflector in a dark housing.
  // Rows are staggered (every other row shifted half a lamp), like real heads.
  const rows = 6, cols = 11;
  for (let row = 0; row < rows; row++) {
    const v = (row + 0.5) / rows;
    // A thin horizontal bar each row of lamps is bolted to
    const barL = panel(-0.97, v), barR = panel(0.97, v);
    pen.strokeStyle = "#5c646d";
    pen.lineWidth = Math.max(0.25 * barL.size, 0.5);
    pen.beginPath();
    pen.moveTo(barL.sx, barL.sy);
    pen.lineTo(barR.sx, barR.sy);
    pen.stroke();

    const shift = row % 2 === 0 ? 0 : 0.5;
    for (let col = 0; col < cols - (row % 2); col++) {
      const u = -1 + (col + 0.5 + shift) * (2 / cols);
      const p = panel(u, v);
      const housing = Math.max(0.78 * p.size, 1.2);
      pen.fillStyle = "#2a3036";
      pen.beginPath();
      pen.arc(p.sx, p.sy, housing, 0, Math.PI * 2);
      pen.fill();
      pen.fillStyle = "#aab3bc";        // unlit glass, reflecting a little sky
      pen.beginPath();
      pen.arc(p.sx, p.sy, housing * 0.72, 0, Math.PI * 2);
      pen.fill();
    }
  }

  // The frame's outer edge, and a maintenance walkway (catwalk) underneath
  pen.strokeStyle = "#6f7780";
  pen.lineWidth = Math.max(0.3 * base.size, 0.7);
  const corners = [panel(-1, 0), panel(1, 0), panel(1, 1), panel(-1, 1)];
  pen.beginPath();
  pen.moveTo(corners[0].sx, corners[0].sy);
  for (const c of corners) pen.lineTo(c.sx, c.sy);
  pen.closePath();
  pen.stroke();
  wallRect(x - HALF_WIDTH - 0.5, x + HALF_WIDTH + 0.5, HEAD_BOTTOM - 1.4, HEAD_BOTTOM - 1.0, z - 0.8, "#59616a");
  const railL = project(x - HALF_WIDTH - 0.5, HEAD_BOTTOM - 0.2, z - 0.8);
  const railR = project(x + HALF_WIDTH + 0.5, HEAD_BOTTOM - 0.2, z - 0.8);
  pen.strokeStyle = "#6f7780";
  pen.lineWidth = Math.max(0.12 * railL.size, 0.5);
  pen.beginPath();
  pen.moveTo(railL.sx, railL.sy);
  pen.lineTo(railR.sx, railR.sy);
  pen.stroke();
}

// ---------- 9. The ground: textures for the pitch and the grass around it ----------
// Instead of drawing shapes (which looked like circles and blobs), we paint a
// top-down "photo" of the pitch and the grass, pixel by pixel, ONCE when the page
// loads. Then we lay that photo onto the ground in perspective (see drawGroundTexture).

// Smooth random noise. Imagine a grid of random numbers, one every "cell" metres.
// Between grid points we blend smoothly, so we get soft, natural-looking patches
// with no hard edges and no circles: the same trick games use for terrain.
function hash(ix, iz, seed) {
  // Scrambles two whole numbers into a "random" 0..1 that is always the same for them
  let h = (ix * 374761393 + iz * 668265263 + seed * 144665) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}
function noise(x, z, cell, seed) {
  const gx = x / cell, gz = z / cell;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  let fx = gx - ix, fz = gz - iz;
  fx = fx * fx * (3 - 2 * fx);            // "smoothstep": eases the blend
  fz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
// 0 below a, 1 above b, a smooth ramp in between
function smoothstep(a, b, v) {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}
// 1 between b and c, fading out to 0 at a and d
function band(v, a, b, c, d) {
  return smoothstep(a, b, v) * (1 - smoothstep(c, d, v));
}

// How worn is the pitch at (x, z)? 0 = untouched, 1 = heavily scuffed.
// Only the batter's end: near the umpire, perspective turned the scuffs into big
// blotchy spots. At the far end they're small and read as natural wear.
function wearAt(x, z) {
  const u = PITCH_LENGTH - z;               // metres from the batter's stumps
  const ax = Math.abs(x);
  const footmarks = band(u, 0.5, 1.0, 3.0, 4.0) * band(ax, 0.05, 0.3, 1.0, 1.35);
  const crease = band(u, 0.6, 0.9, 1.6, 2.1) * band(ax, -1, 0, 0.35, 0.7);
  return Math.max(footmarks * 0.9, crease);
}

// Metres → texture pixels. Both textures are maps seen from above.
const PITCH_TEX = { x1: -PITCH_HALF_WIDTH, x2: PITCH_HALF_WIDTH, z1: -2.5, z2: PITCH_LENGTH + 2.5, res: 100 };
const GRASS_TEX = { x1: -16, x2: 16, z1: -5, z2: 36, res: 28 };

function makePitchTexture() {
  const T = PITCH_TEX;
  const w = Math.round((T.x2 - T.x1) * T.res);
  const h = Math.round((T.z2 - T.z1) * T.res);
  const tex = document.createElement("canvas");
  tex.width = w;
  tex.height = h;
  const t = tex.getContext("2d");
  const img = t.createImageData(w, h);
  const px = img.data;       // 4 numbers per pixel: red, green, blue, alpha (0–255)

  for (let row = 0; row < h; row++) {
    const z = T.z1 + (row + 0.5) / T.res;
    for (let col = 0; col < w; col++) {
      const x = T.x1 + (col + 0.5) / T.res;
      const coarse = noise(x, z, 0.8, 1);     // big, soft patches
      const medium = noise(x, z, 0.12, 2);    // smaller blotches
      const grain = sceneryRandom();          // per-pixel grit

      // Dry rolled clay: pale straw-brown
      let r = 200, g = 183, b = 140;

      // A little dried grass left on the surface, more towards the edges
      const edge = smoothstep(1.0, 1.5, Math.abs(x));
      const grass = (0.08 + 0.5 * edge * medium + 0.1 * coarse) * 0.6;
      r += (140 - r) * grass;
      g += (148 - g) * grass;
      b += (92 - b) * grass;

      // Wear: roughed-up, darker clay. The noise breaks it into irregular scuffs.
      const wear = wearAt(x, z) * smoothstep(0.3, 0.75, medium + (grain - 0.5) * 0.35);
      r -= wear * 38;
      g -= wear * 36;
      b -= wear * 28;

      // Brightness variation: patchy, plus fine grit (rougher where it's worn)
      const light = (coarse - 0.5) * 12 + (medium - 0.5) * 9 + (grain - 0.5) * (12 + wear * 22);
      const i = (row * w + col) * 4;
      px[i] = r + light;
      px[i + 1] = g + light;
      px[i + 2] = b + light * 0.9;
      px[i + 3] = 255;
    }
  }
  t.putImageData(img, 0, 0);

  // Helper: metres → pixel position on this texture
  const toPx = (x, z) => [(x - T.x1) * T.res, (z - T.z1) * T.res];

  // Hairline cracks where the clay has dried: wandering lines that sometimes fork
  t.lineWidth = 1;
  for (let i = 0; i < 70; i++) {
    let x = sceneryBetween(-1.1, 1.1);
    let z = sceneryBetween(4, PITCH_LENGTH - 4);
    let angle = sceneryBetween(0, Math.PI * 2);
    t.strokeStyle = "rgba(85, 66, 44, " + sceneryBetween(0.25, 0.5) + ")";
    t.beginPath();
    t.moveTo(...toPx(x, z));               // "..." spreads [a, b] into two arguments
    const steps = 6 + Math.floor(sceneryRandom() * 10);
    for (let s = 0; s < steps; s++) {
      angle += sceneryBetween(-0.7, 0.7);
      const len = sceneryBetween(0.02, 0.06);
      x += Math.cos(angle) * len;
      z += Math.sin(angle) * len;
      t.lineTo(...toPx(x, z));
    }
    t.stroke();
  }

  // Scattered debris: grass clippings, dry straw and crumbs of clay.
  // Tiny short flecks, more of them near the worn ends.
  const debris = ["rgba(96, 128, 58, 0.7)", "rgba(185, 172, 115, 0.7)", "rgba(120, 92, 62, 0.6)"];
  for (let i = 0; i < 1600; i++) {
    const nearEnd = sceneryRandom() < 0.6;
    const x = sceneryBetween(-1.45, 1.45);
    const z = nearEnd
      ? (sceneryRandom() < 0.5 ? sceneryBetween(0, 4) : sceneryBetween(PITCH_LENGTH - 4, PITCH_LENGTH))
      : sceneryBetween(-2, PITCH_LENGTH + 2);
    const [cx, cz] = toPx(x, z);
    const a = sceneryBetween(0, Math.PI * 2);
    const len = sceneryBetween(1, 4);
    t.strokeStyle = sceneryPick(debris);
    t.beginPath();
    t.moveTo(cx, cz);
    t.lineTo(cx + Math.cos(a) * len, cz + Math.sin(a) * len);
    t.stroke();
  }
  return tex;
}

function makeGrassTexture() {
  const T = GRASS_TEX;
  const w = Math.round((T.x2 - T.x1) * T.res);
  const h = Math.round((T.z2 - T.z1) * T.res);
  const tex = document.createElement("canvas");
  tex.width = w;
  tex.height = h;
  const t = tex.getContext("2d");
  const img = t.createImageData(w, h);
  const px = img.data;

  for (let row = 0; row < h; row++) {
    const z = T.z1 + (row + 0.5) / T.res;
    for (let col = 0; col < w; col++) {
      const x = T.x1 + (col + 0.5) / T.res;
      // Mowing stripes, 7 m wide, matching the outfield stripes in drawGrass()
      const lightStripe = ((x + 150) % 14 + 14) % 14 < 7;
      let r = lightStripe ? 88 : 75, g = lightStripe ? 148 : 133, b = lightStripe ? 61 : 52;

      const coarse = noise(x, z, 2.5, 3);
      const medium = noise(x, z, 0.4, 4);
      const grain = sceneryRandom();

      // Some patches slightly yellower: real grass is never one perfect colour
      const yellow = Math.pow(coarse, 3) * 0.35;
      r += (122 - r) * yellow;
      g += (142 - g) * yellow;
      b += (62 - b) * yellow;

      // The "square": old pitches either side of this one, worn and browner
      for (const xc of [-6.4, -3.35, 3.35, 6.4]) {
        const worn = band(Math.abs(x - xc), -1, 0, 1.4, 1.6) *
                     band(z, -1.8, -1.2, PITCH_LENGTH + 1.2, PITCH_LENGTH + 1.8) * (0.15 + 0.25 * medium);
        r += (165 - r) * worn;
        g += (155 - g) * worn;
        b += (100 - b) * worn;
      }

      const light = (coarse - 0.5) * 14 + (medium - 0.5) * 12 + (grain - 0.5) * 26;
      const i = (row * w + col) * 4;
      px[i] = r + light;
      px[i + 1] = g + light;
      px[i + 2] = b + light * 0.8;
      px[i + 3] = 255;
    }
  }
  t.putImageData(img, 0, 0);
  return tex;
}

let pitchTexture = null;
let grassTexture = null;

// Lay a top-down texture onto the ground in perspective.
// The camera never turns sideways, so every row of the screen below the horizon
// shows ground at ONE distance z. For each screen row we work out that z
// (by running the projection maths backwards), then copy that row of the texture,
// stretched to the right width. Old console games called this "mode 7".
function drawGroundTexture(tex, T) {
  const step = 0.5;                                   // screen rows, in CSS pixels
  const dy = -CAMERA.y;                               // the ground is 1.7 m below the eyes
  for (let sy = Math.max(0, Math.ceil(horizonY) + 1); sy < height; sy += step) {
    const v = (height / 2 - sy) / focal;              // "up / depth" for this row
    const denom = v * tiltCos - tiltSin;
    if (denom >= 0) continue;                         // at or above the horizon
    const dz = dy * (tiltCos + v * tiltSin) / denom;  // solve the projection for dz
    const z = CAMERA.z + dz;
    if (z < T.z1 || z >= T.z2) continue;              // outside this texture
    const size = focal / (dz * tiltCos - dy * tiltSin);
    const sx1 = width / 2 + (T.x1 - CAMERA.x) * size;
    const sx2 = width / 2 + (T.x2 - CAMERA.x) * size;
    const srcRow = (z - T.z1) * T.res;
    pen.drawImage(tex, 0, srcRow, tex.width, 1, sx1, sy, sx2 - sx1, step + 0.5);
  }
}

// ---- Crease markings: crisp white paint, drawn on top of the texture ----
const LINE_WIDTH = 0.05;
const RETURN_CREASE_X = 1.32;     // return creases: 1.32 m either side of middle stump
const WIDE_LINE_X = 0.89;         // wide guidelines: 17 inches inside the return crease
const POPPING_HALF = 1.83;        // popping crease is marked at least 1.83 m each side

function lineAcross(z, halfLength) {
  groundQuad(-halfLength, z - LINE_WIDTH / 2, halfLength, z + LINE_WIDTH / 2, "#f8f8f4");
}
function lineAlong(x, z1, z2) {
  groundQuad(x - LINE_WIDTH / 2, z1, x + LINE_WIDTH / 2, z2, "#f8f8f4");
}

function drawCreases() {
  for (const end of [{ z: 0, dir: 1 }, { z: PITCH_LENGTH, dir: -1 }]) {
    const popping = end.z + end.dir * CREASE_GAP;
    const behind = end.z - end.dir * CREASE_GAP;
    lineAcross(end.z, RETURN_CREASE_X);            // bowling crease (through the stumps)
    lineAcross(popping, POPPING_HALF);             // popping crease
    lineAlong(-RETURN_CREASE_X, popping, behind);  // return creases
    lineAlong(RETURN_CREASE_X, popping, behind);
    lineAlong(-WIDE_LINE_X, popping, end.z);       // wide guidelines
    lineAlong(WIDE_LINE_X, popping, end.z);
  }
  // The batter's guard mark: a short scratch on the far popping crease
  groundQuad(-0.07, PITCH_LENGTH - 1.25, -0.06, PITCH_LENGTH - 1.0, "rgba(90, 68, 42, 0.6)");
}

// Sharp sunlit shadows of the stumps and bails, lying on the pitch
function drawStumpShadows(z) {
  const SHADOW = "rgba(45, 34, 18, 0.42)";
  for (const x of [-STUMP_SPACING, 0, STUMP_SPACING]) {
    const h = STUMP_THICKNESS / 2;
    fillShape([project(x - h, 0, z), project(x + h, 0, z),
               shadowOf(x + h, STUMP_HEIGHT, z), shadowOf(x - h, STUMP_HEIGHT, z)], SHADOW);
  }
  const top = STUMP_HEIGHT + 0.0127;
  const x1 = -STUMP_SPACING - 0.012, x2 = STUMP_SPACING + 0.012;
  fillShape([shadowOf(x1, STUMP_HEIGHT, z), shadowOf(x2, STUMP_HEIGHT, z),
             shadowOf(x2, top, z), shadowOf(x1, top, z)], SHADOW);
}

// ---- Stumps and bails: plain wood, real sizes ----
// Each stump is 71.1 cm tall and up to 3.81 cm thick; the three together are
// 22.86 cm wide. Two bails sit in grooves on top and stick up 1.27 cm.
function drawStumps(z) {
  for (const x of [-STUMP_SPACING, 0, STUMP_SPACING]) {
    const bottom = project(x, 0, z);
    const top = project(x, STUMP_HEIGHT, z);
    const w = Math.max(STUMP_THICKNESS * bottom.size, 1.2);
    const left = bottom.sx - w / 2;
    // Round wood: a little darker at the edges than the middle (matte, not shiny)
    const wood = pen.createLinearGradient(left, 0, left + w, 0);
    wood.addColorStop(0, "#a88457");
    wood.addColorStop(0.4, "#d9bd8f");
    wood.addColorStop(1, "#9c784c");
    pen.fillStyle = wood;
    pen.fillRect(left, top.sy, w, bottom.sy - top.sy);
    // Wood grain lines, only when the stump is big enough to see them
    if (w > 6) {
      pen.strokeStyle = "rgba(110, 78, 45, 0.25)";
      pen.lineWidth = 0.7;
      for (const f of [0.3, 0.62]) {
        pen.beginPath();
        pen.moveTo(left + w * f, top.sy + 2);
        pen.lineTo(left + w * f + 0.5, bottom.sy);
        pen.stroke();
      }
    }
  }
  // Two bails, each from one stump to the next, with a tiny gap in the middle
  const BAIL_TOP = STUMP_HEIGHT + 0.0127;
  for (const [x1, x2] of [[-STUMP_SPACING - 0.012, -0.002], [0.002, STUMP_SPACING + 0.012]]) {
    wallRect(x1, x2, STUMP_HEIGHT - 0.004, BAIL_TOP, z - 0.001, "#9c784c");
    wallRect(x1 + 0.004, x2 - 0.004, STUMP_HEIGHT, BAIL_TOP - 0.003, z - 0.002, "#d2b384");
  }
}

// ---------- 10. Painting the background (once per delivery) ----------
function renderBackground() {
  pen = bgCtx;
  sceneryRandom = makeRandom(20251218);   // same seed → same crowd, clouds, pitch every time

  // Painter's algorithm: far things first, near things last
  drawSky();
  drawGrass();                                  // outfield far away (simple stripes)
  drawGroundTexture(grassTexture, GRASS_TEX);   // detailed grass around the pitch
  drawHaze();
  drawFloodlight(-17);
  drawFloodlight(17);
  drawStandShadows();                           // shadows on the ground first...
  drawStands();                                 // ...then the stands themselves
  drawSightscreen();
  drawGroundTexture(pitchTexture, PITCH_TEX);   // the pitch itself
  drawCreases();
  drawStumpShadows(PITCH_LENGTH);
  drawStumps(PITCH_LENGTH);    // batter's stumps

  pen = ctx;
}

// ---------- 11. Making a random delivery ----------
function newDelivery() {
  // --- Who's batting and bowling? ---
  const rightHanded = chance(0.7);        // most batters are right-handed
  const rightArm = chance(0.75);          // most bowlers bowl right-arm
  const overWicket = chance(0.7);         // "over" is more common than "around"

  // Where is the bowling hand at release, seen from behind the stumps?
  // Right-arm OVER the wicket: arm right next to the stumps, just to the LEFT.
  // AROUND the wicket: the bowler runs in on the other side, so the hand is
  // further out on the RIGHT. Left-arm is the mirror image.
  const armSide = rightArm ? -1 : 1;
  const releaseX = overWicket
    ? armSide * randomBetween(0.2, 0.45)
    : -armSide * randomBetween(0.6, 0.9);

  // --- The delivery ---
  const speedKmh = randomBetween(120, 145);       // release speed, like a speed gun
  const releaseY = randomBetween(2.0, 2.3);       // hand height
  const releaseZ = CREASE_GAP;                    // released over the popping crease
  const lengthFromBatter = randomBetween(1.5, 7); // where it pitches: 1.5 = full, 7 = short
  const pitchZ = PITCH_LENGTH - lengthFromBatter;
  // The line, measured towards the batter's leg side (so it works for lefties too)
  const leg = rightHanded ? -1 : 1;
  const pitchX = leg * randomBetween(-0.2, 0.3);

  // --- Before the bounce (projectile motion) ---
  const speed = speedKmh / 3.6;                   // km/h → metres per second
  const timeToPitch = (pitchZ - releaseZ) / speed;
  const sideSpeed = (pitchX - releaseX) / timeToPitch;
  // y = releaseY + upSpeed*t - ½ g t² must be 0 at t = timeToPitch: solve for upSpeed
  const upSpeed = (0.5 * GRAVITY * timeToPitch * timeToPitch - releaseY) / timeToPitch;

  // --- The bounce ---
  const downSpeedAtPitch = upSpeed - GRAVITY * timeToPitch;
  const bounciness = randomBetween(0.45, 0.6);
  const upSpeedAfter = -downSpeedAtPitch * bounciness;
  const speedAfter = speed * 0.88;                // loses ~12% pace off the pitch
  const seam = randomBetween(-0.6, 0.6);          // sideways jag off the seam, m/s
  const sideSpeedAfter = sideSpeed + seam;

  const endTime = timeToPitch + (PITCH_LENGTH - BALL_RADIUS - pitchZ) / speedAfter;

  // --- Dust kicked up where the ball lands ---
  // On a real pitch most balls raise almost nothing; now and then one kicks up a
  // little puff. Squaring a random 0–1 number makes small values much more likely:
  // 0.5² = 0.25, 0.3² = 0.09. So most balls get very little dust.
  const dustAmount = Math.pow(Math.random(), 2);
  const dust = [];
  for (let i = 0; i < Math.round(dustAmount * 7); i++) {
    dust.push({
      vx: sideSpeed * 0.1 + randomBetween(-0.3, 0.3),
      vy: randomBetween(0.1, 0.5),
      vz: speed * randomBetween(0.02, 0.06),
      size: randomBetween(0.02, 0.05),         // starting radius in metres
      life: randomBetween(0.3, 0.6),           // seconds before it has faded away
      strength: 0.08 + 0.17 * dustAmount,      // how see-through: never thick
    });
  }

  return {
    rightHanded, rightArm, overWicket,
    speedKmh, releaseX, releaseY, releaseZ, pitchX, pitchZ,
    speed, timeToPitch, sideSpeed, upSpeed,
    upSpeedAfter, speedAfter, sideSpeedAfter, endTime, dust,
  };
}

// How long the animation runs: until the ball reaches the stumps AND the dust settles
const DUST_TIME = 0.6;
function animationEnd(ball) {
  return Math.max(ball.endTime, ball.timeToPitch + DUST_TIME);
}

// Where is the ball t seconds after release?
function ballAt(ball, t) {
  if (t < ball.timeToPitch) {
    return {
      x: ball.releaseX + ball.sideSpeed * t,
      y: ball.releaseY + ball.upSpeed * t - 0.5 * GRAVITY * t * t,
      z: ball.releaseZ + ball.speed * t,
    };
  }
  const s = t - ball.timeToPitch;       // seconds since it bounced
  return {
    x: ball.pitchX + ball.sideSpeedAfter * s,
    y: ball.upSpeedAfter * s - 0.5 * GRAVITY * s * s,
    z: ball.pitchZ + ball.speedAfter * s,
  };
}

// ---------- 12. Drawing each frame ----------
function drawBall(pos) {
  // The ball's shadow, cast by the sun: the higher the ball, the further away it lands
  const shadow = shadowOf(pos.x, pos.y, pos.z);
  const r = Math.max(BALL_RADIUS * shadow.size, 2);
  pen.fillStyle = "rgba(40, 30, 15, 0.45)";
  pen.beginPath();
  pen.ellipse(shadow.sx, shadow.sy, r, r * 0.35, 0, 0, Math.PI * 2);
  pen.fill();

  const p = project(pos.x, pos.y, pos.z);
  pen.fillStyle = "#b5122b";   // cricket-ball red
  pen.beginPath();
  pen.arc(p.sx, p.sy, Math.max(BALL_RADIUS * p.size, 2.5), 0, Math.PI * 2);
  pen.fill();
}

// A puff of dust at the bounce. Each grain drifts out, slows down (air resistance),
// grows as it spreads, and fades away.
function drawDust(ball, t) {
  const age = t - ball.timeToPitch;     // seconds since the bounce
  if (age <= 0) return;
  for (const d of ball.dust) {
    if (age > d.life) continue;
    const slow = (1 - Math.exp(-4 * age)) / 4;   // how far it got, with drag slowing it
    const x = ball.pitchX + d.vx * slow;
    const y = Math.max(d.vy * slow - 0.3 * age * age, 0.01);
    const z = ball.pitchZ + d.vz * slow;
    const p = project(x, y, z);
    if (p.depth < 1) continue;
    const fade = 1 - age / d.life;
    const r = Math.max((d.size + age * 0.12) * p.size, 1);
    const puff = pen.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, r);
    puff.addColorStop(0, "rgba(205, 188, 150, " + (d.strength * fade) + ")");
    puff.addColorStop(1, "rgba(205, 188, 150, 0)");
    pen.fillStyle = puff;
    pen.fillRect(p.sx - r, p.sy - r, r * 2, r * 2);
  }
}

function drawLabels() {
  const legOnLeft = ball.rightHanded;
  pen.fillStyle = "rgba(20, 30, 20, 0.75)";
  pen.font = "bold 12px system-ui, sans-serif";
  pen.textAlign = "left";
  pen.fillText(legOnLeft ? "LEG" : "OFF", 10, height - 12);
  pen.textAlign = "right";
  pen.fillText(legOnLeft ? "OFF" : "LEG", width - 10, height - 12);
}

function drawFrame() {
  pen = ctx;
  pen.drawImage(bgCanvas, 0, 0, width, height);   // the whole stadium in one go
  const t = Math.min(ballTime, ball.endTime);     // the ball stops at the stumps
  drawBall(ballAt(ball, t));
  drawDust(ball, ballTime);                       // dust keeps drifting after that
  drawStumpShadows(0);
  drawStumps(0);                                 // near stumps last: closest to us
  drawLabels();
}

// ---------- 13. Animation ----------
let ball = null;        // the current delivery
let ballTime = 0;       // seconds since release
let startTime = null;
let animationId = null; // lets us cancel a delivery that's still in the air

// The browser calls this ~60 times a second. "now" is in milliseconds.
function frame(now) {
  if (startTime === null) startTime = now;   // the ball leaves the hand on the first frame
  ballTime = Math.min((now - startTime) / 1000, animationEnd(ball));
  drawFrame();
  if (ballTime < animationEnd(ball)) animationId = requestAnimationFrame(frame);
}

function describe(ball) {
  const bat = ball.rightHanded ? "Right-hand bat" : "Left-hand bat";
  const arm = ball.rightArm ? "right-arm" : "left-arm";
  const side = ball.overWicket ? "over" : "around";
  return Math.round(ball.speedKmh) + " km/h · " + arm + " " + side + " · " + bat;
}

function bowl() {
  cancelAnimationFrame(animationId);   // if you click mid-delivery, stop the old ball
  ball = newDelivery();
  renderBackground();
  ballTime = 0;
  startTime = null;
  info.textContent = describe(ball);
  animationId = requestAnimationFrame(frame);
}

// ---------- 14. Start ----------
resize();
// Paint the pitch and grass textures once (they never change)
sceneryRandom = makeRandom(7);
pitchTexture = makePitchTexture();
grassTexture = makeGrassTexture();
bowl();
document.getElementById("bowl-btn").addEventListener("click", bowl);

// If the window changes size (or a phone rotates), repaint everything at the new size
window.addEventListener("resize", function () {
  resize();
  renderBackground();
  drawFrame();
});
