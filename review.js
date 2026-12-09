// review.js: the third umpire's review, with ball-tracking.
//
// After you decide, the decision goes upstairs. This file plays the review on
// the canvas:
//   1. "DECISION REVIEWED" over the last frame of the live ball
//   2. Ball-tracking in the UMPIRE'S VIEW: the path is drawn down the pitch
//      and PAUSES the moment it bounces
//   3. PITCHING from ABOVE, a still picture: the pitch mark next to the
//      wicket-to-wicket zone, in line / outside off / outside leg.
//      Pitched outside leg: that's NOT OUT (rule 1), and the review ends here.
//   4. Otherwise, back to the umpire's view: the path carries on to the pad,
//      then the predicted path (blue) on to the stumps
//   5. The same path in a SIDE VIEW, which shows its HEIGHT
//   6. The final OUT / NOT OUT
// All the way through, a DRS panel in the top left shows your ORIGINAL
// DECISION, then Wickets / Impact / Pitching in red or green as they're reached.
// The decision itself comes from reviewBall() in physics.js. This file only draws.
// It's all shown as if on the stadium's giant screen: a dark surround, a thin
// frame with a soft glow, and faint LED lines over the picture (section 7).
//
// Uses: physics.js (ballAt, timeAtZ, reviewBall, sizes), render.js (project,
// groundQuad, groundOval, drawStumps, renderBackground, canvas sizes).

// How long each part takes, in seconds
const REVIEW_BANNER = 1.3;     // "DECISION REVIEWED"
const REVIEW_DRAW = 2.6;       // drawing the path, in each view
const REVIEW_HOLD_FRONT = 1.0; // pause on the finished umpire's view
const REVIEW_HOLD_SIDE = 1.4;  // pause on the finished side view
const BOUNCE_PAUSE = 0.5;      // the umpire's view freezes at the bounce...
const TOP_HOLD = 2.2;          // ...then the pitching view from above, for this long
const AFTER_BOUNCE_EXTRA = 0.5; // the tracking after the bounce takes this much longer (slower)

// When each part starts depends on the ball: the path is drawn at a steady
// speed, so a short ball reaches its bounce sooner. And a ball that pitched
// outside leg stops after the pitching view. So we work the times out once,
// when the review starts. review.plan.end = when it's all over.
function reviewPlan(ball, result) {
  const frontStart = REVIEW_BANNER;
  // The fraction of the path (release → stumps) that comes before the bounce
  const share = (ball.pitchZ - ball.releaseZ) / (PITCH_LENGTH - ball.releaseZ);
  const bounceAt = frontStart + REVIEW_DRAW * share;
  const topStart = bounceAt + BOUNCE_PAUSE;
  const topEnd = topStart + TOP_HOLD;
  if (result.rule === 1) {
    return { frontStart, share, topStart, stopsAtPitching: true, end: topEnd };
  }
  const resume = topEnd;                                 // back to the umpire's view
  const afterBounce = REVIEW_DRAW * (1 - share) + AFTER_BOUNCE_EXTRA;   // bounce → stumps, a bit slower
  const frontEnd = resume + afterBounce;
  const sideStart = frontEnd + REVIEW_HOLD_FRONT;
  return { frontStart, share, topStart, resume, afterBounce, sideStart, stopsAtPitching: false,
           end: sideStart + REVIEW_DRAW + REVIEW_HOLD_SIDE };
}

const TRACK_COLOUR = "#f2efe6";       // the real path, up to the pad
const PREDICTED_COLOUR = "#58a6ff";   // where it would have gone

// The side view only shows the batter's end of the pitch: z from 12.6 m to 20.9 m.
// Every ball pitches somewhere between 13.1 m and 18.6 m, so the bounce,
// the pad and the stumps are always in the picture.
const SIDE_Z1 = 12.6, SIDE_Z2 = 20.9;

// The umpire's view in the review is ZOOMED IN on the batter's end, like a TV
// camera behind the bowler with a long lens: same place, same direction,
// just magnified, so the pitch marker and the impact are big enough to see.
// The point FOCUS_Z metres down the pitch goes to FOCUS_Y of the way down the screen.
const REVIEW_ZOOM = 4.5;
const FOCUS_Z = 17.0, FOCUS_Y = 0.6;

