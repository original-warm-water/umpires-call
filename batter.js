// batter.js — drawing the batter, as the umpire sees them from 23 m away.
//
// How it works, like a puppet:
//   1. batterPose() lists the JOINTS (ankles, knees, hips, shoulders, elbows,
//      hands, head) as real 3D points in metres, in a forward defensive pose.
//   2. Each body part is a rounded, tapered tube between two joints, a "capsule"
//      (a thigh goes from hip to knee, a forearm from elbow to hand).
//   3. project() from render.js turns each 3D joint into a screen point, so the
//      batter gets the right size and perspective for free, just like the stumps.
//
// Sizes are a real 1.80 m adult in real kit: shin and thigh about 45 cm each,
// pads about 22 cm wide, the bat 96 cm long and 10.8 cm wide (the legal limit).
//
// Left-handers are a mirror image. We write every x as "metres towards the
// batter's OFF side" and multiply by +1 or -1 at the end, so one pose works for both.

// ---------- 1. The kit ----------
// Each colour comes in three shades: [lit side, middle, shadow side].
// Shading every part from light to dark is what makes flat shapes look round.
const KIT = {
  shirt:    ["#fbf9f3", "#e3dfd3", "#a9a493"],   // cream "whites"
  trousers: ["#f4f1e7", "#d9d4c5", "#9f9a89"],
  pad:      ["#ffffff", "#e9ebec", "#aeb3b8"],   // pads are brighter white than the clothes
  glove:    ["#ffffff", "#e2e4e6", "#a6abb0"],
  shoe:     ["#ffffff", "#dddfe1", "#9ea3a8"],
  helmet:   ["#3a5689", "#1f3157", "#0d172b"],   // navy
  skin:     ["#c48a62", "#9c6644", "#6a412a"],
  willow:   ["#f0dcae", "#d8bd85", "#a8895a"],   // the bat's face
  grip:     ["#3a3a3a", "#202020", "#0c0c0c"],   // rubber handle grip
};
const PAD_LINE = "rgba(120, 128, 136, 0.55)";    // the stitched ridges down a pad
const SHADOW_COLOUR = "rgb(45, 34, 18)";

// While drawing the shadow, every part is flattened onto the ground with
// shadowOf() instead of project(), and filled in one flat colour.
let castingShadow = false;
function toScreen(p) {
  return castingShadow ? shadowOf(p.x, p.y, p.z) : project(p.x, p.y, p.z);
}

// ---------- 2. Small 3D helpers ----------
// A point is { x, y, z }. These are basic vector maths.
function add(p, dx, dy, dz) { return { x: p.x + dx, y: p.y + dy, z: p.z + dz }; }
function mix(p, q, f) {        // f = 0 gives p, f = 1 gives q, 0.5 the middle
  return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, z: p.z + (q.z - p.z) * f };
}

// ---------- 3. Shading ----------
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

// A thin line between two 3D points (pad ridges, helmet grille bars)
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

