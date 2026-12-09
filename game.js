// game.js — the FLOW of one ball: bowl → hit the pad → appeal → decide → review.
//
// The game is always in exactly one STATE (programmers call this a "state machine"):
//   "ready"     the batter is waiting at the crease; nothing moves until you tap Next ball
//   "intro"     a pause, then the bowler runs in and bowls (intro.js)
//   "bowling"   the ball is on its way; no buttons yet
//   "deciding"  it hit the pad and the bowler appeals: OUT / NOT OUT, 6 s countdown
//   "decided"   decision made (or time ran out); the ball rolls away for a moment
//   "reviewing" the third umpire's ball-tracking replay (review.js)
//   "done"      the verdict is shown; wait for the next ball
// Every frame we check the state and do the right thing for it.
//
// Files and who does what:
//   physics.js  where the ball is (newDelivery, ballAt, ballPositionAt)
//   render.js   drawing the ground, stumps and ball (drawFrame)
//   batter.js   drawing the batter
//   intro.js    the bowler running in before each ball (optional: the game works without it)
//   review.js   the third umpire's ball-tracking replay
//   game.js     this file: timing, buttons, what happens next. Loaded LAST,
//               because it uses all the others.

const DECISION_TIME = 6;   // seconds to decide, like a real umpire (tune in testing)
const REVIEW_DELAY = 1.2;  // seconds between your decision and the review starting

// The page elements we use. getElementById = find the tag with that id="..."
const decisionBox = document.getElementById("decision");
const timerBar = document.getElementById("timer-bar");
const timerText = document.getElementById("timer-text");
const message = document.getElementById("message");
const outButton = document.getElementById("out-btn");
const notOutButton = document.getElementById("not-out-btn");
const nextButton = document.getElementById("next-btn");
const verdictBox = document.getElementById("verdict");
const skipButton = document.getElementById("skip-btn");

let state = "ready";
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

// ---------- 1. Get a ball ready, then bowl it ----------
// Two steps, so that when the page opens we can show the batter waiting at
// the crease without bowling yet.
function prepareBall() {
  cancelAnimationFrame(animationId);   // stop the old ball's animation, if any
  stopReview();                        // and the old review
  if (typeof stopIntro === "function") stopIntro();   // and the bowler, if intro.js is loaded
  ball = newDelivery();
  dust = makeDust(ball);
  renderBackground(ball);              // stadium + this ball's batter
  info.textContent = describe(ball);
  message.textContent = "";
  message.className = "message";       // remove the right/wrong colour
  verdictBox.hidden = true;
  skipButton.hidden = true;
  decisionBox.classList.add("hidden"); // classList = the tag's CSS classes
  state = "ready";
  drawStill(ball);                     // render.js: the scene with no ball in it
}

// releaseAt = the exact time (ms) the ball left the hand, from intro.js.
// Without it, the ball leaves the hand on the first frame.
function bowl(releaseAt = null) {
  nextButton.hidden = true;
  state = "bowling";
  releaseTime = releaseAt;
  animationId = requestAnimationFrame(frame);
}

// What "Next ball" does: on the first ball, the batter is already waiting, so
// just bowl. After that, set up a fresh ball (new batter position) and bowl it.
// If intro.js is loaded, the bowler runs in first and calls bowl() at release.
// typeof checks whether a function exists (like hasattr in Python), so deleting
// intro.js just means the ball is bowled straight away.
function nextBall() {
  if (state !== "ready") prepareBall();
  nextButton.hidden = true;
  if (typeof playIntro === "function") {
    state = "intro";
    playIntro(ball, bowl);
  } else {
    bowl();
  }
}

