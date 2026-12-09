// intro.js: before each ball, a short pause, then the bowler runs in past the
// umpire and bowls. Everything about the bowler lives in this file, so it's
// easy to remove: delete intro.js and its <script> line in index.html, and
// game.js goes back to bowling straight away (it checks whether these
// functions exist before using them).
//
// The umpire stands behind the stumps, so the bowler runs up from BEHIND
// them: they burst into view from the bottom corner for the last few strides,
// leap, land side-on, swing the arm over and let go of the ball. Then they
// follow through, veering off the pitch, and appeal when the ball hits the pad.
//
// Time is measured from the moment of release: tau (τ) = 0 at release, negative
// before it, positive after. Everything (feet, hips, arms) is a function of τ.
//
// The ball leaves the hand EXACTLY at the release point physics.js chose:
// we work out where the hand is at τ = 0, then scale and move the whole bowler
// so that point lands on (releaseX, releaseY, releaseZ). Nothing in physics.js changes.
//
// Uses: physics.js (vec, walk, vMix, bendJoint, UP, sizes), render.js (project,
// drawStumps, drawStumpShadows, drawLabels, canvas), batter.js (capsule, sphere,
// drawShoe, drawUpperArm, KIT, castingShadow).

const INTRO_PAUSE = 2.0;   // seconds of stillness after tapping Next ball
const INTRO_RUN = 1.2;     // seconds from then until the ball is released

// ---------- 1. Keyframes ----------
// Animators set a few "key" values at chosen times and let the computer fill
// in between. keys = [[time, value], [time, value], ...] in time order.
// We use a Catmull-Rom curve: it passes through every key but doesn't stop
// at each one, so the motion flows instead of jerking from key to key.
function keyed(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  const n = keys.length;
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (t > keys[i + 1][0]) i++;
  const p0 = keys[Math.max(i - 1, 0)][1], p1 = keys[i][1];
  const p2 = keys[i + 1][1], p3 = keys[Math.min(i + 2, n - 1)][1];
  const f = (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]);   // 0 → 1 between the two keys
  return 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f
              + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f);
}
// Straight lines between keys (for the running speed)
function linear(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t1, v1] = keys[i], [t2, v2] = keys[i + 1];
    if (t <= t2) return v1 + (v2 - v1) * (t - t1) / (t2 - t1);
  }
  return keys[keys.length - 1][1];
}
const DEG = Math.PI / 180;   // degrees → radians

// ---------- 2. The action, for a right-arm bowler ----------
// All in "template" metres for a bowler about 1.85 m tall, x = their right,
// y = up, z = down the pitch, pelvis at z = 0 at the moment of release.
// A left-armer is the mirror image, done at the very end.

// Running speed down the pitch (m/s): flat out, then braking through the
// jump and the delivery stride, and slowing to a stop in the follow-through.
const SPEED_KEYS = [[-2.5, 6.0], [-0.62, 6.0], [-0.30, 5.0], [-0.10, 3.4], [0, 2.6],
                    [0.3, 2.3], [0.8, 1.4], [1.25, 0]];
// Pelvis height: a small bob while running, high in the leap, low in the delivery stride
const HIP_KEYS = [[-2, 0.92], [-0.62, 0.92], [-0.55, 0.96], [-0.43, 1.06], [-0.30, 0.90],
                  [-0.10, 0.86], [0, 0.92], [0.25, 0.86], [0.6, 0.90], [1.3, 0.95]];
// Twist (degrees): 0 = chest facing the batter. 90 = side-on (front shoulder
// pointing at the batter), landed in the leap; then the body unwinds through
// release and past it, so the bowling shoulder comes through.
const TWIST_KEYS = [[-2, 10], [-0.62, 15], [-0.40, 70], [-0.30, 90], [-0.12, 75],
                    [0, 25], [0.15, -40], [0.5, -30], [1.2, 0]];
// Leaning forward (degrees): back a little in the leap, then the whole trunk
// whips forward through release
const LEAN_KEYS = [[-2, 15], [-0.62, 10], [-0.40, -5], [-0.30, -10], [-0.08, 0],
                   [0, 20], [0.15, 45], [0.4, 30], [1.2, 8]];