// ---------- 4. The pose: a forward defensive ----------
// All the joints, in metres. The pose is the SAME every ball: it comes from
// STANCE in physics.js. Only "shift" (a few cm sideways) changes.
// "side" turns our off-side-positive x into the real x.
function batterPose(ball) {
  const side = ball.rightHanded ? 1 : -1;            // +1: off side is on the right of the screen
  const P = (x, y, z) => ({ x: x * side, y, z });   // a point, with x measured towards the off side
  const shift = ball.batter.shift;
  const fx = STANCE.frontPadX + shift;               // front pad's line, in off-side metres
  const fz = STANCE.frontPadZ;                       // front face of the front pad
  const back = STANCE.backFootX + shift;             // back foot's line

  // Legs. The front leg has stepped down the pitch with the knee bent over the
  // toes; the back leg stays behind the crease, almost straight.
  const frontAnkle = P(fx, 0.10, fz + 0.08);
  const frontKnee = P(fx + 0.03, 0.50, fz - 0.03);
  const backAnkle = P(back, 0.10, STANCE.backFootZ);

  // Hips: between the feet, nearer the front foot because the weight goes forward.
  // The batter stands side-on, so the two hip joints are one behind the other.
  const hipX = fx * 0.55 + back * 0.45;
  const hips = P(hipX, 0.86, fz + 0.30);
  const frontHip = add(hips, -0.03 * side, 0, -0.10);
  const backHip = add(hips, 0.05 * side, 0, 0.10);
  const backKnee = P(back + 0.08, 0.47, (backHip.z + STANCE.backFootZ) / 2 - 0.03);

  // Body: leaning ~28° towards the bowler, so the head ends up over the front knee
  const waist = add(hips, 0.01 * side, 0.12, -0.06);
  const chest = add(hips, 0.02 * side, 0.32, -0.16);
  const neck = add(hips, 0.03 * side, 0.50, -0.27);
  const head = add(neck, 0.04 * side, 0.17, -0.09);
  // Side-on with the chest opened a little to the bowler: the front shoulder is
  // towards the bowler and slightly leg side, the back shoulder the other way.
  const frontShoulder = add(neck, -0.07 * side, -0.05, -0.15);
  const backShoulder = add(neck, 0.08 * side, -0.06, 0.15);

  // The bat comes down beside the front pad, on its off side, angled with the
  // handle forward. It's 4 cm behind the pad's face: the ball beat the bat.
  const batToe = P(fx + 0.20, 0.04, fz + 0.10);
  const batTop = P(fx + 0.14, 0.95, fz - 0.05);
  const topHand = mix(batToe, batTop, 0.90);          // top hand near the top of the handle
  const bottomHand = mix(batToe, batTop, 0.77);       // bottom hand just below it

  // Elbows: the front elbow is up and pointing down the pitch (good technique!),
  // the back arm hangs almost straight
  const frontElbow = add(mix(frontShoulder, topHand, 0.5), -0.02 * side, 0.03, -0.12);
  const backElbow = add(mix(backShoulder, bottomHand, 0.5), 0.04 * side, 0, 0.05);

  return {
    side, P, frontAnkle, frontKnee, backAnkle, backKnee, hips, frontHip, backHip,
    waist, chest, neck, head, frontShoulder, backShoulder,
    batToe, batTop, topHand, bottomHand, frontElbow, backElbow,
    // Feet: from the heel to the toes, which point to the off side and a bit forwards
    frontHeel: add(frontAnkle, -0.05 * side, -0.05, 0.06),
    frontToe: add(frontAnkle, 0.13 * side, -0.06, -0.13),
    backHeel: add(backAnkle, -0.06 * side, -0.02, 0.04),
    backToe: add(backAnkle, 0.17 * side, -0.07, -0.08),
  };
}

// ---------- 5. Body parts ----------
// A shoe: a dark sole under a white boot
function drawShoe(heel, toe) {
  capsule(add(heel, 0, -0.025, 0), add(toe, 0, -0.025, 0), 0.04, 0.035, ["#6b6f74", "#4a4e53", "#2c2f33"]);
  capsule(heel, toe, 0.05, 0.04, KIT.shoe);
}

// A batting pad, strapped on from the ankle to above the knee.
// It's a long padded shell with raised vertical ridges, a round knee roll,
// and a flap at the bottom that covers the top of the shoe.
function drawPad(ankle, knee, side) {
  const shin = { x: knee.x - ankle.x, y: knee.y - ankle.y, z: knee.z - ankle.z };
  const bottom = add(ankle, 0, -0.04, -0.04);                    // flap over the laces
  const top = add(knee, shin.x * 0.35, shin.y * 0.35, shin.z * 0.35); // ~15 cm above the knee
  const across = (dx) => ({ x: dx * side, y: 0, z: 0 });         // sideways across the pad

  capsule(bottom, top, 0.10, 0.11, KIT.pad);                     // the main shell
  // Three raised ridges running down the pad (the stitched "canes")
  for (const dx of [-0.05, 0, 0.05]) {
    const a = across(dx);
    line3d(add(bottom, a.x, 0.06, -0.01), add(top, a.x, -0.03, -0.01), 0.006, PAD_LINE);
  }
  // The knee roll: a fat padded bulge across the knee, slightly wider than the pad
  capsule(add(knee, -0.055 * side, 0, -0.03), add(knee, 0.055 * side, 0, -0.03), 0.055, 0.055, KIT.pad);
  // A rolled top edge
  capsule(add(top, -0.06 * side, 0, 0), add(top, 0.06 * side, 0, 0), 0.03, 0.03, KIT.pad);
}

// A glove: a padded white fist with darker finger rolls across it
function drawGlove(c, side) {
  sphere(c, 0.055, KIT.glove);
  for (const dy of [-0.02, 0.0, 0.02]) {
    line3d(add(c, -0.04 * side, dy, -0.03), add(c, 0.03 * side, dy, -0.03), 0.005, PAD_LINE);
  }
}

