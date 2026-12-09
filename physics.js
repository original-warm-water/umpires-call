// physics.js — where the ball goes. No drawing here at all.
//
// This file only answers two questions:
//   1. newDelivery(): what kind of ball is this? (bowler, line, length, speed...)
//   2. ballAt(ball, t): where is that ball t seconds after it leaves the hand?
// render.js asks these questions and draws the answer.
//
// Same coordinates as render.js, in real metres:
//   x = sideways   (0 = middle stump, negative = left of screen, positive = right)
//   y = height     (0 = the ground)
//   z = down the pitch (0 = bowler's stumps, 20.12 = batter's stumps)
//
// How do two files share things? index.html loads physics.js FIRST, then render.js.
// Plain <script> files all share one global space, so render.js can use anything
// defined at the top level here. It's like Python's "from physics import *",
// except it happens automatically, and the load ORDER in index.html matters.

// ---------- 1. Real-world sizes, in metres ----------
// Both files need these: physics for the ball, render for drawing the ground.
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

// ---------- 2. Random numbers ----------
// Like Python's random.uniform(min, max): any number between min and max.
// Math.random() is JavaScript's random.random(): a number from 0 up to 1.
function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}
// True with the given probability: chance(0.7) is true 70% of the time.
function chance(probability) {
  return Math.random() < probability;
}

// A SEEDED generator: same seed in → same sequence of numbers out, like
// Python's random.seed(42). render.js uses it so the crowd and pitch look the
// same every time; on Day 5 we'll seed it with today's date so everyone in the
// world gets the same 6 balls. This one is a well-known tiny generator called
// mulberry32. You don't need to understand the bit-twiddling: it just scrambles
// a number into a new one.
function makeRandom(seed) {
  return function () {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;   // a number from 0 to 1
  };
}

// ---------- 3. Making a random delivery ----------
// Every ball in this game is an LBW appeal, so it must hit a pad. We keep
// bowling random balls until one does, and throw the others away (they'd have
// hit the bat or gone past). Like re-rolling dice until you get a hit.
// Most tries succeed within 2 or 3 goes, so this is instant.
function newDelivery() {
  while (true) {
    const ball = randomDelivery();
    if (addPadImpact(ball)) return ball;   // section 5: did it hit a pad?
  }
}

// One random ball, before we know if it hits a pad.
// Returns an object { ... }, which is JavaScript's version of a Python dict.
function randomDelivery() {
  // --- Who's batting and bowling? ---
  const rightHanded = chance(0.7);        // most batters are right-handed
  const rightArm = chance(0.75);          // most bowlers bowl right-arm
  const overWicket = chance(0.7);         // "over" is more common than "around"

  // Where is the bowling hand at release, seen from behind the stumps?
  // Right-arm OVER the wicket: arm right next to the stumps, just to the LEFT.
  // AROUND the wicket: the bowler runs in on the other side, so the hand is
  // further out on the RIGHT. Left-arm is the mirror image.
  const armSide = rightArm ? -1 : 1;      // "a ? b : c" is Python's "b if a else c"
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

  // --- Before the bounce (projectile motion, like a thrown ball in physics class) ---
  // km/h → m/s: 1 km = 1000 m and 1 hour = 3600 s, so divide by 3.6.
  const speed = speedKmh / 3.6;
  // time = distance / speed, for the trip from the hand to the bounce.
  const timeToPitch = (pitchZ - releaseZ) / speed;
  // Sideways speed: it must drift from releaseX to pitchX in exactly that time.
  const sideSpeed = (pitchX - releaseX) / timeToPitch;
  // Height: y = releaseY + upSpeed*t - ½ g t². y is the CENTRE of the ball, so when
  // the ball touches the pitch, y = BALL_RADIUS (not 0, or half the ball would be
  // buried in the ground). Set y = BALL_RADIUS at t = timeToPitch and rearrange for
  // the one unknown, upSpeed. (It usually comes out negative: the ball is
  // released slightly DOWNWARDS.)
  const drop = releaseY - BALL_RADIUS;            // how far the centre falls to the bounce
  const upSpeed = (0.5 * GRAVITY * timeToPitch * timeToPitch - drop) / timeToPitch;

  // --- The bounce ---
  // Vertical speed when it lands: v = u - g t (gravity has been speeding it up downwards).
  const downSpeedAtPitch = upSpeed - GRAVITY * timeToPitch;
  // It comes back up at only about half that speed: the pitch soaks up the rest.
  const bounciness = randomBetween(0.45, 0.6);
  const upSpeedAfter = -downSpeedAtPitch * bounciness;
  // Friction with the pitch slows it down the pitch by ~12%.
  const speedAfter = speed * 0.88;
  // Seam: the ball lands on its raised seam and jags a little sideways.
  // ±0.6 m/s sideways against ~35 m/s forwards is up to about 1°, a normal seam movement.
  const seam = randomBetween(-0.6, 0.6);
  const sideSpeedAfter = sideSpeed + seam;

  // When does the front of the ball reach the batter's stumps? Time to the bounce,
  // plus (distance left / speed after the bounce).
  const endTime = timeToPitch + (PITCH_LENGTH - BALL_RADIUS - pitchZ) / speedAfter;

  // { rightHanded, ... } is shorthand for { rightHanded: rightHanded, ... },
  // like dict(rightHanded=rightHanded, ...) in Python.
  return {
    rightHanded, rightArm, overWicket,
    speedKmh, releaseX, releaseY, releaseZ, pitchX, pitchZ,
    speed, timeToPitch, sideSpeed, upSpeed,
    upSpeedAfter, speedAfter, sideSpeedAfter, endTime,
  };
}