// ---------- 2. Every frame (~60 times a second) ----------
// requestAnimationFrame calls this with "now", the time in milliseconds.
function frame(now) {
  if (releaseTime === null) releaseTime = now;   // the ball leaves the hand on the first frame
  lastT = (now - releaseTime) / 1000;            // ms → seconds
  drawFrame(ball, dust, lastT);
  if (typeof drawBowlerAfterRelease === "function") drawBowlerAfterRelease(ball, lastT);   // intro.js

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

  // Keep the live picture going until the review takes over
  if (state === "bowling" || state === "deciding" || state === "decided") {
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
  state = "decided";
  ball.decision = choice;              // kept for the review and the score (Day 5)
  outButton.disabled = true;
  notOutButton.disabled = true;
  decisionBox.classList.add("hidden");
  if (choice === null) {
    message.textContent = "Time's up! No decision counts as wrong.";
  } else {
    message.textContent = "You gave it " + choice + ".";
  }
  // setTimeout(f, ms) = run f once, ms milliseconds from now (like time.sleep, but
  // without freezing the page: the ball keeps rolling meanwhile)
  const thisBall = ball;
  setTimeout(function () {
    if (ball === thisBall && state === "decided") startTheReview();
  }, REVIEW_DELAY * 1000);
}

// ---------- 5. The review ----------
function startTheReview() {
  cancelAnimationFrame(animationId);   // stop the live picture
  state = "reviewing";
  message.textContent = "Decision reviewed: third umpire checking…";
  startReview(ball, showVerdict);      // review.js; calls showVerdict when it's done
  skipButton.hidden = false;
}

// The third umpire's three checks, then the final decision, then were you right?
function showVerdict(result) {
  state = "done";
  skipButton.hidden = true;
  ball.review = result;
  ball.correct = ball.decision === result.decision;   // null (timed out) never matches

  document.getElementById("v-pitching").textContent = capitalise(result.pitching);
  document.getElementById("v-impact").textContent = capitalise(result.impact);
  const w = result.wickets;
  document.getElementById("v-wickets").textContent = w.hitting
    ? "Hitting"
    : capitalise(w.where) + " by " + (w.missBy * 100).toFixed(1) + " cm";
  // Colour each check like the TV graphic (green = makes it NOT OUT, red = points to OUT), and
  // highlight the one that decided it: rule 3 = wickets, 2 = impact, 1 = pitching
  const ruleOf = { wickets: 3, impact: 2, pitching: 1 };
  for (const c of drsChecks(result)) {          // review.js
    const value = document.getElementById("v-" + c.key);
    value.className = c.notOut ? "not-out" : "out";
    value.parentElement.classList.toggle("decides", ruleOf[c.key] === result.rule);
  }
  document.getElementById("v-final").textContent = result.decision;
  document.getElementById("v-reason").textContent = result.reason;
  verdictBox.hidden = false;

  const yours = ball.decision === null ? "No decision" : "You gave it " + ball.decision;
  message.textContent = ball.correct ? "✓ " + yours + ". You were right!" : "✗ " + yours + ". Wrong.";
  message.className = "message " + (ball.correct ? "right" : "wrong");
  nextButton.hidden = false;
}

// "outside leg" → "Outside leg"
function capitalise(text) {
  return text[0].toUpperCase() + text.slice(1);
}

// ---------- 6. Wire up the buttons, then start ----------
// "() => decide('OUT')" is a tiny unnamed function, like Python's lambda: decide("OUT")
outButton.addEventListener("click", () => decide("OUT"));
notOutButton.addEventListener("click", () => decide("NOT OUT"));
nextButton.addEventListener("click", nextBall);
skipButton.addEventListener("click", skipReview);  // review.js   // TEMPORARY: for testing only

// If the window changes size (or a phone rotates), repaint at the new size
window.addEventListener("resize", function () {
  resize();
  if (state === "reviewing" || state === "done") {
    paintReviewBackground(ball);         // review.js: no batter, zoomed in
    drawReviewFrame();
    return;
  }
  renderBackground(ball);
  if (state === "ready" || state === "intro") drawStill(ball);   // the intro repaints itself next frame
  else drawFrame(ball, dust, lastT);
});

// When the page opens: paint everything, put the batter at the crease, and
// wait for a tap on Next ball. Nothing is bowled until then.
setupRender();
prepareBall();
nextButton.hidden = false;
