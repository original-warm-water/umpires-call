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
// Returns an object { ... }, which is JavaScript's version of a Python dict.
function newDelivery() {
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