// ---------- 4. Where is the ball t seconds after release? ----------
// Two pieces: one formula before the bounce, a fresh one after it.
// Each is "start + speed × time", with gravity's -½ g t² on the height.
function ballAt(ball, t) {
  if (t < ball.timeToPitch) {
    return {
      x: ball.releaseX + ball.sideSpeed * t,
      y: ball.releaseY + ball.upSpeed * t - 0.5 * GRAVITY * t * t,
      z: ball.releaseZ + ball.speed * t,
    };
  }
  const s = t - ball.timeToPitch;       // seconds since it bounced: restart the clock
  return {
    x: ball.pitchX + ball.sideSpeedAfter * s,
    y: BALL_RADIUS + ball.upSpeedAfter * s - 0.5 * GRAVITY * s * s,   // starts resting on the pitch
    z: ball.pitchZ + ball.speedAfter * s,
  };
}
// ballAt() is the ball's path IF NOTHING WERE IN THE WAY. That's exactly what
// ball-tracking predicts, so the Day 4 review will use it after the impact too.

// ---------- 5. 3D vectors ----------
// A point or a direction is { x, y, z }. These little helpers do vector maths,
// like numpy arrays in Python but written out by hand.
function vec(x, y, z) { return { x, y, z }; }
function vAdd(a, b) { return vec(a.x + b.x, a.y + b.y, a.z + b.z); }
function vSub(a, b) { return vec(a.x - b.x, a.y - b.y, a.z - b.z); }
function vScale(a, k) { return vec(a.x * k, a.y * k, a.z * k); }
function vDot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function vLen(a) { return Math.sqrt(vDot(a, a)); }
function vNorm(a) { return vScale(a, 1 / vLen(a)); }
function vMix(a, b, f) { return vAdd(a, vScale(vSub(b, a), f)); }   // f=0 → a, f=1 → b
// a + dx·(direction 1) + dy·(direction 2) + ...: "walk" from a point along body directions
function walk(a, ...steps) {
  let p = a;
  for (const [dir, amount] of steps) p = vAdd(p, vScale(dir, amount));
  return p;
}

