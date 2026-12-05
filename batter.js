// batter.js — drawing the batter, as the umpire sees them from 23 m away.
//
// Where the joints are (ankles, knees, hips, shoulders, elbows, hands, head)
// is worked out in physics.js (batterPose), because the ball needs to know
// where the pads are. This file only DRAWS a body around those joints:
//   - each body part is a rounded, tapered tube between two joints, a "capsule"
//     (a thigh goes from hip to knee, a forearm from elbow to hand)
//   - project() from render.js turns each 3D joint into a screen point, so the
//     batter gets the right size and perspective for free, just like the stumps
//   - every part is shaded light → dark across its width, which makes flat
//     shapes look round

// ---------- 1. The kit ----------
// Each colour comes in three shades: [lit side, middle, shadow side].
const KIT = {
  shirt:    ["#fdfcf7", "#e7e3d7", "#aaa595"],   // cream "whites"
  trousers: ["#f6f3ea", "#dbd6c8", "#9d988a"],
  pad:      ["#ffffff", "#eceef0", "#b1b6bb"],   // pads are brighter white than the clothes
  padRoll:  ["#ffffff", "#e4e7ea", "#a3a9af"],
  glove:    ["#ffffff", "#e6e8ea", "#a9aeb3"],
  shoe:     ["#ffffff", "#e0e2e4", "#a0a5aa"],
  sole:     ["#7b7f84", "#55595e", "#303337"],
  helmet:   ["#40609a", "#22365f", "#0e192f"],   // navy
  peak:     ["#2f4a7d", "#17264a", "#0a1224"],
  skin:     ["#c99068", "#a06a48", "#6b432c"],
  willow:   ["#f3e2b8", "#dcc28c", "#ad8e5e"],   // the bat's face
  batEdge:  ["#c9ab76", "#a8885a", "#7d6340"],   // the bat's thick edge, in shade
  grip:     ["#3d3d3d", "#232323", "#0d0d0d"],   // rubber handle grip
};
const STITCH = "rgba(125, 133, 141, 0.55)";     // ridges and straps on pads and gloves
const SHADOW_COLOUR = "rgb(45, 34, 18)";

// While drawing the shadow, every part is flattened onto the ground with
// shadowOf() instead of project(), and filled in one flat colour.
let castingShadow = false;
function toScreen(p) {
  return castingShadow ? shadowOf(p.x, p.y, p.z) : project(p.x, p.y, p.z);
}

// ---------- 2. Shading ----------
// The sun is behind the umpire's left shoulder, so on screen the light comes
// from the upper left. A gradient across each part goes from light (the edge
// facing the sun) to dark (the edge facing away).
function shading(p, q, r, colours) {
  if (castingShadow) return SHADOW_COLOUR;
  const len = Math.hypot(q.sx - p.sx, q.sy - p.sy);
  // n = a direction straight ACROSS the part (at right angles to it)
  let nx = -0.6, ny = -0.8;                          // a round blob: just "towards the light"
  if (len > 0.01) {
    nx = -(q.sy - p.sy) / len;
    ny = (q.sx - p.sx) / len;
    if (nx * -0.6 + ny * -0.8 < 0) { nx = -nx; ny = -ny; }   // point it at the light
  }
  const cx = (p.sx + q.sx) / 2, cy = (p.sy + q.sy) / 2;
  const g = pen.createLinearGradient(cx + nx * r, cy + ny * r, cx - nx * r, cy - ny * r);
  g.addColorStop(0, colours[0]);
  g.addColorStop(0.45, colours[1]);
  g.addColorStop(1, colours[2]);
  return g;
}

// ---------- 3. Shapes ----------
// A capsule: a tube from a to b, radius ra at a and rb at b, with rounded ends.
// On screen that's a half-circle at each end joined by two straight sides.
function capsule(a, b, ra, rb, colours) {
  const p = toScreen(a), q = toScreen(b);
  if (p.depth < 1 || q.depth < 1) return;
  const r1 = Math.max(ra * p.size, 0.5);
  const r2 = Math.max(rb * q.size, 0.5);
  const angle = Math.atan2(q.sy - p.sy, q.sx - p.sx);   // which way a → b points on screen
  pen.beginPath();
  pen.arc(q.sx, q.sy, r2, angle - Math.PI / 2, angle + Math.PI / 2);       // round end at b
  pen.arc(p.sx, p.sy, r1, angle + Math.PI / 2, angle + Math.PI * 1.5);     // round end at a
  pen.closePath();                                                         // the sides join up
  pen.fillStyle = shading(p, q, Math.max(r1, r2), colours);
  pen.fill();
}

// A round blob (a capsule with both ends in the same place)
function sphere(c, r, colours) {
  capsule(c, c, r, r, colours);
}