let review = null;   // the review that is playing (or finished)

// ---------- 1. Start ----------
// onDone(result) is called when the review has finished. Returns nothing:
// the result arrives through onDone, like a callback in Python.
function startReview(ball, onDone) {
  // A copy of what's on screen now, to show behind "DECISION REVIEWED"
  const snapshot = document.createElement("canvas");
  snapshot.width = canvas.width;
  snapshot.height = canvas.height;
  snapshot.getContext("2d").drawImage(canvas, 0, 0);

  const result = reviewBall(ball);
  review = { ball, result, plan: reviewPlan(ball, result), snapshot, onDone, startTime: null, elapsed: 0 };
  canvas.classList.add("big-screen");   // style.css: a soft glow round the canvas
  paintReviewBackground(ball);
  review.anim = requestAnimationFrame(reviewFrame);
}

// Skip: jump straight to the end. The next frame sees the review is over,
// draws the finished picture (whole path, all checks, the decision) and
// calls onDone, exactly as if you'd watched it all.
function skipReview() {
  if (review && review.elapsed < review.plan.end) review.skipped = true;
}

function stopReview() {
  if (review) cancelAnimationFrame(review.anim);
  review = null;
  canvas.classList.remove("big-screen");
}

// ---------- 2. Every frame ----------
function reviewFrame(now) {
  if (review.startTime === null) review.startTime = now;
  review.elapsed = review.skipped ? review.plan.end : (now - review.startTime) / 1000;
  drawReviewFrame();
  if (review.elapsed < review.plan.end) {
    review.anim = requestAnimationFrame(reviewFrame);
  } else {
    review.onDone(review.result);
  }
}

// What to draw at review.elapsed seconds. Also used to repaint after a resize.
// The giant screen goes round the outside; the review itself is drawn exactly
// as before, just shrunk to fit inside it (drawReviewPicture).
function drawReviewFrame() {
  if (!review) return;
  pen = ctx;
  const S = screenRect();
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawScreenSurround(S);
  // "Clip": the canvas ignores any drawing outside the screen. save() remembers
  // the settings before, restore() puts them back (and removes the clip).
  ctx.save();
  ctx.beginPath();
  ctx.rect(S.x, S.y, S.w, S.h);
  ctx.clip();
  setZoom(ctx, false);              // everything from here on is shrunk onto the screen
  drawReviewPicture();
  ctx.restore();
  drawScreenGlass(S);
}

function drawReviewPicture() {
  const e = review.elapsed;
  const plan = review.plan;
  const ball = review.ball;
  const all = { pitching: true, impact: true, wickets: true };
  // How far along the path the drawing has got: 0 = release, 1 = the stumps.
  // It stops at the bounce (plan.share) for the pitching view, and only
  // carries on after it if the review goes on.
  // Math.min/max keep a number between two limits (like numpy.clip).
  const clip = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  let p = clip((e - plan.frontStart) / REVIEW_DRAW, 0, plan.share);
  // After the bounce: the rest of the path (1 - share) spread over plan.afterBounce seconds
  if (!plan.stopsAtPitching && e >= plan.resume) {
    p = clip(plan.share + (1 - plan.share) * (e - plan.resume) / plan.afterBounce, 0, 1);
  }

  if (e < plan.frontStart) {
    ctx.drawImage(review.snapshot, 0, 0, width, height);
    drawBanner("DECISION REVIEWED", "Third umpire", 0.4);
    drawDrsPanel(ball, review.result, {});   // just the original decision
  } else if (e < plan.topStart || (!plan.stopsAtPitching && e >= plan.resume && e < plan.sideStart)) {
    // The umpire's view. Each check appears when the tracking reaches it, like
    // on TV: pitching at the bounce, impact at the pad, wickets at the stumps.
    // (A tiny allowance, 1e-9, so rounding can't stop it "reaching" the bounce.)
    const zNow = zAtProgress(ball.releaseZ, p);
    drawTrackingFront(ball, p);
    drawDrsPanel(ball, review.result,
      { pitching: zNow >= ball.pitchZ - 1e-9, impact: zNow >= ball.impact.z, wickets: p >= 1 });
  } else if (e < plan.end && (plan.stopsAtPitching || e < plan.resume)) {
    drawTrackingTop(ball);                   // the pitching view, a still picture
    drawDrsPanel(ball, review.result, { pitching: true });
  } else if (e < plan.end) {
    drawTrackingSide(ball, clip((e - plan.sideStart) / REVIEW_DRAW, 0, 1));
    drawDrsPanel(ball, review.result, all);
  } else {
    // Finished: stay on the view that shows WHY. Pitched outside leg: the view
    // from above (and the other checks were never needed, so they stay empty).
    // Going over the top only shows in the side view; everything else
    // (impact, missing leg or off) in the umpire's view.
    if (plan.stopsAtPitching) drawTrackingTop(ball);
    else if (review.result.wickets.where === "going over") drawTrackingSide(ball, 1);
    else drawTrackingFront(ball, 1);
    drawDrsPanel(ball, review.result, plan.stopsAtPitching ? { pitching: true } : all);
    drawBanner(review.result.decision, review.result.reason, 0.81);   // along the bottom edge, clear of the markers
  }
}