// ---------- 6. The batter's body ----------
// The batter stands in the same orthodox stance every ball: side-on, feet
// shoulder-width apart either side of the popping crease, knees slightly bent,
// upright, chest opened a little to the bowler (so the umpire sees them
// three-quarter on), head level and eyes on the bowler, both hands together
// on the handle and the bat's toe resting on the ground by the back foot.
//
// Sideways numbers are "metres towards the batter's OFF side" from middle stump.
// At the end we mirror for left-handers, so both use the exact same stance.
// batter.js draws the body from these joints, and the ball collides with the
// same joints, so the drawing and the physics always agree.
const STANCE = {
  frontAnkle: vec(-0.10, 0.09, 18.80),   // front foot just in front of the popping crease (18.9)
  backAnkle: vec(-0.12, 0.09, 19.22),    // back foot just behind it: 42 cm apart
  pelvis: vec(-0.13, 0.92, 19.01),       // between the feet, knees slightly bent
  hipsOpen: 20,                          // degrees the hips are turned towards the bowler
  shouldersOpen: 35,                     // the chest a bit more: "three-quarter on"
  batToe: vec(0.09, 0.0, 19.12),         // toe of the bat on the ground by the back foot
  topHand: vec(0.10, 0.875, 18.91),      // hands together, just in front of the front thigh
  // Where they take guard changes a little each ball, like real batters.
  // The stance itself never changes: the whole body just moves.
  standSideways: 0.06,                   // up to 6 cm further to off or leg
  standAhead: 0.15,                      // 0–15 cm further down the pitch (never back:
                                         // the back foot stays behind the crease)
};
// Real bone lengths for a 1.80 m adult, in metres
const BONES = { thigh: 0.44, shin: 0.43, upperArm: 0.31, forearm: 0.31, batLength: 0.96 };

// Body directions for a batter turned "deg" degrees from side-on towards the bowler.
//   facing: the way the chest points (side-on = towards the off side, +x)
//   left:   towards the batter's left side (side-on = towards the bowler, -z)
function bodyDirections(deg) {
  const a = deg * Math.PI / 180;
  return { facing: vec(Math.cos(a), 0, -Math.sin(a)), left: vec(-Math.sin(a), 0, -Math.cos(a)) };
}
const UP = vec(0, 1, 0);

// Where does a knee or an elbow go? We know where the hip and ankle are, and
// the lengths of the thigh and shin. The law of cosines (from school trig)
// gives the only place the knee can be. "pole" says which way it bends:
// knees bend forwards over the toes, elbows bend outwards.
// Animators call this "inverse kinematics".
function bendJoint(start, end, a, b, pole) {
  const along = vSub(end, start);
  const d = Math.min(vLen(along), (a + b) * 0.999);   // can't reach further than a straight limb
  const dir = vNorm(along);
  const x = (a * a - b * b + d * d) / (2 * d);        // how far along the line the joint sits
  const h = Math.sqrt(Math.max(a * a - x * x, 0));    // how far it sticks out sideways
  // The bending direction, made exactly at right angles to the limb
  const out = vNorm(vSub(pole, vScale(dir, vDot(pole, dir))));
  return walk(start, [dir, x], [out, h]);
}