// A thin line between two 3D points (helmet grille bars)
function line3d(a, b, widthMetres, colour) {
  if (castingShadow) return;              // too thin to cast a shadow worth drawing
  const p = toScreen(a), q = toScreen(b);
  if (p.depth < 1 || q.depth < 1) return;
  pen.strokeStyle = colour;
  pen.lineWidth = Math.max(widthMetres * p.size, 0.5);
  pen.lineCap = "round";
  pen.beginPath();
  pen.moveTo(p.sx, p.sy);
  pen.lineTo(q.sx, q.sy);
  pen.stroke();
}

// Lines drawn ON a capsule, measured in fractions of its width on screen.
//   along(...): lines running from a to b (the ridges down a pad)
//   across(...): bands going round it at fractions of its length (straps)
function along(a, b, r, offsets, colour, widthMetres) {
  if (castingShadow) return;
  const p = toScreen(a), q = toScreen(b);
  const len = Math.hypot(q.sx - p.sx, q.sy - p.sy) || 1;
  const nx = -(q.sy - p.sy) / len, ny = (q.sx - p.sx) / len;
  pen.strokeStyle = colour;
  pen.lineWidth = Math.max(widthMetres * p.size, 0.4);
  for (const f of offsets) {
    pen.beginPath();
    pen.moveTo(p.sx + nx * f * r * p.size, p.sy + ny * f * r * p.size);
    pen.lineTo(q.sx + nx * f * r * q.size, q.sy + ny * f * r * q.size);
    pen.stroke();
  }
}
function across(a, b, r, fractions, colour, widthMetres) {
  if (castingShadow) return;
  const p = toScreen(a), q = toScreen(b);
  const len = Math.hypot(q.sx - p.sx, q.sy - p.sy) || 1;
  const nx = -(q.sy - p.sy) / len, ny = (q.sx - p.sx) / len;
  pen.strokeStyle = colour;
  pen.lineWidth = Math.max(widthMetres * p.size, 0.4);
  for (const f of fractions) {
    const cx = p.sx + (q.sx - p.sx) * f, cy = p.sy + (q.sy - p.sy) * f;
    const w = r * (p.size + (q.size - p.size) * f) * 0.95;
    pen.beginPath();
    pen.moveTo(cx - nx * w, cy - ny * w);
    pen.lineTo(cx + nx * w, cy + ny * w);
    pen.stroke();
  }
}

// ---------- 4. Body parts ----------
// A soft dark patch right under a shoe, where it presses on the ground.
// This "contact shadow" stops the batter looking like they float.
function footContact(heel, toe) {
  if (castingShadow) return;
  const p = project((heel.x + toe.x) / 2, 0, (heel.z + toe.z) / 2);
  const rx = Math.abs(project(toe.x, 0, toe.z).sx - project(heel.x, 0, heel.z).sx) / 2 + 0.06 * p.size;
  const glow = pen.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, rx);
  glow.addColorStop(0, "rgba(40, 30, 15, 0.45)");
  glow.addColorStop(1, "rgba(40, 30, 15, 0)");
  pen.fillStyle = glow;
  pen.beginPath();
  pen.ellipse(p.sx, p.sy, rx, rx * 0.3, 0, 0, Math.PI * 2);
  pen.fill();
}

// A cricket shoe: a dark rubber sole under a white leather upper
function drawShoe(heel, toe) {
  capsule(walk(heel, [UP, -0.03]), walk(toe, [UP, -0.02]), 0.035, 0.03, KIT.sole);
  capsule(heel, toe, 0.048, 0.04, KIT.shoe);
  capsule(heel, walk(heel, [vSub(toe, heel), 0.4], [UP, 0.03]), 0.045, 0.04, KIT.shoe);   // around the ankle
}

// A batting pad, strapped on from the top of the shoe to above the knee:
// a padded shell with raised vertical ridges ("canes"), three straps round
// the calf, a fat knee roll, and a rolled top edge.
function drawPad(ankle, knee, top) {
  const bottom = walk(ankle, [UP, -0.045]);              // flap over the laces
  capsule(bottom, top, 0.085, 0.095, KIT.pad);           // the main shell
  along(walk(bottom, [UP, 0.05]), walk(top, [UP, -0.04]), 0.09, [-0.5, 0, 0.5], STITCH, 0.006);
  across(bottom, knee, 0.09, [0.25, 0.6], "rgba(150, 157, 164, 0.8)", 0.02);   // straps
  across(knee, top, 0.095, [0.55], "rgba(150, 157, 164, 0.8)", 0.02);
  // Knee roll: a padded bulge across the knee, a little wider than the pad
  const kneeFront = walk(knee, [vec(0, 0, -1), 0.03]);
  capsule(walk(kneeFront, [vec(1, 0, 0), -0.05], [UP, 0.01]), walk(kneeFront, [vec(1, 0, 0), 0.05], [UP, 0.01]),
          0.055, 0.055, KIT.padRoll);
  // The rolled top edge
  capsule(walk(top, [vec(1, 0, 0), -0.06]), walk(top, [vec(1, 0, 0), 0.06]), 0.03, 0.03, KIT.padRoll);
}