// ---------- 2b. The DRS panel, top left ----------
// Like the TV graphic: the on-field umpire's ORIGINAL DECISION (yours), then
// the three checks.
//   Green = this check makes it NOT OUT (rules 1, 2 and 3 from CLAUDE.md).
//   Red   = this check points to OUT.
// So a ball is OUT only when all three are red; any green means NOT OUT.
const DRS_GREEN = "#238636", DRS_RED = "#c93c37";

// The three checks in TV order, top to bottom. game.js uses this too.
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

// shown = which checks to fill in, e.g. { pitching: true }. The others get an empty box.
function drawDrsPanel(ball, result, shown) {
  const x = 10, rowH = 20, gap = 3, pad = 8;
  const checks = drsChecks(result);
  ctx.textBaseline = "middle";

  // Box widths come from the text itself (measureText = how wide it will be
  // in pixels), so the longest words always fit, whatever the font.
  ctx.font = "bold 10px system-ui, sans-serif";
  const labelW = Math.max(...checks.map(c => ctx.measureText(c.label).width)) + 2 * pad;
  const valueW = Math.max(...["OUTSIDE LEG", "OUTSIDE OFF", "HITTING", "MISSING"]
                    .map(v => ctx.measureText(v).width)) + 2 * pad;
  const panelW = labelW + valueW;

  // Your decision gets its own card on top: a small label, and the decision
  // underneath in bigger letters, with a green accent bar down the left
  let y = 10;
  const cardH = 36;
  ctx.fillStyle = "rgba(14, 17, 22, 0.9)";
  ctx.fillRect(x, y, panelW, cardH);
  ctx.fillStyle = "#3fb950";
  ctx.fillRect(x, y, 3, cardH);
  ctx.textAlign = "left";
  ctx.fillStyle = "#8b949e";
  ctx.font = "bold 9px system-ui, sans-serif";
  ctx.fillText("ORIGINAL DECISION", x + pad + 2, y + 11);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 14px system-ui, sans-serif";
  ctx.fillText(ball.decision === null ? "NONE" : ball.decision, x + pad + 2, y + 25);
  y += cardH + 6;   // a small gap between your decision and the checks

  // The three checks: name on the left, result on the right in green or red
  ctx.font = "bold 10px system-ui, sans-serif";
  for (const c of checks) {
    const on = shown[c.key];
    ctx.fillStyle = "rgba(14, 17, 22, 0.88)";
    ctx.fillRect(x, y, labelW, rowH);
    ctx.fillStyle = on ? (c.notOut ? DRS_GREEN : DRS_RED) : "rgba(48, 54, 61, 0.6)";
    ctx.fillRect(x + labelW, y, valueW, rowH);
    ctx.textAlign = "left";
    ctx.fillStyle = "#c9d1d9";
    ctx.fillText(c.label, x + pad, y + rowH / 2);
    if (on) {
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(c.value, x + labelW + valueW / 2, y + rowH / 2);
    }
    y += rowH + gap;
  }
  ctx.textBaseline = "alphabetic";   // put it back as the rest of the drawing expects
}