// All the joints, in real metres. "sideways" moves the whole batter towards
// the off side (negative = leg side); "ahead" moves them towards the bowler.
function batterPose(rightHanded, sideways, ahead) {
  const S = STANCE;
  const move = (p) => vec(p.x + sideways, p.y, p.z - ahead);   // smaller z = nearer the bowler
  const hips = bodyDirections(S.hipsOpen);
  const chestDirs = bodyDirections(S.shouldersOpen);
  const F = chestDirs.facing, L = chestDirs.left;

  // --- Legs ---
  const pelvis = move(S.pelvis);
  const frontAnkle = move(S.frontAnkle), backAnkle = move(S.backAnkle);
  const frontHip = walk(pelvis, [hips.left, 0.09]);         // hip joints 18 cm apart
  const backHip = walk(pelvis, [hips.left, -0.09]);
  // Toes point to the off side; the front foot is opened 25° towards the bowler
  const frontToeDir = bodyDirections(25).facing, backToeDir = bodyDirections(0).facing;
  const frontKnee = bendJoint(frontHip, frontAnkle, BONES.thigh, BONES.shin, frontToeDir);
  const backKnee = bendJoint(backHip, backAnkle, BONES.thigh, BONES.shin, backToeDir);

  // --- Body: leaning forward ~15° from the hips, like a sprinter getting ready ---
  const waist = walk(pelvis, [UP, 0.14], [F, 0.03]);
  const chest = walk(pelvis, [UP, 0.34], [F, 0.08]);
  const neck = walk(pelvis, [UP, 0.50], [F, 0.13]);
  const head = walk(neck, [UP, 0.19], [F, 0.03]);
  const frontShoulder = walk(neck, [L, 0.19], [UP, -0.04]);   // shoulders 38 cm apart
  const backShoulder = walk(neck, [L, -0.19], [UP, -0.04]);

  // --- Bat and hands ---
  const batToe = move(S.batToe);
  const batDir = vNorm(vSub(move(S.topHand), batToe));
  const batTop = walk(batToe, [batDir, BONES.batLength]);
  const topHand = walk(batToe, [batDir, BONES.batLength * 0.94]);
  const bottomHand = walk(batToe, [batDir, BONES.batLength * 0.81]);
  const batShoulder = walk(batToe, [batDir, 0.58]);          // where the blade meets the handle

  // --- Arms: front elbow points towards the bowler, back elbow down by the side ---
  const frontElbow = bendJoint(frontShoulder, topHand, BONES.upperArm, BONES.forearm, vec(0.3, 0, -1));
  const backElbow = bendJoint(backShoulder, bottomHand, BONES.upperArm, BONES.forearm, vec(0.4, -0.3, 1));

  const pose = {
    pelvis, frontHip, backHip, frontKnee, backKnee, frontAnkle, backAnkle,
    frontHeel: walk(frontAnkle, [frontToeDir, -0.06], [UP, -0.05]),
    frontToe: walk(frontAnkle, [frontToeDir, 0.18], [UP, -0.06]),
    backHeel: walk(backAnkle, [backToeDir, -0.06], [UP, -0.05]),
    backToe: walk(backAnkle, [backToeDir, 0.18], [UP, -0.06]),
    // Pads go from the top of the shoe to ~16 cm above the knee, along the shin
    frontPadTop: walk(frontKnee, [vNorm(vSub(frontKnee, frontAnkle)), 0.16]),
    backPadTop: walk(backKnee, [vNorm(vSub(backKnee, backAnkle)), 0.16]),
    waist, chest, neck, head, frontShoulder, backShoulder, frontElbow, backElbow,
    batToe, batTop, batShoulder, topHand, bottomHand,
  };
  // Mirror every point for a left-hander: their off side is the other way
  const side = rightHanded ? 1 : -1;
  for (const key in pose) pose[key] = vec(pose[key].x * side, pose[key].y, pose[key].z);
  pose.side = side;
  return pose;
}

// ---------- 7. Does the ball hit the batter? ----------
// The legs and the bat as "capsules": a line between two joints, with a thickness.
// The ball touches one when the distance from the ball's centre to that line
// is less than (ball radius + part thickness).
function bodyParts(pose) {
  const parts = [];
  for (const leg of ["front", "back"]) {
    const ankle = pose[leg + "Ankle"], knee = pose[leg + "Knee"], hip = pose[leg + "Hip"];
    parts.push({ leg, a: pose[leg + "Heel"], b: pose[leg + "Toe"], r: 0.05 });   // shoe
    parts.push({ leg, a: ankle, b: pose[leg + "PadTop"], r: 0.09 });             // pad over the shin
    parts.push({ leg, a: knee, b: hip, r: 0.085 });                              // thigh
  }
  parts.push({ leg: null, a: pose.batToe, b: pose.batTop, r: 0.055 });          // the bat
  return parts;
}

// Shortest distance from point p to the line segment from a to b
function distanceToSegment(p, a, b) {
  const ab = vSub(b, a);
  const f = Math.min(Math.max(vDot(vSub(p, a), ab) / vDot(ab, ab), 0), 1);
  return vLen(vSub(p, vMix(a, b, f)));
}

// When does the ball's centre reach a given distance z down the pitch?
// time = distance / speed, before or after the bounce.
function timeAtZ(ball, z) {
  if (z <= ball.pitchZ) return (z - ball.releaseZ) / ball.speed;
  return ball.timeToPitch + (z - ball.pitchZ) / ball.speedAfter;
}

