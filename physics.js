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
  const ball = {
    rightHanded, rightArm, overWicket,
    speedKmh, releaseX, releaseY, releaseZ, pitchX, pitchZ,
    speed, timeToPitch, sideSpeed, upSpeed,
    upSpeedAfter, speedAfter, sideSpeedAfter, endTime,
  };
  addPadImpact(ball);   // section 5: where the batter's front pad stops it
  return ball;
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

// ---------- 5. The batter's front pad, and the impact ----------
// The batter always plays a forward defensive: a big step forward with the
// front leg. In this game every ball beats the bat and hits that front pad.
// So instead of moving the ball to the pad, we put the pad where the ball goes,
// the way a real batter steps towards the line of the ball (never perfectly).
const PAD_HALF_WIDTH = 0.11;     // a pad seen from the front is about 22 cm wide
const BACK_FOOT_Z = 19.2;        // back foot stays just inside the popping crease

function addPadImpact(ball) {
  // 1. How far down the pitch does the front pad end up? A normal stride puts
  //    the front of the pad about 1.9 m in front of the stumps...
  let padZ = randomBetween(18.15, 18.35);
  // ...but a batter steps to where the ball pitches, so the pad is always
  // at least 30 cm past the bounce (no hitting the pad on the full)...
  padZ = Math.max(padZ, ball.pitchZ + 0.3);
  // ...and for a yorker they can't stride at all: keep the pad in front of the back foot.
  padZ = Math.min(padZ, BACK_FOOT_Z - 0.35);

  // 2. When does the FRONT of the ball touch the pad? Same "distance / speed" as
  //    endTime: the ball's centre has to reach padZ - BALL_RADIUS.
  const impactTime = ball.timeToPitch + (padZ - BALL_RADIUS - ball.pitchZ) / ball.speedAfter;
  const hit = ballAt(ball, impactTime);
  // "..." copies every key of hit into the new object: { t, x, y, z }
  ball.impact = { t: impactTime, ...hit };

  // 3. Where exactly is the pad sideways? Near the ball's line, a few cm off-centre.
  //    ±7 cm keeps the whole ball on the 22 cm pad, never on the edge or the bat.
  ball.batter = { padX: hit.x + randomBetween(-0.07, 0.07), padZ };

  // 4. Where would the ball have gone without the pad? Ball-tracking for Day 4:
  //    the unblocked path from the impact until the ball's centre reaches the stumps.
  //    We store it but don't draw it.
  const stumpsTime = ball.timeToPitch + (PITCH_LENGTH - ball.pitchZ) / ball.speedAfter;
  const path = [];
  for (let t = impactTime; t < stumpsTime; t += 0.005) path.push(ballAt(ball, t));
  const atStumps = ballAt(ball, stumpsTime);
  path.push(atStumps);
  ball.wouldHaveGone = { path, atStumps };

  // 5. What the ball REALLY does after hitting the pad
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
