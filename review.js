// review.js: the third umpire's review, shown like a DRS replay on the
// stadium's giant screen.
//
// After you decide, the decision goes upstairs. This file plays the review on
// the canvas, drawn as a big screen inside a dark stadium:
//   - a header bar: "DECISION REVIEW", with your on-field decision in the corner
//   1. Intro: the last live frame, with "THIRD UMPIRE" sliding in
//   2. Ball-tracking in the UMPIRE'S VIEW: a glowing trail down the pitch,
//      markers where it PITCHED and where it hit the PAD, then the predicted
//      path (blue, dashed) on to the stumps
//   3. The same path in a SIDE VIEW, which shows its HEIGHT
//   4. The checks, one panel at a time: PITCHING, IMPACT, WICKETS (green/red)
//   5. The final decision in huge letters, and whether you were right
// Tap the canvas (or the Skip button) to jump straight to the end.
//
// The decision itself comes from reviewBall() in physics.js. This file only draws.
//
// Uses: physics.js (ballAt, timeAtZ, reviewBall, sizes), render.js (project,
// groundQuad, groundOval, drawLabels, renderBackground, canvas sizes).

// ---------- 0. Timing, in seconds ----------
const REVIEW_INTRO = 1.2;   // "THIRD UMPIRE" over the last live frame
const REVIEW_DRAW = 2.4;    // drawing the path, in each view
const REVIEW_HOLD = 0.5;    // pause on each finished view
const CHECK_GAP = 0.7;      // time between one check panel and the next
const CHECK_SLIDE = 0.35;   // how long a panel takes to slide in
const FINAL_ANIM = 0.7;     // the big OUT / NOT OUT landing

// When each part starts. Each one is "the start of the last part + how long it took".
const T_FRONT = REVIEW_INTRO;
const T_SIDE = T_FRONT + REVIEW_DRAW + REVIEW_HOLD;
const T_CHECKS = T_SIDE + REVIEW_DRAW + REVIEW_HOLD;
const T_FINAL = T_CHECKS + 3 * CHECK_GAP;          // 0.7 s after the third panel
const REVIEW_LENGTH = T_FINAL + FINAL_ANIM;        // about 10 seconds in all

// ---------- 0b. Colours and the font ----------
const TRACK_COLOUR = "#ffcf3f";       // the real path, up to the pad: a glowing gold
const PREDICTED_COLOUR = "#4fb3ff";   // where it would have gone: blue, dashed
const DRS_GREEN = "#1f8f3a", DRS_RED = "#c62f2b";   // green = makes it NOT OUT, red = points to OUT
const SCREEN_ACCENT = "#3fb950";      // the site's one accent colour (style.css --accent)
// One font for everything (the system font, as in style.css). Broadcast graphics
// use heavy, slanted capitals, so we ask for weight 800 and italic.
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
function font(size, weight = 800, italic = true) {
  return (italic ? "italic " : "") + weight + " " + Math.round(size) + "px " + FONT;
}

// The side view only shows the batter's end of the pitch: z from 12.6 m to 20.9 m.
// Every ball pitches somewhere between 13.1 m and 18.6 m, so the bounce,
// the pad and the stumps are always in the picture.
const SIDE_Z1 = 12.6, SIDE_Z2 = 20.9;

// The umpire's view in the review is ZOOMED IN on the batter's end, like a TV
// camera behind the bowler with a long lens: same place, same direction,
// just magnified, so the pitch marker and the impact are big enough to see.
// The point FOCUS_Z metres down the pitch goes to FOCUS_Y of the way down the picture.
const REVIEW_ZOOM = 4.5;
const FOCUS_Z = 17.0, FOCUS_Y = 0.6;

let review = null;   // the review that is playing (or finished)

// ---------- 1. Start, skip, stop ----------
// onDone(result) is called when the review has finished. Returns nothing:
// the result arrives through onDone, like a callback in Python.
function startReview(ball, onDone) {
  // A copy of what's on screen now, to show in the intro
  const snapshot = document.createElement("canvas");
  snapshot.width = canvas.width;
  snapshot.height = canvas.height;
  snapshot.getContext("2d").drawImage(canvas, 0, 0);

  review = { ball, result: reviewBall(ball), snapshot, onDone, startTime: null, elapsed: 0 };
  canvas.classList.add("big-screen", "skippable");   // style.css: glow, and a pointer to say "tap me"
  paintReviewBackground(ball);
  review.anim = requestAnimationFrame(reviewFrame);
}

// Skip: jump straight to the end. The next frame sees the review is over,
// draws the finished picture (all checks, the decision) and calls onDone,
// exactly as if you'd watched it all.
function skipReview() {
  if (review && review.elapsed < REVIEW_LENGTH) review.skipped = true;
}