// Move the ball along its path in tiny steps (0.2 ms, under 1 cm) and stop at
// the first step where it touches a leg or the bat.
// Hits a leg after bouncing → store the impact and return true.
// Hits the bat, hits a leg on the full, or misses everything → return false,
// and newDelivery() bowls another ball.
function addPadImpact(ball) {
  const sideways = randomBetween(-STANCE.standSideways, STANCE.standSideways);
  const ahead = randomBetween(0, STANCE.standAhead);
  const pose = batterPose(ball.rightHanded, sideways, ahead);
  const parts = bodyParts(pose);
  const tEnd = timeAtZ(ball, PITCH_LENGTH);
  for (let t = timeAtZ(ball, 18.3); t < tEnd; t += 0.0002) {
    const p = ballAt(ball, t);
    for (const part of parts) {
      if (distanceToSegment(p, part.a, part.b) > part.r + BALL_RADIUS) continue;
      if (part.leg === null) return false;           // the bat got it: no appeal
      if (t <= ball.timeToPitch) return false;       // hit the pad before bouncing: not this game's ball
      // "..." copies every key of p into the new object: { t, x, y, z }
      ball.impact = { t, ...p, pad: part.leg };
      ball.batter = { sideways, ahead, pose };
      finishImpact(ball);
      return true;
    }
  }
  return false;   // past everything: not an LBW appeal
}

// Once we know the impact: the ball-tracking path and the bounce off the pad
function finishImpact(ball) {
  const impactTime = ball.impact.t;

  // 1. Where would the ball have gone without the pad? Ball-tracking for Day 4:
  //    the unblocked path from the impact until the ball's centre reaches the stumps.
  //    We store it but don't draw it.
  const stumpsTime = ball.timeToPitch + (PITCH_LENGTH - ball.pitchZ) / ball.speedAfter;
  const path = [];
  for (let t = impactTime; t < stumpsTime; t += 0.005) path.push(ballAt(ball, t));
  const atStumps = ballAt(ball, stumpsTime);
  path.push(atStumps);
  ball.wouldHaveGone = { path, atStumps };

  // 2. What the ball REALLY does after hitting the pad
  ball.afterPad = bounceOffPad(ball);
}

// After the pad: pads are soft, so the ball loses almost all its speed, pops
// back towards the bowler a little, drops, bounces lower and lower, and rolls to a stop.
// Instead of one formula, we SIMULATE it: chop time into tiny steps of 1/240 s
// and, each step, move the ball by "speed × time" and let gravity change its speed.
// (This is how most game physics works.) We save every step's position in a list.
const PAD_STEP = 1 / 240;        // seconds per step
const PAD_SIM_TIME = 4;          // simulate 4 seconds, plenty for it to stop

function bounceOffPad(ball) {
  let { x, y, z } = ball.impact;   // start where it hit (like x, y, z = d["x"], d["y"], d["z"])
  // Speed just before the impact: speed = rate of change of position.
  // Sideways and forwards speeds are constant; the up speed is u - g·t, as at the bounce.
  const sinceBounce = ball.impact.t - ball.timeToPitch;
  const downSpeed = ball.upSpeedAfter - GRAVITY * sinceBounce;
  // The pad kills ~93% of the forward speed and sends it back the other way (minus sign).
  let vz = -ball.speedAfter * randomBetween(0.04, 0.10);
  // The pad's front is curved and the leg is at an angle, so it goes off a bit sideways...
  let vx = ball.sideSpeedAfter * 0.2 + randomBetween(-1, 1);
  // ...and usually pops up a little, keeping a bit of its own up/down movement
  let vy = downSpeed * 0.2 + randomBetween(0.3, 1.5);

  const path = [];
  for (let i = 0; i < PAD_SIM_TIME / PAD_STEP; i++) {
    path.push({ x, y, z });
    vy -= GRAVITY * PAD_STEP;        // gravity speeds it up downwards
    x += vx * PAD_STEP;
    y += vy * PAD_STEP;
    z += vz * PAD_STEP;
    if (y < BALL_RADIUS) {           // touching the ground
      y = BALL_RADIUS;
      if (vy < -0.4) {
        // Still falling fast: bounce, keeping a third of the up speed, with a little friction
        vy = -vy * 0.35;
        vx *= 0.8;
        vz *= 0.8;
      } else {
        // Too slow to bounce: it rolls, and the pitch slows it by 2.5 m/s every second
        vy = 0;
        const rolling = Math.hypot(vx, vz);           // its speed along the ground
        const slower = Math.max(rolling - 2.5 * PAD_STEP, 0);
        if (rolling > 0) {
          vx *= slower / rolling;
          vz *= slower / rolling;
        }
      }
    }
  }
  return path;
}