// Leaning sideways, away from the bowling arm (degrees): lifts the bowling shoulder for a high arm
const TILT_KEYS = [[-0.3, 0], [-0.08, 10], [0, 22], [0.15, 10], [0.5, 0]];
// The bowling arm's angle round the shoulder (degrees), in the up/down-the-pitch plane:
//   360 = hanging down, 450 = pointing back, 540 = straight up, 630 = pointing forward.
// It swings up in front in the leap (going DOWN to 250), then all the way round:
// down past the hip, back, over the top (550 = just past vertical: release), and through.
const BOWL_ARM_KEYS = [[-2, 360], [-0.75, 360], [-0.45, 265], [-0.30, 250], [-0.17, 360],
                       [-0.08, 450], [0, 550], [0.12, 640], [0.3, 700], [0.6, 720]];
const BOWL_REACH_KEYS = [[-2, 0.42], [-0.75, 0.42], [-0.45, 0.5], [-0.30, 0.45], [-0.17, 0.6],
                         [0, 0.61], [0.3, 0.58], [0.8, 0.45]];
// After release the bowling hand comes down across the body
const ACROSS_KEYS = [[0, 0], [0.15, -0.25], [0.35, -0.35], [0.9, -0.1], [1.3, 0]];
// The front arm reaches high towards the batter, then pulls down hard at release
const FRONT_ARM_KEYS = [[-2, 360], [-0.75, 360], [-0.45, 230], [-0.30, 215], [-0.12, 225],
                        [0, 330], [0.12, 400], [0.3, 430], [0.8, 380], [1.3, 360]];
const FRONT_REACH_KEYS = [[-2, 0.42], [-0.75, 0.42], [-0.45, 0.58], [-0.30, 0.6], [0, 0.5],
                          [0.3, 0.45], [0.8, 0.42]];
// How far they veer sideways (metres, away from the middle of the pitch): coming
// in a little wide, straight through the delivery, then off the pitch so as not
// to run on the danger area
const VEER_KEYS = [[-2, 0.35], [-0.6, 0.12], [-0.3, 0], [0, 0], [0.3, 0.15], [1.3, 0.8]];

const BODY = { thigh: 0.46, shin: 0.45, upperArm: 0.32, forearm: 0.30 };

// Running arms swing back and forth once per two strides (0.52 s)
function armPump(tau) {
  const weight = Math.min(Math.max((-0.55 - tau) / 0.2, 0), 1);   // 1 while running, fading out
  return 45 * Math.sin(2 * Math.PI * (tau + 0.81) / 0.52) * weight;
}

// ---------- 3. Footsteps ----------
// Each foot is either PLANTED (still, on the ground) or SWINGING to its next spot.
// A plant = { t0, t1 (when it's down), x, z (where), dir (toe direction, degrees
// to the right of straight down the pitch) }. Feet go where the hips will be in
// the middle of that footstep, so they never slide.
function makePlants(pzAt) {
  const step = (t0, t1, x, dir = 0, ahead = 0.05) =>
    ({ t0, t1, x, dir, z: pzAt((t0 + t1) / 2) + ahead });
  return {
    // front foot (the left foot of a right-armer)
    front: [step(-1.64, -1.54, -0.1), step(-1.12, -1.02, -0.1),
            step(-0.62, -0.50, -0.1),                       // takes off for the leap
            { t0: -0.10, t1: 0.24, x: -0.02, dir: 10, z: pzAt(-0.10) + 0.48 },   // braced at release
            step(0.48, 0.62, -0.12), step(1.0, 99, -0.12)],
    // back foot
    back: [step(-1.90, -1.80, 0.1), step(-1.38, -1.28, 0.1), step(-0.86, -0.76, 0.1),
           step(-0.30, -0.08, 0.06, 70, 0),                 // lands side-on after the leap
           step(0.20, 0.36, 0.12), step(0.74, 99, 0.12)],
  };
}

// Where is a foot at time tau? Returns its ankle and toe direction.
function footAt(plants, tau) {
  const place = (p) => vec(p.x, 0.085, p.z);
  if (tau <= plants[0].t0) return { ankle: place(plants[0]), dir: plants[0].dir };
  for (let i = 0; i < plants.length; i++) {
    const p = plants[i];
    if (tau <= p.t1) return { ankle: place(p), dir: p.dir };          // planted
    const next = plants[i + 1];
    if (next && tau < next.t0) {                                       // in the air between two
      const f = (tau - p.t1) / (next.t0 - p.t1);
      const smooth = f * f * (3 - 2 * f);
      const ankle = vMix(place(p), place(next), smooth);
      ankle.y += 0.28 * Math.sin(Math.PI * f);                         // lift it up and over
      return { ankle, dir: p.dir + (next.dir - p.dir) * smooth };
    }
  }
  const last = plants[plants.length - 1];
  return { ankle: place(last), dir: last.dir };
}