// ---------- 3. The tracked path ----------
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

// ---------- 4. Umpire's view ----------
// Zooming: we don't change any of render.js's maths. We draw exactly as
// before, but tell the canvas to magnify everything by REVIEW_ZOOM and slide it
// so the focus point lands where we want. A canvas "transform" does that:
//   zoomed screen point = normal screen point × zoom + shift
function zoomShift() {
  const f = project(0, 0, FOCUS_Z);   // where the focus point is without zoom
  return { x: width / 2 - f.sx * REVIEW_ZOOM, y: height * FOCUS_Y - f.sy * REVIEW_ZOOM };
}
// On the visible canvas, the picture is also shrunk onto the giant screen:
//   real pixel = (point × zoom + shift) × screen scale + screen position
// (the background canvas is painted full size, so it skips that step).
function setZoom(context, on) {
  const dpr = window.devicePixelRatio || 1;   // as in render.js's resize()
  const z = on ? REVIEW_ZOOM : 1, s = on ? zoomShift() : { x: 0, y: 0 };
  const S = context === ctx ? screenRect() : { scale: 1, ox: 0, oy: 0 };
  context.setTransform(dpr * z * S.scale, 0, 0, dpr * z * S.scale,
                       dpr * (s.x * S.scale + S.ox), dpr * (s.y * S.scale + S.oy));
}
// The same sum by hand, for labels: we want the text itself NOT magnified
function zoomed(p) {
  const s = zoomShift();
  return { sx: p.sx * REVIEW_ZOOM + s.x, sy: p.sy * REVIEW_ZOOM + s.y, size: p.size * REVIEW_ZOOM };
}

// The ground with no batter (ball-tracking removes them), zoomed in
function paintReviewBackground(ball) {
  setZoom(bgCtx, true);
  renderBackground(ball, false);
  setZoom(bgCtx, false);
}

function drawTrackingFront(ball, progress) {
  ctx.drawImage(bgCanvas, 0, 0, width, height);   // already zoomed
  setZoom(ctx, true);

  // The "wicket to wicket" zone: a strip as wide as the stumps, down the
  // whole pitch. If any part of the ball's marker touches it, it's in line.
  groundQuad(-WICKET_HALF_WIDTH, 0, WICKET_HALF_WIDTH, PITCH_LENGTH, "rgba(255, 255, 255, 0.13)");

  const zNow = zAtProgress(ball.releaseZ, progress);
  const points = trackedPoints(ball, ball.releaseZ, zNow);

  // The tube. Far parts are drawn first so nearer parts go on top (the painter's
  // algorithm again). Its width is the ball's width at that distance.
  ctx.lineCap = "round";
  for (let i = points.length - 1; i > 0; i--) {
    const a = points[i - 1], b = points[i];
    const pa = project(a.x, a.y, a.z), pb = project(b.x, b.y, b.z);
    ctx.strokeStyle = b.z > ball.impact.z + 0.001 ? PREDICTED_COLOUR : TRACK_COLOUR;
    ctx.lineWidth = Math.max(BALL_RADIUS * 2 * pb.size, 2);
    ctx.beginPath();
    ctx.moveTo(pa.sx, pa.sy);
    ctx.lineTo(pb.sx, pb.sy);
    ctx.stroke();
  }

  // The pitch marker lies flat on the ground, so it's drawn zoomed too
  if (zNow >= ball.pitchZ - 1e-9) {   // (allowing for rounding when it stops at the bounce)
    groundOval(ball.pitchX, ball.pitchZ, BALL_RADIUS * 1.4, BALL_RADIUS * 1.4, "#ffffff");
  }
  setZoom(ctx, false);    // back to normal for the rings and text
  // (The near stumps are behind us now: with the zoom they'd be off the screen.)

  if (zNow >= ball.pitchZ - 1e-9) {
    const p = zoomed(project(ball.pitchX, 0, ball.pitchZ));
    drawTag("PITCHED", p.sx, p.sy + 18);
  }
  if (zNow >= ball.impact.z) {
    const p = zoomed(project(ball.impact.x, ball.impact.y, ball.impact.z));
    drawRing(p.sx, p.sy, Math.max(BALL_RADIUS * 1.6 * p.size, 5), "#ffffff");
    drawTag("IMPACT", p.sx, p.sy - BALL_RADIUS * 1.6 * p.size - 6);
  }
  if (progress >= 1) {
    const s = ball.wouldHaveGone.atStumps;
    const p = zoomed(project(s.x, s.y, PITCH_LENGTH));
    drawRing(p.sx, p.sy, Math.max(BALL_RADIUS * 1.6 * p.size, 5), PREDICTED_COLOUR);
  }
  drawLabels(ball);       // LEG / OFF
  drawCaption("UMPIRE'S VIEW");
}