// Where is the ball REALLY at time t? Before the impact it follows ballAt();
// after it, we look up the simulated step for that moment.
function ballPositionAt(ball, t) {
  if (t < ball.impact.t) return ballAt(ball, t);
  const step = Math.floor((t - ball.impact.t) / PAD_STEP);
  return ball.afterPad[Math.min(step, ball.afterPad.length - 1)];
}

// ---------- 8. The third umpire: the decision rules ----------
// The whole wicket, seen from the front, is a rectangle:
//   22.86 cm wide (11.43 cm either side of middle stump)
//   71.1 cm stumps + 1.27 cm of bail sticking up on top
const WICKET_HALF_WIDTH = STUMP_SPACING + STUMP_THICKNESS / 2;   // 0.1143 m
const WICKET_TOP = STUMP_HEIGHT + 0.0127;                        // 0.7237 m

// Is a sideways position "in line" with the stumps, or outside off or leg?
// Same idea as the wickets rule: ANY part of the ball in line counts as in line.
// So the ball's CENTRE must be more than (half the wicket + the ball's radius)
// from middle stump to be outside the line.
function lineOf(ball, x) {
  const leg = ball.rightHanded ? -1 : 1;    // which way is the leg side (as in randomDelivery)
  const towardsLeg = x * leg;               // + = towards leg, - = towards off, for both hands
  const edge = WICKET_HALF_WIDTH + BALL_RADIUS;
  if (towardsLeg > edge) return "outside leg";
  if (towardsLeg < -edge) return "outside off";
  return "in line";
}

// Would the ball have hit the wicket? Look at the ball's centre at the moment it
// reaches the stumps (ball.wouldHaveGone.atStumps, from finishImpact).
// The ball is a circle, the wicket a rectangle. They touch when the gap from
// the centre to the nearest point of the rectangle is no more than the radius.
//   sideGap: how far the centre is beyond the outside edge of the stumps (0 if within)
//   overGap: how far the centre is above the bails (0 if below)
// Pythagoras gives the gap to the nearest point (this handles the corners too).
function wicketsCheck(ball) {
  const p = ball.wouldHaveGone.atStumps;
  const sideGap = Math.max(Math.abs(p.x) - WICKET_HALF_WIDTH, 0);
  const overGap = Math.max(p.y - WICKET_TOP, 0);
  const gap = Math.hypot(sideGap, overGap);   // Math.hypot(a, b) = √(a² + b²)
  if (gap <= BALL_RADIUS) return { hitting: true, missBy: 0, where: "hitting" };
  let where;
  if (overGap >= sideGap) where = "going over";
  else where = lineOf(ball, p.x) === "outside leg" ? "missing leg" : "missing off";
  return { hitting: false, missBy: gap - BALL_RADIUS, where };
}

// The rules from CLAUDE.md, in order. The first rule that decides, decides.
// No umpire's call: every ball gets a clear OUT or NOT OUT.
//   rule 1: pitched outside leg                       → NOT OUT
//   rule 2: impact outside leg, or outside off
//           (batter plays a shot)                     → NOT OUT
//   rule 3: hitting the stumps → OUT, missing → NOT OUT
function reviewBall(ball) {
  const pitching = lineOf(ball, ball.pitchX);
  const impact = lineOf(ball, ball.impact.x);
  const wickets = wicketsCheck(ball);
  let out, rule, reason;
  if (pitching === "outside leg") {
    out = false; rule = 1; reason = "Pitched outside leg";
  } else if (impact !== "in line") {
    // "outside leg" → "Impact outside leg", "outside off" → "Impact outside off"
    out = false; rule = 2; reason = "Impact " + impact;
  } else if (wickets.hitting) {
    out = true; rule = 3; reason = "Hitting the stumps";
  } else {
    out = false; rule = 3; reason = "Missing the stumps (" + wickets.where + ")";
  }
  return { out, decision: out ? "OUT" : "NOT OUT", rule, reason, pitching, impact, wickets };
}