// ---------- 4. One ball's bowler ----------
// Everything that's fixed for the ball: where the hips go over time, the
// footsteps, and the scale and position that put the hand on the release point.
let rig = null;

function makeRig(ball) {
  // Hip position down the pitch = add up speed × time in 5 ms steps (like a
  // running total). pz[i] is at tau = -2.5 + i × 0.005, with pz = 0 at release.
  const dt = 0.005, t0 = -2.5, steps = 1000;
  const pz = [0];
  for (let i = 1; i <= steps; i++) pz.push(pz[i - 1] + linear(SPEED_KEYS, t0 + (i - 0.5) * dt) * dt);
  const atRelease = pz[Math.round(-t0 / dt)];
  const pzAt = (tau) => {
    const i = Math.min(Math.max(Math.round((tau - t0) / dt), 0), steps);
    return pz[i] - atRelease;
  };

  const r = { ball, pzAt, plants: makePlants(pzAt), side: ball.rightArm ? 1 : -1 };
  // Fit the template to this ball: scale it so the hand at release is at the
  // right HEIGHT (taller bowlers release higher), then slide it so the hand is
  // at the right x and z. "k" is the scale (about 0.97–1.12).
  const hand = templatePose(r, 0, 0).bowlHand;
  r.k = ball.releaseY / hand.y;
  r.offX = ball.releaseX - r.side * r.k * hand.x;
  r.offZ = ball.releaseZ - r.k * hand.z;
  r.veerSide = Math.sign(ball.releaseX);   // which side of the stumps they're on
  return r;
}

// Template point → real position on the ground: scale, mirror for a
// left-armer, move into place, and add the sideways veer.
function toWorld(r, p, tau) {
  return vec(r.offX + r.side * r.k * p.x + r.veerSide * keyed(VEER_KEYS, tau),
             r.k * p.y, r.offZ + r.k * p.z);
}

// ---------- 5. The pose at time tau ----------
// appeal = 0..1: how far the arms have gone up in the appeal.
function templatePose(r, tau, appeal) {
  const pelvis = vec(0, keyed(HIP_KEYS, tau), r.pzAt(tau));
  const twist = keyed(TWIST_KEYS, tau) * DEG;
  const lean = keyed(LEAN_KEYS, tau) * DEG;
  const tilt = keyed(TILT_KEYS, tau) * DEG;

  // The trunk: straight up, leant forward and sideways
  const trunk = vNorm(vec(-Math.sin(tilt), Math.cos(tilt) * Math.cos(lean), Math.sin(lean)));
  const waist = walk(pelvis, [trunk, 0.15]);
  const chest = walk(pelvis, [trunk, 0.36]);
  const neck = walk(pelvis, [trunk, 0.56]);
  const head = walk(neck, [vNorm(vec(trunk.x, trunk.y, trunk.z + 0.15)), 0.21]);

  // Shoulders: a line from the bowling shoulder to the front one, turned by the
  // twist (side-on, the front shoulder points down the pitch)
  const across = vec(-Math.cos(twist), 0, Math.sin(twist));
  const lift = Math.sin(tilt) * 0.2;
  const bowlShoulder = walk(neck, [across, -0.2], [UP, lift - 0.03]);
  const frontShoulder = walk(neck, [across, 0.2], [UP, -lift - 0.03]);
  // Hips turn too, but only about half as much as the shoulders
  const hipTwist = twist * 0.6;
  const hipAcross = vec(-Math.cos(hipTwist), 0, Math.sin(hipTwist));
  const bowlHip = walk(pelvis, [hipAcross, -0.1], [UP, -0.03]);
  const frontHip = walk(pelvis, [hipAcross, 0.1], [UP, -0.03]);

  // Arms: a point on a circle round the shoulder, at the keyframed angle
  function armHand(shoulder, angleDeg, reach) {
    const a = angleDeg * DEG;
    return walk(shoulder, [vec(0, -Math.cos(a), -Math.sin(a)), reach]);
  }
  let bowlHand = armHand(bowlShoulder, keyed(BOWL_ARM_KEYS, tau) + armPump(tau), keyed(BOWL_REACH_KEYS, tau));
  bowlHand = walk(bowlHand, [vec(1, 0, 0), keyed(ACROSS_KEYS, tau)]);
  let frontHand = armHand(frontShoulder, keyed(FRONT_ARM_KEYS, tau) - armPump(tau), keyed(FRONT_REACH_KEYS, tau));
  if (appeal > 0) {
    // Howzat! Both arms up, a little wide
    bowlHand = vMix(bowlHand, walk(bowlShoulder, [UP, 0.56], [vec(1, 0, 0), 0.15]), appeal);
    frontHand = vMix(frontHand, walk(frontShoulder, [UP, 0.56], [vec(1, 0, 0), -0.15]), appeal);
  }
  const bowlElbow = bendJoint(bowlShoulder, bowlHand, BODY.upperArm, BODY.forearm, vec(0.5, 0, -1));
  const frontElbow = bendJoint(frontShoulder, frontHand, BODY.upperArm, BODY.forearm, vec(-0.5, 0, -1));

  // Legs: feet from the footsteps, knees from bendJoint (knees bend forwards, over the toes)
  function leg(hip, plants) {
    const f = footAt(plants, tau);
    const dir = vec(Math.sin(f.dir * DEG), 0, Math.cos(f.dir * DEG));
    const knee = bendJoint(hip, f.ankle, BODY.thigh, BODY.shin, dir);
    return {
      hip, knee, ankle: f.ankle,
      heel: walk(f.ankle, [dir, -0.06], [UP, -0.05]),
      toe: walk(f.ankle, [dir, 0.18], [UP, -0.06]),
    };
  }

  return {
    pelvis, waist, chest, neck, head, bowlShoulder, frontShoulder, bowlHip, frontHip,
    bowlElbow, bowlHand, frontElbow, frontHand,
    frontLeg: leg(frontHip, r.plants.front), backLeg: leg(bowlHip, r.plants.back),
  };
}