// ---------- 5. Side view ----------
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
  const k = sideScale(), groundY = sideGroundY();

  // Sky, grass, and the pitch seen edge-on as a thin strip
  const sky = ctx.createLinearGradient(0, 0, 0, groundY);
  sky.addColorStop(0, "#1b2a3a");
  sky.addColorStop(1, "#3b5674");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, groundY);
  ctx.fillStyle = "#3f7a3a";
  ctx.fillRect(0, groundY, width, height - groundY);
  ctx.fillStyle = "#c9b48a";
  ctx.fillRect(0, groundY, side(PITCH_LENGTH + 1.22 + 0.3, 0).sx, 6);

  // A marker every metre along the ground, and the popping crease
  ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
  ctx.font = "10px system-ui, sans-serif";
  ctx.textAlign = "center";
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

  // The tube: the same tracked points, through the side projection.
  // Orthographic, so the width is the ball's real width at every point.
  const zNow = zAtProgress(SIDE_Z1, progress);
  const points = trackedPoints(ball, SIDE_Z1, zNow);
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(BALL_RADIUS * 2 * k, 2);
  for (let i = 1; i < points.length; i++) {
    const a = side(points[i - 1].z, points[i - 1].y), b = side(points[i].z, points[i].y);
    ctx.strokeStyle = points[i].z > ball.impact.z + 0.001 ? PREDICTED_COLOUR : TRACK_COLOUR;
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.stroke();
  }

  const ringR = Math.max(BALL_RADIUS * 1.6 * k, 5);
  if (zNow >= ball.pitchZ) {
    const p = side(ball.pitchZ, 0);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(p.sx, p.sy, ringR, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    drawTag("PITCHED", p.sx, p.sy + 20);
  }
  if (zNow >= ball.impact.z) {
    const p = side(ball.impact.z, ball.impact.y);
    drawRing(p.sx, p.sy, ringR, "#ffffff");
    drawTag("IMPACT " + Math.round(ball.impact.y * 100) + " cm up", p.sx, p.sy - ringR - 8);
  }
  if (progress >= 1) {
    const s = ball.wouldHaveGone.atStumps;
    const p = side(PITCH_LENGTH, s.y);
    drawRing(p.sx, p.sy, ringR, PREDICTED_COLOUR);
  }

  drawCaption("SIDE VIEW");
}

// ---------- 5b. Pitching, seen from above ----------
// A camera straight above the pitch, looking down: the simplest view of all.
// Sideways (x) stays sideways on the screen, and down the pitch (z) becomes UP
// the screen, so the batter's end is at the top and left/right match the
// umpire's view. No perspective, one scale k (pixels per metre) for both:
//   screen x = centreX + (x - viewX) · k
//   screen y = centreY - (z - viewZ) · k       (minus: screen y grows downwards)
// So the ball's mark is a true-size circle, and the wicket-to-wicket zone a
// strip exactly as wide as the stumps. If the circle touches the strip at all,
// it pitched in line: you can see the rule, not just be told it.
//
// It's a still picture, close up on the mark: centred halfway between the mark
// and middle stump, zoomed so both the mark and the zone fit with room to spare.
function topView(ball) {
  return { x: ball.pitchX / 2, z: ball.pitchZ, k: width / Math.max(Math.abs(ball.pitchX) + 0.9, 1.3) };
}

