// game.js — the FLOW of one ball: bowl → hit the pad → appeal → decide → wait.
//
// The game is always in exactly one STATE (programmers call this a "state machine"):
//   "bowling"   the ball is on its way; no buttons yet
//   "deciding"  it hit the pad and the bowler appeals: OUT / NOT OUT, 6 s countdown
//   "waiting"   decision made (or time ran out); wait for the next ball
// Every frame we check the state and do the right thing for it.
//
// Files and who does what:
//   physics.js  where the ball is (newDelivery, ballAt, ballPositionAt)
//   render.js   drawing the ground, stumps and ball (drawFrame)
//   batter.js   drawing the batter
//   game.js     this file: timing, buttons, what happens next. Loaded LAST,
//               because it uses all the others.

const DECISION_TIME = 6;   // seconds to decide, like a real umpire (tune in testing)

// The page elements we use. getElementById = find the tag with that id="..."
const decisionBox = document.getElementById("decision");
const timerBar = document.getElementById("timer-bar");
const timerText = document.getElementById("timer-text");
const message = document.getElementById("message");
const outButton = document.getElementById("out-btn");
const notOutButton = document.getElementById("not-out-btn");
const nextButton = document.getElementById("next-btn");

let state = "bowling";
let ball = null;          // the current delivery, from physics.js
let dust = [];            // its dust puff, from render.js
let releaseTime = null;   // when the ball left the hand (milliseconds)
let appealTime = null;    // when the ball hit the pad (milliseconds)
let lastT = 0;            // seconds since release, at the last frame we drew
let animationId = null;

function describe(ball) {
  const bat = ball.rightHanded ? "Right-hand bat" : "Left-hand bat";
  const arm = ball.rightArm ? "right-arm" : "left-arm";
  const side = ball.overWicket ? "over" : "around";
  return Math.round(ball.speedKmh) + " km/h · " + arm + " " + side + " · " + bat;
}

// ---------- 1. Bowl a new ball ----------
function nextBall() {
  cancelAnimationFrame(animationId);   // stop the old ball's animation, if any
  ball = newDelivery();
  dust = makeDust(ball);
  renderBackground(ball);              // stadium + this ball's batter
  info.textContent = describe(ball);
  message.textContent = "";
  decisionBox.classList.add("hidden"); // classList = the tag's CSS classes
  nextButton.hidden = true;
  state = "bowling";
  releaseTime = null;
  animationId = requestAnimationFrame(frame);
}

// ---------- 2. Every frame (~60 times a second) ----------
// requestAnimationFrame calls this with "now", the time in milliseconds.
function frame(now) {
  if (releaseTime === null) releaseTime = now;   // the ball leaves the hand on the first frame
  lastT = (now - releaseTime) / 1000;            // ms → seconds
  drawFrame(ball, dust, lastT);

  // The ball has reached the pad: the bowler appeals
  if (state === "bowling" && lastT >= ball.impact.t) {
    startAppeal();
  }

  // Count down. The clock starts at the exact moment of impact, not at this
  // frame, so slow phones don't get extra time.
  if (state === "deciding") {
    const left = DECISION_TIME - (now - appealTime) / 1000;
    if (left <= 0) {
      decide(null);                     // too slow: no decision
    } else {
      timerBar.style.width = (left / DECISION_TIME) * 100 + "%";
      timerText.textContent = Math.ceil(left);   // 5.2 → 6, 0.3 → 1, like a real countdown
    }
  }

  // Keep animating until the player has decided AND the ball has stopped rolling
  const ballStillMoving = lastT < ball.impact.t + PAD_SIM_TIME;
  if (state !== "waiting" || ballStillMoving) {
    animationId = requestAnimationFrame(frame);
  }
}

// ---------- 3. The appeal ----------
function startAppeal() {
  state = "deciding";
  appealTime = releaseTime + ball.impact.t * 1000;
  message.textContent = "Howzat?";
  timerBar.style.width = "100%";
  timerText.textContent = DECISION_TIME;
  outButton.disabled = false;
  notOutButton.disabled = false;
  decisionBox.classList.remove("hidden");
}

// ---------- 4. The decision ----------
// choice is "OUT", "NOT OUT", or null if time ran out.
function decide(choice) {
  if (state !== "deciding") return;    // ignore taps at any other time (or a double tap)
  state = "waiting";
  ball.decision = choice;              // kept for the review (Day 4) and the score (Day 5)
  outButton.disabled = true;
  notOutButton.disabled = true;
  decisionBox.classList.add("hidden");
  if (choice === null) {
    message.textContent = "Time's up! No decision counts as wrong.";
  } else {
    message.textContent = "You gave it " + choice + ". (Review coming on Day 4.)";
  }
  nextButton.hidden = false;
}

// ---------- 5. Wire up the buttons, then start ----------
// "() => decide('OUT')" is a tiny unnamed function, like Python's lambda: decide("OUT")
outButton.addEventListener("click", () => decide("OUT"));
notOutButton.addEventListener("click", () => decide("NOT OUT"));
nextButton.addEventListener("click", nextBall);   // TEMPORARY: for testing only

// If the window changes size (or a phone rotates), repaint at the new size
window.addEventListener("resize", function () {
  resize();
  renderBackground(ball);
  drawFrame(ball, dust, lastT);
});

setupRender();
nextBall();