function stopReview() {
  if (review) cancelAnimationFrame(review.anim);
  review = null;
  canvas.classList.remove("big-screen", "skippable");
}

// A tap anywhere on the big screen skips, like the button
canvas.addEventListener("click", skipReview);

// ---------- 2. Every frame ----------
function reviewFrame(now) {
  if (review.startTime === null) review.startTime = now;
  review.elapsed = review.skipped ? REVIEW_LENGTH : (now - review.startTime) / 1000;
  drawReviewFrame();
  if (review.elapsed < REVIEW_LENGTH) {
    review.anim = requestAnimationFrame(reviewFrame);
  } else {
    canvas.classList.remove("skippable");
    review.onDone(review.result);
  }
}

// Small maths helpers for animation
// clamp01 keeps a number between 0 and 1 (like numpy.clip(v, 0, 1)).
function clamp01(v) { return Math.min(Math.max(v, 0), 1); }
// "Ease out": starts fast and slows down at the end, so things glide into place
// instead of stopping dead. 0 → 0, 1 → 1, but 0.5 → 0.875.
function ease(v) { v = clamp01(v); return 1 - Math.pow(1 - v, 3); }

// What to draw at review.elapsed seconds. Also used to repaint after a resize.
function drawReviewFrame() {
  if (!review) return;
  pen = ctx;
  const L = review.layout = screenLayout();
  const e = review.elapsed;

  screenTransform();
  drawStadiumSurround();
  drawScreenFrame(L);

  // Everything on the screen itself is "clipped" to the screen's rectangle:
  // the canvas ignores any drawing outside it. save() remembers the settings
  // (including no clip), restore() puts them back.
  ctx.save();
  ctx.beginPath();
  ctx.rect(L.vp.x, L.vp.y, L.vp.w, L.vp.h);
  ctx.clip();
  drawScreenPicture(e);
  ctx.restore();

  drawScanlines(L);
  drawHeader(L, e);
  drawScreenBorder(L);
}

// What's on the screen at time e
function drawScreenPicture(e) {
  const ball = review.ball;
  const progress = (start) => clamp01((e - start) / REVIEW_DRAW);
  // Show the side view at the end only if the ball was going over the top:
  // that only shows from the side. Line, missing leg or off show from the front.
  const endOnSide = review.result.wickets.where === "going over";

  if (e < T_FRONT) {
    viewTransform(false);
    ctx.drawImage(review.snapshot, 0, 0, width, height);
    screenTransform();
    dim(0.35);
    drawLowerThird("THIRD UMPIRE", "Checking the LBW appeal", e - 0.25);
  } else if (e < T_SIDE) {
    drawTrackingFront(ball, progress(T_FRONT));
    drawViewCaption("UMPIRE'S VIEW");
  } else if (e < T_CHECKS) {
    drawTrackingSide(ball, progress(T_SIDE));
    drawViewCaption("SIDE VIEW");
  } else {
    if (endOnSide) drawTrackingSide(ball, 1);
    else drawTrackingFront(ball, 1);
    drawViewCaption(endOnSide ? "SIDE VIEW" : "UMPIRE'S VIEW");
    dim(0.6 * ease((e - T_CHECKS) / 0.4));   // darken the replay so the panels stand out
    drawChecksAndDecision(e);
  }

  // A quick dip to black at each cut, like a TV vision mixer.
  // Each cut is a moment; the screen is black right at it, fading over 0.25 s either side.
  const cuts = [0, T_FRONT, T_SIDE];
  if (!endOnSide) cuts.push(T_CHECKS);   // the end goes back to the umpire's view
  let black = 0;
  for (const c of cuts) black = Math.max(black, 1 - Math.abs(e - c) / 0.25);
  dim(black);

  if (e < REVIEW_LENGTH) drawSkipHint();
}

// ---------- 3. Where the screen is ----------
// The canvas is the stadium. The giant screen fills most of it, with a thin
// dark margin round the edge, a header bar at the top, and the picture below.
//   frame = the whole screen,  vp ("viewport") = the picture part under the header
function screenLayout() {
  const m = Math.round(Math.max(width * 0.03, 8));
  const header = Math.round(Math.min(Math.max(width * 0.085, 30), 44));
  const frame = { x: m, y: m, w: width - 2 * m, h: height - 2 * m };
  const vp = { x: frame.x, y: frame.y + header, w: frame.w, h: frame.h - header };
  // The replays were drawn for the whole canvas. To fit them in the picture we
  // shrink them by s, and line up their BOTTOM edges (the top, which is sky,
  // is what gets cut off).
  const s = vp.w / width;
  return { m, header, frame, vp, s, ox: vp.x, oy: vp.y + vp.h - height * s };
}