// The pose in real positions: every joint through toWorld()
function bowlerPose(ball, tau, appeal) {
  if (!rig || rig.ball !== ball) rig = makeRig(ball);
  const t = templatePose(rig, tau, appeal);
  const w = (p) => toWorld(rig, p, tau);
  const leg = (l) => ({ hip: w(l.hip), knee: w(l.knee), ankle: w(l.ankle), heel: w(l.heel), toe: w(l.toe) });
  const pose = {};
  for (const key in t) pose[key] = key.endsWith("Leg") ? leg(t[key]) : w(t[key]);
  return pose;
}

// ---------- 6. Drawing ----------
const HAIR = ["#3a2a1e", "#22170f", "#120b06"];
const BALL_RED = ["#d3263c", "#a3122a", "#5e0a18"];

// The body as a list of parts. Each part knows how far away it is, so we can
// sort them and draw the furthest first (the painter's algorithm again):
// the bowler's arms and legs pass in front of and behind each other.
function bowlerParts(p, holdingBall) {
  const parts = [];
  const add = (mid, draw) => parts.push({ depth: project(mid.x, mid.y, mid.z).depth, draw });
  for (const leg of [p.backLeg, p.frontLeg]) {
    add(leg.ankle, () => drawShoe(leg.heel, leg.toe));
    add(vMix(leg.knee, leg.ankle, 0.5), () => capsule(leg.knee, leg.ankle, 0.06, 0.045, KIT.trousers));
    add(vMix(leg.hip, leg.knee, 0.5), () => capsule(leg.hip, leg.knee, 0.085, 0.065, KIT.trousers));
  }
  add(p.pelvis, () => {
    capsule(p.bowlHip, p.frontHip, 0.11, 0.11, KIT.trousers);
    capsule(p.pelvis, p.chest, 0.13, 0.15, KIT.shirt);
    capsule(p.chest, walk(p.neck, [UP, -0.04]), 0.15, 0.12, KIT.shirt);
    capsule(p.bowlShoulder, p.frontShoulder, 0.065, 0.065, KIT.shirt);
    capsule(p.neck, walk(p.head, [UP, -0.08]), 0.05, 0.048, KIT.skin);
    sphere(p.head, 0.105, KIT.skin);
    sphere(walk(p.head, [UP, 0.025], [vec(0, 0, -1), 0.025]), 0.1, HAIR);   // we see the back of the head
  });
  for (const [shoulder, elbow, hand] of [[p.bowlShoulder, p.bowlElbow, p.bowlHand],
                                         [p.frontShoulder, p.frontElbow, p.frontHand]]) {
    add(vMix(shoulder, elbow, 0.5), () => drawUpperArm(shoulder, elbow));
    add(vMix(elbow, hand, 0.5), () => {
      capsule(elbow, hand, 0.038, 0.032, KIT.skin);
      sphere(hand, 0.045, KIT.skin);
    });
  }
  if (holdingBall) add(walk(p.bowlHand, [UP, 0.001]), () => sphere(p.bowlHand, BALL_RADIUS, BALL_RED));
  // Sort: biggest depth (furthest away) first. Like sorted(..., reverse=True) in Python.
  parts.sort((a, b) => b.depth - a.depth);
  return parts;
}