// A batting glove: a padded white fist with ridged finger rolls
function drawGlove(c) {
  sphere(c, 0.055, KIT.glove);
  for (const dy of [-0.022, 0, 0.022]) {
    line3d(walk(c, [vec(1, 0, 0), -0.04], [UP, dy], [vec(0, 0, 1), -0.04]),
           walk(c, [vec(1, 0, 0), 0.03], [UP, dy], [vec(0, 0, 1), -0.04]), 0.005, STITCH);
  }
}

// The bat. Its face (the flat hitting side) points at the bowler, so the umpire
// sees the pale willow face, with the thick edge showing down one side in
// shade, a V-shaped splice where the handle goes into the blade, and the
// handle wrapped in a black rubber grip.
function drawBat(pose) {
  const edgeSide = vec(0.025 * pose.side, 0, 0.02);
  capsule(walk(pose.batToe, [edgeSide, 1]), walk(pose.batShoulder, [edgeSide, 1]), 0.04, 0.038, KIT.batEdge);
  capsule(pose.batToe, pose.batShoulder, 0.054, 0.052, KIT.willow);
  // Splice: a V of darker wood at the top of the blade
  const dir = vNorm(vSub(pose.batTop, pose.batToe));
  const vTip = walk(pose.batShoulder, [dir, -0.09]);
  line3d(vTip, walk(pose.batShoulder, [vec(1, 0, 0), -0.03]), 0.004, "rgba(120, 90, 50, 0.6)");
  line3d(vTip, walk(pose.batShoulder, [vec(1, 0, 0), 0.03]), 0.004, "rgba(120, 90, 50, 0.6)");
  capsule(walk(pose.batShoulder, [dir, -0.02]), pose.batTop, 0.018, 0.017, KIT.grip);
}

// The helmet, seen from the front because the batter is watching the bowler.
// A navy shell, a peak (visor) over the eyes that casts a shadow on the face,
// and a steel grille that sticks out in front of the face down to the chin.
function drawHelmet(head) {
  const fwd = vec(0, 0, -1), right = vec(1, 0, 0);     // the face points at the umpire
  capsule(walk(head, [UP, -0.06], [fwd, -0.05]), walk(head, [UP, -0.09], [fwd, -0.06]),
          0.08, 0.07, KIT.helmet);                     // neck guard at the back
  sphere(walk(head, [UP, 0.01]), 0.125, KIT.helmet);   // the shell
  if (castingShadow) return;                           // no details in the shadow
  sphere(walk(head, [right, -0.105], [UP, -0.035]), 0.035, KIT.helmet);   // ear pieces
  sphere(walk(head, [right, 0.105], [UP, -0.035]), 0.035, KIT.helmet);
  // The face, set back inside the helmet, darker near the top under the peak
  sphere(walk(head, [UP, -0.045], [fwd, 0.07]), 0.06, KIT.skin);
  capsule(walk(head, [right, -0.04], [UP, -0.005], [fwd, 0.11]),
          walk(head, [right, 0.04], [UP, -0.005], [fwd, 0.11]), 0.022, 0.022,
          ["rgba(30,20,12,0.55)", "rgba(30,20,12,0.5)", "rgba(30,20,12,0.45)"]);   // eyes in shadow
  // The peak: a band across the forehead, sticking out over the eyes
  capsule(walk(head, [right, -0.11], [UP, 0.035], [fwd, 0.1]),
          walk(head, [right, 0.11], [UP, 0.035], [fwd, 0.1]), 0.022, 0.022, KIT.peak);
  // The grille: two bars across, one down the middle, and the side bars
  const steel = "#a3acb6";
  for (const dy of [-0.04, -0.085]) {
    line3d(walk(head, [right, -0.085], [UP, dy], [fwd, 0.125]), walk(head, [right, 0.085], [UP, dy], [fwd, 0.125]), 0.007, steel);
  }
  line3d(walk(head, [UP, 0.01], [fwd, 0.13]), walk(head, [UP, -0.125], [fwd, 0.115]), 0.007, steel);
  for (const sx of [-0.09, 0.09]) {
    line3d(walk(head, [right, sx], [UP, 0.01], [fwd, 0.115]), walk(head, [right, sx * 0.6], [UP, -0.12], [fwd, 0.1]), 0.007, steel);
  }
  line3d(walk(head, [right, -0.055], [UP, -0.125], [fwd, 0.1]), walk(head, [right, 0.055], [UP, -0.125], [fwd, 0.1]), 0.007, steel);
}