// Canvas "transforms": a rule the canvas applies to every point we draw,
//   real pixel = point × scale + shift
// so the same drawing code can land anywhere, at any size.
// Plain screen: just the phone's pixel density (as in render.js's resize()).
function screenTransform() {
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
// Inside the picture: shrink by s and move into place, and optionally zoom in
// too (both sums combined into one: zoom first, then fit into the screen).
function viewTransform(zoomOn) {
  const L = review.layout, dpr = window.devicePixelRatio || 1;
  const z = zoomOn ? REVIEW_ZOOM : 1;
  const sh = zoomOn ? zoomShift() : { x: 0, y: 0 };
  ctx.setTransform(dpr * L.s * z, 0, 0, dpr * L.s * z,
                   dpr * (L.s * sh.x + L.ox), dpr * (L.s * sh.y + L.oy));
}

// Zooming the umpire's view: we don't change any of render.js's maths. We draw
// exactly as before, but tell the canvas to magnify everything by REVIEW_ZOOM
// and slide it so the focus point lands where we want:
//   zoomed point = normal point × zoom + shift
function zoomShift() {
  const f = project(0, 0, FOCUS_Z);   // where the focus point is without zoom
  return { x: width / 2 - f.sx * REVIEW_ZOOM, y: height * FOCUS_Y - f.sy * REVIEW_ZOOM };
}
// The same sum by hand, for labels: we want the text itself NOT magnified
function zoomed(p) {
  const s = zoomShift();
  return { sx: p.sx * REVIEW_ZOOM + s.x, sy: p.sy * REVIEW_ZOOM + s.y, size: p.size * REVIEW_ZOOM };
}

// The ground with no batter (ball-tracking removes them), zoomed in.
// Painted once onto render.js's background canvas, at the full canvas size.
function paintReviewBackground(ball) {
  const dpr = window.devicePixelRatio || 1;
  const s = zoomShift();
  bgCtx.setTransform(dpr * REVIEW_ZOOM, 0, 0, dpr * REVIEW_ZOOM, dpr * s.x, dpr * s.y);
  renderBackground(ball, false);
  bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// ---------- 4. The stadium and the screen itself ----------
// The dark stadium around the screen, with a faint glow from floodlights above
function drawStadiumSurround() {
  ctx.fillStyle = "#05070b";
  ctx.fillRect(0, 0, width, height);
  for (const x of [0, width]) {
    const g = ctx.createRadialGradient(x, 0, 0, x, 0, width * 0.6);
    g.addColorStop(0, "rgba(255, 244, 214, 0.10)");
    g.addColorStop(1, "rgba(255, 244, 214, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }
}

// A rectangle with rounded corners, as a path (fill or stroke it afterwards)
function roundRectPath(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// The screen's black panel, with light spilling out round it (the "glow").
// shadowBlur makes the canvas draw a blurred copy of the shape behind it.
// It's measured in real pixels, so we multiply by the pixel density.
function drawScreenFrame(L) {
  const dpr = window.devicePixelRatio || 1;
  const f = L.frame;
  ctx.save();
  ctx.shadowColor = "rgba(110, 180, 255, 0.45)";
  ctx.shadowBlur = 22 * dpr;
  ctx.fillStyle = "#000000";
  roundRectPath(f.x - 3, f.y - 3, f.w + 6, f.h + 6, 7);
  ctx.fill();
  ctx.restore();
}

// The thin metal frame, drawn last, on top of the edges of the picture
function drawScreenBorder(L) {
  const f = L.frame;
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#2b313b";
  roundRectPath(f.x - 1.5, f.y - 1.5, f.w + 3, f.h + 3, 6);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  roundRectPath(f.x + 0.5, f.y + 0.5, f.w - 1, f.h - 1, 5);
  ctx.stroke();
}

// Giant screens are made of LED rows: very faint dark lines every 3 pixels.
// A "pattern" is a tiny picture the canvas repeats like wallpaper. Made once.
let scanPattern = null;
function drawScanlines(L) {
  if (!scanPattern) {
    const tile = document.createElement("canvas");
    tile.width = 1;
    tile.height = 3;
    const t = tile.getContext("2d");
    t.fillStyle = "rgba(0, 0, 0, 0.16)";
    t.fillRect(0, 2, 1, 1);
    scanPattern = ctx.createPattern(tile, "repeat");
  }
  ctx.fillStyle = scanPattern;
  ctx.fillRect(L.frame.x, L.frame.y, L.frame.w, L.frame.h);
}

// Darken the picture by a fraction (0 = not at all, 1 = black)
function dim(amount) {
  if (amount <= 0) return;
  screenTransform();
  const vp = review.layout.vp;
  ctx.fillStyle = "rgba(0, 0, 0, " + Math.min(amount, 1) + ")";
  ctx.fillRect(vp.x, vp.y, vp.w, vp.h);
}

// ---------- 5. The header bar ----------
// "DECISION REVIEW" on the left, the on-field decision (yours) on the right.
// It slides down from the top in the first 0.45 s.
function drawHeader(L, e) {
  const f = L.frame, h = L.header;
  const slide = ease(e / 0.45);

  // The bar itself: a dark blue gradient with an accent line along the bottom
  ctx.save();
  ctx.beginPath();
  ctx.rect(f.x, f.y, f.w, h);
  ctx.clip();
  const y = f.y - (1 - slide) * h;    // starts above the screen, slides down
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, "#16294a");
  g.addColorStop(1, "#0a1428");
  ctx.fillStyle = g;
  ctx.fillRect(f.x, y, f.w, h);
  ctx.fillStyle = SCREEN_ACCENT;
  ctx.fillRect(f.x, y + h - 2, f.w, 2);

  // A slanted accent flash at the start, then the title
  const pad = Math.round(h * 0.35);
  ctx.beginPath();
  ctx.moveTo(f.x + pad, y + h * 0.25);
  ctx.lineTo(f.x + pad + h * 0.3, y + h * 0.25);
  ctx.lineTo(f.x + pad + h * 0.18, y + h * 0.75);
  ctx.lineTo(f.x + pad - h * 0.12, y + h * 0.75);
  ctx.closePath();
  ctx.fill();

  // The on-field decision box, right-hand corner
  const yours = review.ball.decision === null ? "NONE" : review.ball.decision;
  const labelSize = h * 0.27, valueSize = h * 0.4;
  ctx.font = font(labelSize, 700, false);
  const labelW = ctx.measureText("ON-FIELD").width;
  ctx.font = font(valueSize);
  const valueW = ctx.measureText(yours).width;
  const boxH = h * 0.62, boxW = labelW + valueW + h * 0.75;
  const boxX = f.x + f.w - pad - boxW, boxY = y + (h - 2 - boxH) / 2;
  ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
  ctx.lineWidth = 1;
  ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxW - 1, boxH - 1);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#9fb1c9";
  ctx.font = font(labelSize, 700, false);
  ctx.fillText("ON-FIELD", boxX + h * 0.25, boxY + boxH / 2);
  ctx.fillStyle = "#ffffff";
  ctx.font = font(valueSize);
  ctx.fillText(yours, boxX + h * 0.5 + labelW, boxY + boxH / 2 + 0.5);

  // The title, shrunk if a narrow phone doesn't leave room for it
  const titleX = f.x + pad + h * 0.45;
  const room = boxX - titleX - h * 0.3;
  let titleSize = h * 0.46;
  ctx.font = font(titleSize);
  const titleW = ctx.measureText("DECISION REVIEW").width;
  if (titleW > room) titleSize *= room / titleW;
  ctx.font = font(titleSize);
  ctx.fillStyle = "#ffffff";
  ctx.fillText("DECISION REVIEW", titleX, y + (h - 2) / 2 + 0.5);
  ctx.textBaseline = "alphabetic";   // put it back as the rest of the drawing expects
  ctx.restore();
}

// ---------- 6. Captions and labels on the screen ----------
// "THIRD UMPIRE" sliding in from the left, low on the screen. t = seconds since it started.
function drawLowerThird(big, small, t) {
  const vp = review.layout.vp;
  const a = ease(t / 0.4);
  if (a <= 0) return;
  const h = Math.min(Math.max(vp.w * 0.15, 52), 76);
  const w = Math.min(vp.w * 0.8, 380);
  const x = vp.x + vp.w * 0.06 - (1 - a) * 60, y = vp.y + vp.h * 0.62;
  ctx.globalAlpha = a;
  ctx.fillStyle = "rgba(8, 16, 32, 0.92)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = SCREEN_ACCENT;
  ctx.fillRect(x, y, 5, h);
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = font(h * 0.38);
  ctx.fillText(big, x + 18, y + h * 0.5);
  ctx.fillStyle = "#9fb1c9";
  ctx.font = font(h * 0.22, 600, false);
  ctx.fillText(small, x + 18, y + h * 0.8);
  ctx.globalAlpha = 1;
}

// Which view it is, top left of the picture: "BALL TRACKING | UMPIRE'S VIEW"
function drawViewCaption(text) {
  screenTransform();
  const vp = review.layout.vp;
  const size = Math.min(Math.max(vp.w * 0.028, 10), 13);
  const x = vp.x + 10, y = vp.y + 10, h = size * 2;
  ctx.font = font(size, 800, false);
  const w1 = ctx.measureText("BALL TRACKING").width + size;
  ctx.font = font(size, 700, false);
  const w2 = ctx.measureText(text).width + size;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = SCREEN_ACCENT;
  ctx.fillRect(x, y, w1, h);
  ctx.fillStyle = "rgba(8, 16, 32, 0.85)";
  ctx.fillRect(x + w1, y, w2, h);
  ctx.fillStyle = "#06100a";
  ctx.font = font(size, 800, false);
  ctx.fillText("BALL TRACKING", x + size / 2, y + h / 2);
  ctx.fillStyle = "#ffffff";
  ctx.font = font(size, 700, false);
  ctx.fillText(text, x + w1 + size / 2, y + h / 2);
  ctx.textBaseline = "alphabetic";
}

// "TAP TO SKIP", bottom right, while the review is playing
function drawSkipHint() {
  screenTransform();
  const vp = review.layout.vp;
  ctx.font = font(11, 700, false);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
  ctx.fillText("TAP TO SKIP ›", vp.x + vp.w - 10, vp.y + vp.h - 10);
}

// A broadcast-style tag on the replay: a dark box with a coloured edge
function drawTag(text, x, y, colour) {
  ctx.font = font(11, 800, false);
  const w = ctx.measureText(text).width + 12, h = 17;
  ctx.fillStyle = "rgba(8, 16, 32, 0.85)";
  ctx.fillRect(x - w / 2, y - h / 2, w, h);
  ctx.fillStyle = colour;
  ctx.fillRect(x - w / 2, y + h / 2 - 2, w, 2);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5);
  ctx.textBaseline = "alphabetic";
}

// A glowing ring round a point (the pad impact, the ball at the stumps)
function drawRing(x, y, r, colour) {
  const dpr = window.devicePixelRatio || 1;
  ctx.save();
  ctx.shadowColor = colour;
  ctx.shadowBlur = 10 * dpr;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// ---------- 7. The tracked path ----------
// Ball-tracking's path is ballAt() from physics.js: where the ball goes if
// nothing is in the way. Up to the pad that IS where it went; after the pad
// it's the prediction. Sampled every 10 cm down the pitch, plus the exact
// bounce and impact, so the corners land in the right place.
function trackedPoints(ball, zFrom, zTo) {
  const zs = [];
  for (let z = zFrom; z < zTo; z += 0.1) zs.push(z);
  zs.push(zTo);
  for (const z of [ball.pitchZ, ball.impact.z]) if (z > zFrom && z < zTo) zs.push(z);
  zs.sort((a, b) => a - b);        // numbers in order (JS sorts as TEXT without this!)
  return zs.map(z => ({ ...ballAt(ball, timeAtZ(ball, z)), z }));
}

// How far down the pitch the drawing has got, for a progress from 0 to 1
function zAtProgress(zStart, progress) {
  return zStart + (PITCH_LENGTH - zStart) * progress;
}

// Draw the trail through some points, in whichever view.
//   toScreen(point) → { sx, sy, w }: where the point goes, and how wide the
//     ball is there (in the current transform's units)
//   nearFirst: true if earlier points are NEARER us (the umpire's view), so they
//     must be drawn last to go on top (the painter's algorithm)
// The real path is gold with a glow; after the pad, the prediction is blue and dashed.
function drawTrail(ball, points, toScreen, nearFirst, glowPx) {
  const real = points.filter(p => p.z <= ball.impact.z + 0.001);
  const predicted = points.filter(p => p.z >= ball.impact.z - 0.001);
  const dpr = window.devicePixelRatio || 1;
  const screen = points.map(toScreen);
  const realS = screen.slice(0, real.length);
  const predS = screen.slice(screen.length - predicted.length);

  // A line through a list of screen points
  function pathThrough(list) {
    ctx.beginPath();
    ctx.moveTo(list[0].sx, list[0].sy);
    for (const p of list) ctx.lineTo(p.sx, p.sy);
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // 1. The glow: each section once, slightly wider, see-through, with a blur
  ctx.save();
  ctx.shadowBlur = glowPx * dpr;
  ctx.globalAlpha = 0.55;
  if (predS.length > 1) {
    ctx.shadowColor = ctx.strokeStyle = PREDICTED_COLOUR;
    ctx.lineWidth = predS[predS.length - 1].w * 1.4;
    pathThrough(predS);
    ctx.stroke();
  }
  if (realS.length > 1) {
    ctx.shadowColor = ctx.strokeStyle = TRACK_COLOUR;
    ctx.lineWidth = realS[realS.length - 1].w * 1.4;
    pathThrough(realS);
    ctx.stroke();
  }
  ctx.restore();

  // 2. The prediction: one dashed line, as wide as the ball at the stumps.
  // It's further away than all of the real path, so it goes underneath.
  if (predS.length > 1) {
    const w = predS[predS.length - 1].w;
    ctx.setLineDash([w * 1.6, w * 1.2]);
    ctx.lineCap = "butt";
    ctx.strokeStyle = PREDICTED_COLOUR;
    ctx.lineWidth = w;
    pathThrough(predS);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = "round";
  }

  // 3. The real path, a short piece at a time, because its width changes with
  // distance. Gold tube, then a thin bright core down the middle so it looks lit.
  const order = [];
  for (let i = 1; i < realS.length; i++) order.push(i);
  if (nearFirst) order.reverse();          // far pieces first
  for (const pass of [{ colour: TRACK_COLOUR, k: 1 }, { colour: "rgba(255, 250, 225, 0.85)", k: 0.35 }]) {
    ctx.strokeStyle = pass.colour;
    for (const i of order) {
      const a = realS[i - 1], b = realS[i];
      ctx.lineWidth = b.w * pass.k;
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
  }
}

// ---------- 8. Umpire's view ----------
function drawTrackingFront(ball, progress) {
  viewTransform(false);
  ctx.drawImage(bgCanvas, 0, 0, width, height);   // already zoomed
  viewTransform(true);

  // The "wicket to wicket" zone: a strip as wide as the stumps, down the
  // whole pitch. If any part of the ball's marker touches it, it's in line.
  groundQuad(-WICKET_HALF_WIDTH, 0, WICKET_HALF_WIDTH, PITCH_LENGTH, "rgba(255, 255, 255, 0.13)");

  const zNow = zAtProgress(ball.releaseZ, progress);
  const points = trackedPoints(ball, ball.releaseZ, zNow);
  // Its width is the ball's width at that distance (but at least 2 px before the zoom)
  drawTrail(ball, points, p => {
    const s = project(p.x, p.y, p.z);
    return { sx: s.sx, sy: s.sy, w: Math.max(BALL_RADIUS * 2 * s.size, 2) };
  }, true, 12);

  // The pitch marker lies flat on the ground, so it's drawn zoomed too
  if (zNow >= ball.pitchZ) {
    groundOval(ball.pitchX, ball.pitchZ, BALL_RADIUS * 2.2, BALL_RADIUS * 2.2, "rgba(255, 255, 255, 0.35)");
    groundOval(ball.pitchX, ball.pitchZ, BALL_RADIUS * 1.3, BALL_RADIUS * 1.3, "#ffffff");
  }
  viewTransform(false);    // back to normal for the rings and text

  if (zNow >= ball.pitchZ) {
    const p = zoomed(project(ball.pitchX, 0, ball.pitchZ));
    drawTag("PITCHED", p.sx, p.sy + 20, TRACK_COLOUR);
  }
  if (zNow >= ball.impact.z) {
    const p = zoomed(project(ball.impact.x, ball.impact.y, ball.impact.z));
    const r = Math.max(BALL_RADIUS * 1.7 * p.size, 6);
    drawRing(p.sx, p.sy, r, "#ffffff");
    drawTag("PAD", p.sx, p.sy - r - 14, "#ffffff");
  }
  if (progress >= 1) {
    const s = ball.wouldHaveGone.atStumps;
    const p = zoomed(project(s.x, s.y, PITCH_LENGTH));
    drawRing(p.sx, p.sy, Math.max(BALL_RADIUS * 1.7 * p.size, 6), PREDICTED_COLOUR);
  }
  drawLabels(ball);       // render.js: LEG / OFF along the bottom
}

// ---------- 9. Side view ----------
// The maths: the umpire's view uses PERSPECTIVE (divide by distance), but the
// side view uses the simplest projection there is, ORTHOGRAPHIC:
//   - throw away x (sideways). Seen from square of the wicket, sideways is
//     towards or away from you, so you can't see it.
//   - z (down the pitch) becomes screen x, and y (height) becomes screen y.
//   - both use the SAME scale k, in pixels per metre, so nothing is stretched:
//     a 71 cm stump and a 71 cm bounce look the same height.
//     screen x = (z - SIDE_Z1) · k
//     screen y = groundY - y · k        (minus: screen y grows downwards)
// No division by distance, so the path's shape is exactly the physics:
// a straight line sideways and a parabola (y = u·t - ½·g·t²) in height.
// That's why the two views together tell you everything: the front view gives
// the LINE (x), the side view gives the HEIGHT (y).
function sideScale() { return width / (SIDE_Z2 - SIDE_Z1); }
function sideGroundY() { return height * 0.75; }
function side(z, y) {
  const k = sideScale();
  return { sx: (z - SIDE_Z1) * k, sy: sideGroundY() - y * k };
}

function drawTrackingSide(ball, progress) {
  viewTransform(false);
  const k = sideScale(), groundY = sideGroundY();

  // Night sky, grass, and the pitch seen edge-on as a thin strip
  const sky = ctx.createLinearGradient(0, 0, 0, groundY);
  sky.addColorStop(0, "#0b1526");
  sky.addColorStop(1, "#2a4566");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, groundY);
  ctx.fillStyle = "#2f6a33";
  ctx.fillRect(0, groundY, width, height - groundY);
  ctx.fillStyle = "#c9b48a";
  ctx.fillRect(0, groundY, side(PITCH_LENGTH + 1.22 + 0.3, 0).sx, 6);

  // A marker every metre along the ground, and the popping crease
  ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
  for (let z = Math.ceil(SIDE_Z1); z <= PITCH_LENGTH; z++) {
    const p = side(z, 0);
    ctx.fillRect(p.sx - 0.5, groundY + 6, 1, 5);
  }
  const crease = side(PITCH_LENGTH - CREASE_GAP, 0);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(crease.sx - 1, groundY, 2, 6);

  // Stump height, as a dashed line across the picture: anything passing
  // above it (plus the ball's radius) is going over
  const top = side(PITCH_LENGTH, WICKET_TOP);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(0, top.sy);
  ctx.lineTo(width, top.sy);
  ctx.stroke();
  ctx.setLineDash([]);

  // The stumps, side-on: all three line up behind each other, so it's one
  // 3.8 cm wide post (at least 3 px so you can see it), with the bails on top
  const stumpW = Math.max(STUMP_THICKNESS * k, 3);
  const base = side(PITCH_LENGTH, 0), stumpTop = side(PITCH_LENGTH, STUMP_HEIGHT);
  ctx.fillStyle = "#d9bd8f";
  ctx.fillRect(base.sx - stumpW / 2, stumpTop.sy, stumpW, base.sy - stumpTop.sy);
  ctx.fillStyle = "#9c784c";
  ctx.fillRect(base.sx - stumpW / 2 - 2, top.sy, stumpW + 4, stumpTop.sy - top.sy + 1);

  // The trail: the same tracked points, through the side projection.
  // Orthographic, so the width is the ball's real width at every point.
  const zNow = zAtProgress(SIDE_Z1, progress);
  const points = trackedPoints(ball, SIDE_Z1, zNow);
  const w = Math.max(BALL_RADIUS * 2 * k, 2);
  drawTrail(ball, points, p => ({ ...side(p.z, p.y), w }), false, 14);

  const ringR = Math.max(BALL_RADIUS * 1.7 * k, 6);
  if (zNow >= ball.pitchZ) {
    const p = side(ball.pitchZ, 0);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(p.sx, p.sy, ringR, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    drawTag("PITCHED", p.sx, p.sy + 22, TRACK_COLOUR);
  }
  if (zNow >= ball.impact.z) {
    const p = side(ball.impact.z, ball.impact.y);
    drawRing(p.sx, p.sy, ringR, "#ffffff");
    drawTag("PAD · " + Math.round(ball.impact.y * 100) + " CM UP", p.sx, p.sy - ringR - 14, "#ffffff");
  }
  if (progress >= 1) {
    const s = ball.wouldHaveGone.atStumps;
    const p = side(PITCH_LENGTH, s.y);
    drawRing(p.sx, p.sy, ringR, PREDICTED_COLOUR);
  }
}

// ---------- 10. The checks and the final decision ----------
// The three checks, one at a time, like the TV graphic:
//   Green = this check makes it NOT OUT (rules 1, 2 and 3 from CLAUDE.md).
//   Red   = this check points to OUT.
// So a ball is OUT only when all three are red; any green means NOT OUT.
// drsChecks lists them in TV order (wickets at the top). game.js uses it too.
function drsChecks(result) {
  return [
    { key: "wickets", label: "WICKETS",
      value: result.wickets.hitting ? "HITTING" : "MISSING", notOut: !result.wickets.hitting },
    { key: "impact", label: "IMPACT",
      value: result.impact.toUpperCase(), notOut: result.impact !== "in line" },
    { key: "pitching", label: "PITCHING",
      value: result.pitching.toUpperCase(), notOut: result.pitching === "outside leg" },
  ];
}

// The panels, then the big decision, as one block in the middle of the screen.
// On the big screen they come in the order the ball got there: pitching, impact, wickets.
function drawChecksAndDecision(e) {
  screenTransform();
  const vp = review.layout.vp;
  const panelW = Math.min(vp.w * 0.84, 400);
  const panelH = Math.min(Math.max(vp.w * 0.1, 32), 46);
  const gap = Math.round(panelH * 0.18);
  const slabH = Math.min(Math.max(vp.h * 0.28, 80), 150);
  const lineH = Math.min(Math.max(vp.w * 0.06, 18), 28);
  const total = 3 * panelH + 2 * gap + gap * 3 + slabH + gap * 2 + lineH;
  const x = vp.x + (vp.w - panelW) / 2;
  // Centred, but never up over the "BALL TRACKING" caption in the top left
  const captionBottom = 10 + 2 * Math.min(Math.max(vp.w * 0.028, 10), 13) + gap;
  let y = vp.y + Math.max((vp.h - total) / 2 - lineH * 0.5, captionBottom);

  const checks = drsChecks(review.result);
  ["pitching", "impact", "wickets"].forEach((key, i) => {
    const c = checks.find(c => c.key === key);    // find = the first item where this is true
    const a = ease((e - T_CHECKS - i * CHECK_GAP) / CHECK_SLIDE);
    if (a > 0) drawCheckPanel(x - (1 - a) * 50, y, panelW, panelH, c, a);
    y += panelH + gap;
  });

  if (e >= T_FINAL) drawFinalDecision(e - T_FINAL, vp, y + gap * 2, slabH, lineH);
}

// One panel: the name in a dark box, the result in a green or red box
function drawCheckPanel(x, y, w, h, check, alpha) {
  const labelW = w * 0.42;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "#0a1428";
  ctx.fillRect(x, y, labelW, h);
  ctx.fillStyle = SCREEN_ACCENT;
  ctx.fillRect(x, y, 4, h);
  const colour = check.notOut ? DRS_GREEN : DRS_RED;
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, colour);
  g.addColorStop(1, shade(colour));
  ctx.fillStyle = g;
  ctx.fillRect(x + labelW, y, w - labelW, h);
  ctx.fillStyle = "rgba(255, 255, 255, 0.18)";          // a thin lit edge along the top
  ctx.fillRect(x, y, w, 1);

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#c9d6e8";
  ctx.font = font(h * 0.36);
  ctx.fillText(check.label, x + h * 0.4, y + h / 2 + 1);
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = font(h * 0.42);
  ctx.fillText(check.value, x + labelW + (w - labelW) / 2, y + h / 2 + 1);
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha = 1;
}

// A darker version of a "#rrggbb" colour, for the bottom of a gradient.
// parseInt(text, 16) reads hexadecimal, like int(text, 16) in Python.
function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;   // >> and & pick out each byte
  return "rgb(" + Math.round(r * 0.6) + "," + Math.round(g * 0.6) + "," + Math.round(b * 0.6) + ")";
}

// OUT or NOT OUT in huge letters, landing with a little zoom, then
// "You were RIGHT / WRONG" underneath. t = seconds since it started.
function drawFinalDecision(t, vp, top, slabH, lineH) {
  const result = review.result;
  const right = review.ball.decision === result.decision;   // same test as game.js
  const a = ease(t / 0.35);
  const grow = 1 + 0.25 * (1 - a);        // starts 25% too big and settles to normal size
  const slabW = Math.min(vp.w * 0.9, 440);
  const cx = vp.x + vp.w / 2, cy = top + slabH / 2;

  // translate + scale: draw around (0, 0) and let the canvas move and grow it
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(cx, cy);
  ctx.scale(grow, grow);
  const colour = result.out ? DRS_RED : DRS_GREEN;
  const g = ctx.createLinearGradient(0, -slabH / 2, 0, slabH / 2);
  g.addColorStop(0, colour);
  g.addColorStop(1, shade(colour));
  ctx.shadowColor = colour;
  ctx.shadowBlur = 24 * (window.devicePixelRatio || 1);
  ctx.fillStyle = g;
  ctx.fillRect(-slabW / 2, -slabH / 2, slabW, slabH);
  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
  ctx.fillRect(-slabW / 2, -slabH / 2, slabW, 2);

  // As big as fits: 70% of the slab's height, shrunk if "NOT OUT" is too wide
  let size = slabH * 0.7;
  ctx.font = font(size, 900);
  const textW = ctx.measureText(result.decision).width;
  if (textW > slabW * 0.88) size *= (slabW * 0.88) / textW;
  ctx.font = font(size, 900);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(result.decision, 0, size * 0.04);
  ctx.restore();

  // "You were RIGHT" fades in a quarter of a second later
  const b = ease((t - 0.25) / 0.3);
  if (b <= 0) return;
  ctx.globalAlpha = b;
  const before = review.ball.decision === null ? "No decision · You were " : "You were ";
  const word = right ? "RIGHT" : "WRONG";
  ctx.font = font(lineH * 0.8, 700, false);
  const w1 = ctx.measureText(before).width;
  ctx.font = font(lineH, 900);
  const w2 = ctx.measureText(word).width;
  let x = cx - (w1 + w2) / 2;
  const y = top + slabH + lineH * 0.9 + 6;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#e6edf3";
  ctx.font = font(lineH * 0.8, 700, false);
  ctx.fillText(before, x, y);
  ctx.fillStyle = right ? SCREEN_ACCENT : "#f85149";
  ctx.font = font(lineH, 900);
  ctx.fillText(word, x + w1, y);
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha = 1;
}