// The bat: willow blade from the toe up to the shoulders, then a thin handle
// with a black rubber grip. We see its face (the hitting side).
function drawBat(pose) {
  const shoulders = mix(pose.batToe, pose.batTop, 0.6);   // the blade is ~60% of the bat
  capsule(pose.batToe, shoulders, 0.054, 0.052, KIT.willow);
  capsule(add(shoulders, 0, -0.02, 0), pose.batTop, 0.018, 0.017, KIT.grip);
}

// The helmet, seen from the front because the batter is watching the ball.
// Navy shell, a peak (visor) sticking out over the eyes, and a steel grille in
// front of the face.
function drawHelmet(head) {
  sphere(head, 0.125, KIT.helmet);                         // the shell
  if (castingShadow) return;                               // no details in the shadow
  // Face, in shade under the peak, seen through the grille
  sphere(add(head, 0, -0.04, -0.06), 0.055, KIT.skin);
  // Ear guards on both sides
  sphere(add(head, -0.09, -0.04, 0), 0.04, KIT.helmet);
  sphere(add(head, 0.09, -0.04, 0), 0.04, KIT.helmet);
  // The peak: a darker band across the forehead
  capsule(add(head, -0.11, 0.03, -0.11), add(head, 0.11, 0.03, -0.11), 0.025, 0.025,
          ["#2c4373", "#15233f", "#0a1222"]);
  // The grille: steel bars from the peak down to the chin
  const steel = "#9aa3ad";
  for (const dy of [-0.03, -0.075]) {                      // two bars across
    line3d(add(head, -0.085, dy, -0.12), add(head, 0.085, dy, -0.12), 0.007, steel);
  }
  line3d(add(head, 0, 0.005, -0.125), add(head, 0, -0.115, -0.11), 0.007, steel);   // one down the middle
  line3d(add(head, -0.085, 0.005, -0.115), add(head, -0.06, -0.11, -0.1), 0.007, steel); // the sides
  line3d(add(head, 0.085, 0.005, -0.115), add(head, 0.06, -0.11, -0.1), 0.007, steel);
}

// ---------- 6. The whole batter ----------
// Painter's algorithm again: the parts furthest from the umpire first
// (back leg, back arm), then the body, bat, front leg, front arm, gloves, head.
function drawBatterBody(ball) {
  const b = batterPose(ball);
  const s = b.side;

  // Back leg (furthest away): shoe, thigh, then the pad over the shin
  drawShoe(b.backHeel, b.backToe);
  capsule(b.backHip, b.backKnee, 0.085, 0.065, KIT.trousers);
  drawPad(b.backAnkle, b.backKnee, s);

  // Back arm (long sleeves) — mostly hidden behind the body and bat
  capsule(b.backShoulder, b.backElbow, 0.05, 0.042, KIT.shirt);
  capsule(b.backElbow, b.bottomHand, 0.042, 0.035, KIT.shirt);

  // Body: trousers round the hips, shirt from the waist up, broad shoulders
  sphere(b.hips, 0.15, KIT.trousers);
  capsule(b.hips, b.frontHip, 0.14, 0.11, KIT.trousers);
  capsule(b.waist, b.chest, 0.145, 0.16, KIT.shirt);
  capsule(b.chest, b.neck, 0.16, 0.11, KIT.shirt);
  capsule(b.frontShoulder, b.backShoulder, 0.07, 0.07, KIT.shirt);

  // The bat, then the bottom hand's glove holding it
  drawBat(b);
  drawGlove(b.bottomHand, s);

  // Front leg (nearest): thigh, shoe, pad
  capsule(b.frontHip, b.frontKnee, 0.095, 0.07, KIT.trousers);
  drawShoe(b.frontHeel, b.frontToe);
  drawPad(b.frontAnkle, b.frontKnee, s);

  // Front arm: elbow up, reaching down to the top hand
  capsule(b.frontShoulder, b.frontElbow, 0.05, 0.043, KIT.shirt);
  capsule(b.frontElbow, b.topHand, 0.043, 0.036, KIT.shirt);
  drawGlove(b.topHand, s);

  // Neck and helmet
  capsule(b.neck, add(b.head, 0, -0.08, 0.02), 0.055, 0.05, KIT.skin);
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