// The bowler's shadow, as one even patch (the same trick as batter.js):
// draw it solid onto a spare canvas, then lay that on the ground see-through.
const bowlerShadowCanvas = document.createElement("canvas");
function drawBowlerShadow(parts) {
  if (bowlerShadowCanvas.width !== canvas.width || bowlerShadowCanvas.height !== canvas.height) {
    bowlerShadowCanvas.width = canvas.width;
    bowlerShadowCanvas.height = canvas.height;
  }
  const shadowPen = bowlerShadowCanvas.getContext("2d");
  shadowPen.setTransform(1, 0, 0, 1, 0, 0);
  shadowPen.clearRect(0, 0, canvas.width, canvas.height);
  shadowPen.setTransform(ctx.getTransform());
  const realPen = pen;
  pen = shadowPen;
  castingShadow = true;
  for (const part of parts) part.draw();
  castingShadow = false;
  pen = realPen;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 0.42;
  ctx.drawImage(bowlerShadowCanvas, 0, 0);
  ctx.restore();
}

// Draw the bowler at time tau, with the near stumps in the right order:
// while the bowler is still behind us (z < 0) they're nearer than the stumps.
function drawBowler(ball, tau, appeal) {
  const p = bowlerPose(ball, tau, appeal);
  // Until the hips are well in front of our eyes, the bowler is (mostly) behind
  // us: draw nothing rather than odd pieces of a body very close up
  if (project(p.pelvis.x, p.pelvis.y, p.pelvis.z).depth < 1.3) {
    drawStumps(0);
    return;
  }
  const parts = bowlerParts(p, tau < 0);
  drawBowlerShadow(parts);
  const nearer = p.pelvis.z < 0;
  if (!nearer) {
    for (const part of parts) part.draw();
    drawStumps(0);
  } else {
    drawStumps(0);
    for (const part of parts) part.draw();
  }
}

// ---------- 7. The intro, and after release ----------
let intro = null;

// Called by game.js instead of bowling straight away. onRelease(time) is
// called at the exact moment of release, with that time in milliseconds, so
// game.js's clock (and the decision timer) lines up with the ball leaving the hand.
function playIntro(ball, onRelease) {
  stopIntro();
  rig = makeRig(ball);
  intro = { ball, onRelease, start: null, anim: requestAnimationFrame(introFrame) };
}

function stopIntro() {
  if (intro) cancelAnimationFrame(intro.anim);
  intro = null;
}

function introFrame(now) {
  if (intro.start === null) intro.start = now;
  const releaseAt = intro.start + (INTRO_PAUSE + INTRO_RUN) * 1000;
  if (now >= releaseAt) {
    const done = intro;
    intro = null;
    done.onRelease(releaseAt);   // game.js takes over from here
    return;
  }
  const tau = (now - releaseAt) / 1000;   // negative: seconds until release
  pen = ctx;
  ctx.drawImage(bgCanvas, 0, 0, width, height);
  drawStumpShadows(0);
  drawBowler(intro.ball, tau, 0);
  drawLabels(intro.ball);
  intro.anim = requestAnimationFrame(introFrame);
}

// game.js calls this every frame after release, on top of drawFrame():
// the follow-through, and the appeal once the ball hits the pad.
function drawBowlerAfterRelease(ball, t) {
  pen = ctx;
  const appeal = Math.min(Math.max((t - ball.impact.t - 0.05) / 0.3, 0), 1);
  drawBowler(ball, Math.min(t, 1.4), appeal);
  drawLabels(ball);
}