// An arm: a short shirt sleeve, then the bare forearm down to the glove
function drawUpperArm(shoulder, elbow) {
  const sleeveEnd = vMix(shoulder, elbow, 0.7);
  capsule(sleeveEnd, elbow, 0.042, 0.038, KIT.skin);
  capsule(shoulder, sleeveEnd, 0.06, 0.05, KIT.shirt);
}
function drawForearm(elbow, hand) {
  capsule(elbow, vMix(elbow, hand, 0.85), 0.038, 0.03, KIT.skin);
}

// ---------- 5. The whole batter ----------
// Painter's algorithm again: the parts furthest from the umpire first
// (back leg, back arm), then the body, the bat, the front leg, the hands, the head.
function drawBatterBody(ball) {
  const b = ball.batter.pose;
  const s = b.side;
  const left = vec(-0.5 * s, 0, -0.85);      // roughly towards the batter's left (the bowler)

  footContact(b.backHeel, b.backToe);
  footContact(b.frontHeel, b.frontToe);

  // Back leg (furthest away): shoe, thigh, then the pad over the shin
  drawShoe(b.backHeel, b.backToe);
  capsule(b.backHip, b.backKnee, 0.09, 0.065, KIT.trousers);
  drawPad(b.backAnkle, b.backKnee, b.backPadTop);

  // Back upper arm, partly behind the body
  drawUpperArm(b.backShoulder, b.backElbow);

  // Trousers round the hips and seat
  capsule(b.backHip, b.frontHip, 0.12, 0.11, KIT.trousers);
  sphere(walk(b.pelvis, [UP, 0.02]), 0.14, KIT.trousers);

  // Shirt: a tapered chest from the waist up to broad, rounded shoulders
  capsule(b.waist, b.chest, 0.135, 0.155, KIT.shirt);
  capsule(b.chest, walk(b.neck, [UP, -0.05]), 0.155, 0.12, KIT.shirt);
  capsule(b.frontShoulder, b.backShoulder, 0.07, 0.07, KIT.shirt);
  // Collar: a small V of shade at the neck
  line3d(walk(b.neck, [UP, 0.01], [left, 0.03]), walk(b.neck, [UP, -0.07]), 0.008, "rgba(140, 134, 118, 0.7)");
  line3d(walk(b.neck, [UP, 0.01], [left, -0.03]), walk(b.neck, [UP, -0.07]), 0.008, "rgba(140, 134, 118, 0.7)");

  // Back forearm, in front of the body, reaching to the bottom hand
  drawForearm(b.backElbow, b.bottomHand);

  // The bat, toe on the ground by the back foot
  drawBat(b);

  // Front leg (nearest the umpire): thigh, shoe, pad
  capsule(b.frontHip, b.frontKnee, 0.095, 0.068, KIT.trousers);
  drawShoe(b.frontHeel, b.frontToe);
  drawPad(b.frontAnkle, b.frontKnee, b.frontPadTop);

  // Hands together on the handle, then the front arm over the top
  drawGlove(b.bottomHand);
  drawUpperArm(b.frontShoulder, b.frontElbow);
  drawForearm(b.frontElbow, b.topHand);
  drawGlove(b.topHand);

  // Neck and helmet
  capsule(walk(b.neck, [UP, -0.02]), walk(b.head, [UP, -0.1]), 0.05, 0.048, KIT.skin);
  drawHelmet(b.head);
}

// Draw the batter onto whichever canvas "pen" is (render.js sets it to the background)
function drawBatter(ball) {
  drawBatterBody(ball);
}

// The batter's shadow on the pitch. If we filled each part's shadow see-through
// one by one, places where parts overlap would come out darker. So we draw the
// whole shadow SOLID onto a spare canvas first, then lay that onto the ground
// see-through in one go: one even shadow.
const shadowCanvas = document.createElement("canvas");
function drawBatterShadow(ball) {
  shadowCanvas.width = bgCanvas.width;
  shadowCanvas.height = bgCanvas.height;
  const shadowPen = shadowCanvas.getContext("2d");
  shadowPen.setTransform(pen.getTransform());   // same pixel scaling as the screen

  const realPen = pen;
  pen = shadowPen;
  castingShadow = true;
  drawBatterBody(ball);
  castingShadow = false;
  pen = realPen;

  pen.save();
  pen.setTransform(1, 0, 0, 1, 0, 0);           // copy pixel for pixel
  pen.globalAlpha = 0.42;                        // same darkness as the stumps' shadows
  pen.drawImage(shadowCanvas, 0, 0);
  pen.restore();
}