function drawTrackingTop(ball) {
  const v = topView(ball);
  const cx = width / 2, cy = height * 0.45;
  const toScreen = (x, z) => ({ sx: cx + (x - v.x) * v.k, sy: cy - (z - v.z) * v.k });
  const leg = ball.rightHanded ? -1 : 1;   // which way is the leg side (as in physics.js)

  // Draw in METRES: a canvas transform does the sum above for us.
  // translate + scale(k, -k) = move the centre, magnify, and flip up/down.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(v.k, -v.k);
  ctx.translate(-v.x, -v.z);

  // The grass and the pitch: the same top-down textures render.js lays onto
  // the ground in the umpire's view, laid flat this time
  ctx.fillStyle = "#3f7a3a";
  ctx.fillRect(-20, -5, 40, 40);
  ctx.drawImage(grassTexture, GRASS_TEX.x1, GRASS_TEX.z1, GRASS_TEX.x2 - GRASS_TEX.x1, GRASS_TEX.z2 - GRASS_TEX.z1);
  ctx.drawImage(pitchTexture, PITCH_TEX.x1, PITCH_TEX.z1, PITCH_TEX.x2 - PITCH_TEX.x1, PITCH_TEX.z2 - PITCH_TEX.z1);

  // Crease markings at the batter's end
  ctx.fillStyle = "#f8f8f4";
  const L = LINE_WIDTH, popping = PITCH_LENGTH - CREASE_GAP;
  ctx.fillRect(-RETURN_CREASE_X, PITCH_LENGTH - L / 2, 2 * RETURN_CREASE_X, L);   // bowling crease
  ctx.fillRect(-POPPING_HALF, popping - L / 2, 2 * POPPING_HALF, L);               // popping crease
  for (const x of [-RETURN_CREASE_X, RETURN_CREASE_X]) ctx.fillRect(x - L / 2, popping, L, 2 * CREASE_GAP);
  for (const x of [-WIDE_LINE_X, WIDE_LINE_X]) ctx.fillRect(x - L / 2, popping, L, CREASE_GAP);

  // The stumps from above: three round tops and the bails across them
  ctx.fillStyle = "#9c784c";
  ctx.fillRect(-STUMP_SPACING - 0.012, PITCH_LENGTH - 0.006, 2 * STUMP_SPACING + 0.024, 0.012);
  ctx.fillStyle = "#d9bd8f";
  for (const x of [-STUMP_SPACING, 0, STUMP_SPACING]) {
    ctx.beginPath();
    ctx.arc(x, PITCH_LENGTH, STUMP_THICKNESS / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // The wicket-to-wicket zone: a see-through strip as wide as the stumps, with crisp edges
  ctx.fillStyle = "rgba(255, 255, 255, 0.2)";
  ctx.fillRect(-WICKET_HALF_WIDTH, 0, 2 * WICKET_HALF_WIDTH, PITCH_LENGTH);
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  const edge = 1.5 / v.k;           // 1.5 pixels, in metres
  for (const x of [-WICKET_HALF_WIDTH, WICKET_HALF_WIDTH]) ctx.fillRect(x - edge / 2, 0, edge, PITCH_LENGTH);

  // The pitch mark: the ball's true size, red or green like the DRS panel
  // (green = pitched outside leg, which makes it NOT OUT)
  const pitching = review.result.pitching;
  const markColour = pitching === "outside leg" ? DRS_GREEN : DRS_RED;
  ctx.fillStyle = markColour;
  ctx.beginPath();
  ctx.arc(ball.pitchX, ball.pitchZ, BALL_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2 / v.k;
  ctx.stroke();
  ctx.restore();   // back to pixels for the text

  // The three zones, named along the bottom of the picture: the one it pitched in lit up
  const zones = [
    { name: "OUTSIDE LEG", x: leg * (WICKET_HALF_WIDTH + 0.45) },
    { name: "IN LINE", x: 0 },
    { name: "OUTSIDE OFF", x: -leg * (WICKET_HALF_WIDTH + 0.45) },
  ];
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  for (const zone of zones) {
    const sx = toScreen(zone.x, 0).sx;
    if (sx < 40 || sx > width - 40) continue;   // off the picture
    const lit = zone.name.toLowerCase() === pitching;
    const w = ctx.measureText(zone.name).width + 14;
    const y = height * 0.74;
    ctx.fillStyle = lit ? markColour : "rgba(14, 17, 22, 0.75)";
    ctx.fillRect(sx - w / 2, y - 14, w, 20);
    ctx.fillStyle = lit ? "#ffffff" : "#8b949e";
    ctx.fillText(zone.name, sx, y);
  }

  const m = toScreen(ball.pitchX, ball.pitchZ);
  drawTag("PITCHED " + pitching.toUpperCase(), m.sx, m.sy + Math.max(BALL_RADIUS * v.k, 4) + 16);
  drawLabels(ball);       // LEG / OFF in the bottom corners, as in the umpire's view
  drawCaption("PITCHING: FROM ABOVE");
}

// ---------- 6. Small drawing helpers ----------
function drawRing(x, y, r, colour) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
}

// A small white label with a dark outline, so it reads on grass or sky
function drawTag(text, x, y) {
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(0, 0, 0, 0.7)";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, x, y);
}

// The view's name, top RIGHT (the DRS panel has the top left)
function drawCaption(text) {
  ctx.font = "bold 11px system-ui, sans-serif";
  const w = ctx.measureText(text).width + 16;
  const x = width - 10 - w;
  ctx.fillStyle = "rgba(14, 17, 22, 0.8)";
  ctx.fillRect(x, 10, w, 22);
  ctx.fillStyle = "#3fb950";
  ctx.fillRect(x, 10, 3, 22);
  ctx.fillStyle = "#e6edf3";
  ctx.textAlign = "left";
  ctx.fillText(text, x + 8, 25);
}

// A dark band across the picture with a big word and a smaller line under it.
// top = how far down the picture it starts (0.4 = 40% of the way down)
function drawBanner(big, small, top) {
  const h = Math.max(height * 0.17, 64);
  const y = height * top;
  ctx.fillStyle = "rgba(14, 17, 22, 0.88)";
  ctx.fillRect(0, y, width, h);
  ctx.fillStyle = "#3fb950";
  ctx.fillRect(0, y, width, 3);
  ctx.fillRect(0, y + h - 3, width, 3);
  ctx.textAlign = "center";
  ctx.fillStyle = "#e6edf3";
  ctx.font = "bold " + Math.round(Math.min(width * 0.08, 40)) + "px system-ui, sans-serif";
  ctx.fillText(big, width / 2, y + h * 0.52);
  ctx.fillStyle = "#8b949e";
  ctx.font = Math.round(Math.min(width * 0.035, 16)) + "px system-ui, sans-serif";
  ctx.fillText(small, width / 2, y + h * 0.8);
}

// ---------- 7. The giant screen ----------
// The screen fills the canvas, less a thin dark margin all round. The review
// is drawn for the whole canvas, so we shrink it by "scale" to the screen's
// width and centre it top to bottom (a sliver of sky and grass gets cut off).
function screenRect() {
  const m = Math.round(Math.max(width * 0.03, 8));
  const S = { x: m, y: m, w: width - 2 * m, h: height - 2 * m };
  S.scale = S.w / width;
  S.ox = S.x;
  S.oy = S.y + (S.h - height * S.scale) / 2;
  return S;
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

// The dark stadium round the screen, and light spilling out from the screen.
// shadowBlur draws a blurred copy of a shape behind it: that's the glow.
// It's measured in real pixels, so it's multiplied by the pixel density.
function drawScreenSurround(S) {
  ctx.fillStyle = "#05070b";
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.shadowColor = "rgba(110, 180, 255, 0.45)";
  ctx.shadowBlur = 22 * (window.devicePixelRatio || 1);
  ctx.fillStyle = "#000000";
  roundRectPath(S.x - 3, S.y - 3, S.w + 6, S.h + 6, 7);
  ctx.fill();
  ctx.restore();
}

// On top of the picture: faint LED lines every 3 pixels, then the thin
// metal frame. A "pattern" is a tiny picture repeated like wallpaper; made once.
let scanPattern = null;
function drawScreenGlass(S) {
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
  ctx.fillRect(S.x, S.y, S.w, S.h);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#2b313b";
  roundRectPath(S.x - 1.5, S.y - 1.5, S.w + 3, S.h + 3, 6);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  roundRectPath(S.x + 0.5, S.y + 0.5, S.w - 1, S.h - 1, 5);
  ctx.stroke();
}
