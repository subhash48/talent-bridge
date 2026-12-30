/*
 * The demo, frame by frame: window.renderAt(t) draws the screen at t seconds (0 to 10, looping), and nothing else
 * changes it, so any frame can be drawn in any order. The website's orbit cards (frontend/components/site/home/
 * HeroOrbit.tsx) read the same clock from the video, so they leave the screen as Maya is shortlisted and come back
 * after her interview is confirmed.
 *
 *   0.0–1.2  the board; the pointer goes to Maya Chen          4.5–5.0  10:00 AM; Send invitation lights up
 *   1.2–2.0  she is dragged to Shortlisted                     5.5–6.9  Send invitation
 *   2.3–3.1  47 and 13; Interview, on her card                 7.0–8.1  Interview scheduled
 *   3.1–3.5  Schedule interview opens over the dimmed board    8.2–8.5  the board as it began fades in; still to 10.0
 *
 * The times are the approved reference's, frame by frame.
 */
const T = 10;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, p) => a + (b - a) * p;
/** Progress through [a, b], 0 before it and 1 after. */
const seg = (t, a, b) => clamp((t - a) / (b - a));
const inOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const out = (p) => 1 - Math.pow(1 - p, 3);
const back = (p) => 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2);
const mix = (a, b, p) => {
  const c = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [x, y] = [c(a), c(b)];
  return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], p))).join(" ")})`;
};

// The board's places: three columns and the rows in them (the third row is below the display's edge).
const COL = [28, 289, 550];
const ROW = [187, 319, 451];
const at = (c, r) => [COL[c], ROW[r]];

// Where the pointer is, with how it gets from one place to the next (eased); a frame between two keys is on the way.
const REST = [718, 416];
const GRAB = [205, 265]; // on Maya's card, to the right of her match
const GRIP = [GRAB[0] - COL[0], GRAB[1] - ROW[0]]; // the pointer's place on the card while it is dragged
const DROP = [COL[1] + GRIP[0], ROW[0] + GRIP[1]];
const INTERVIEW = [474, 276];
const TEN = [282, 262];
const SEND = [502, 336];
const PATH = [
  [0, REST],
  [0.3, REST],
  [1.0, GRAB],
  [1.25, GRAB],
  [1.85, DROP],
  [2.0, DROP],
  [2.35, INTERVIEW],
  [3.4, INTERVIEW],
  [4.45, TEN],
  [5.45, TEN],
  [6.0, SEND],
  [7.0, SEND],
  [7.8, [648, 391]],
  [9.0, REST],
  [T, REST],
];
// Presses: the pointer dips a little while the button is down.
const PRESSES = [
  [1.18, 1.95],
  [3.0, 3.1],
  [4.88, 4.98],
  [6.75, 6.85],
];

function pointer(t) {
  for (let i = 1; i < PATH.length; i += 1) {
    const [t1, p1] = PATH[i];
    const [t0, p0] = PATH[i - 1];
    if (t <= t1) {
      const p = inOut(seg(t, t0, t1));
      return [lerp(p0[0], p1[0], p), lerp(p0[1], p1[1], p)];
    }
  }
  return REST;
}

const $ = (selector, root = document) => root.querySelector(selector);
const story = $("#story");
const reset = $("#reset");
const cursor = $("#cursor");

/** One state of the board: what the story shows at time t (t past the story's end is the board as it began). */
function drawBoard(root, t) {
  const card = (name) => $(`[data-card="${name}"]`, root);
  const place = (element, [x, y], scale = 1) => {
    element.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };
  const lift = seg(t, 1.18, 1.28);
  const dragging = t >= 1.18 && t < 2.0;
  const landed = seg(t, 1.85, 2.0);

  // Maya: picked up, carried under the pointer, set down in Shortlisted's first place, then chosen.
  const maya = card("maya");
  if (t < 1.18) place(maya, at(0, 0));
  else if (t < 1.85) {
    const [x, y] = pointer(t);
    place(maya, [lerp(COL[0], x - GRIP[0], lift), lerp(ROW[0], y - GRIP[1], lift)], 1 + 0.03 * lift);
  } else {
    const [x, y] = pointer(1.85);
    const p = out(landed);
    place(maya, [lerp(x - GRIP[0], COL[1], p), lerp(y - GRIP[1], ROW[0], p)], 1 + 0.03 * (1 - p));
  }
  maya.classList.toggle("lifted", t >= 1.18);
  maya.style.zIndex = dragging ? 5 : 1;
  maya.style.boxShadow =
    t >= 1.18 && t < 2.0
      ? `0 2px 6px rgb(14 33 62 / 0.1), 0 ${18 * (1 - landed)}px ${34 * (1 - landed) + 10}px -12px rgb(14 33 62 / ${0.35 * (1 - landed) + 0.12})`
      : "";
  const act = $("[data-act]", maya);
  const shown = seg(t, 2.25, 2.4);
  act.style.opacity = shown;
  act.style.background = t >= 3.0 && t < 3.12 ? "#134aa6" : "";
  $(".link", maya).style.opacity = 1 - shown;

  // The others make room: Alex moves up in Applied; Noah and Elena move down in Shortlisted.
  const up = inOut(seg(t, 1.3, 1.6));
  place(card("alex"), [COL[0], lerp(ROW[1], ROW[0], up)]);
  const down = inOut(seg(t, 1.28, 1.58));
  place(card("noah"), [COL[1], lerp(ROW[0], ROW[1], down)]);
  place(card("elena"), [COL[1], lerp(ROW[1], ROW[2], down)]);
  place(card("jon"), at(2, 0));
  place(card("sam"), at(2, 1));

  const drop = $("[data-drop]", root);
  place(drop, at(1, 0));
  drop.style.opacity = Math.min(seg(t, 1.3, 1.5), 1 - seg(t, 1.85, 2.0));

  $('[data-count="applied"]', root).textContent = t >= 2.28 ? "47" : "48";
  $('[data-count="shortlisted"]', root).textContent = t >= 2.28 ? "13" : "12";

  // Schedule interview over the dimmed board, then its confirmation.
  $("[data-dim]", root).style.opacity = seg(t, 3.12, 3.45);
  const dialog = $("[data-dialog]", root);
  const open = out(seg(t, 3.14, 3.48));
  dialog.style.opacity = open;
  dialog.style.transform = `translateY(${8 * (1 - open)}px) scale(${0.965 + 0.035 * open})`;

  const slot = $("[data-slot]", root);
  const chosen = seg(t, 4.9, 5.02);
  const hover = t >= 4.45 && t < 4.9 ? 1 : 0;
  slot.style.background = chosen ? mix("#e4eefe", "#1a5cc8", chosen) : hover ? "#d6e4fb" : "";
  slot.style.color = chosen ? mix("#0e213e", "#fdfeff", chosen) : "";

  const send = $("[data-send]", root);
  const ready = seg(t, 4.95, 5.15);
  send.style.background = t >= 6.75 && t < 6.87 ? "#134aa6" : mix("#a9bfdf", "#1a5cc8", ready);
  send.style.color = mix("#eef3fa", "#fdfeff", ready);

  const done = seg(t, 6.95, 7.18);
  $('[data-view="schedule"]', root).style.opacity = 1 - seg(t, 6.88, 7.1);
  $('[data-view="done"]', root).style.opacity = done;
  const tick = $("[data-tick]", root);
  const pop = seg(t, 6.95, 7.2);
  tick.style.transform = `scale(${pop ? lerp(0.5, 1, back(pop)) : 0.5})`;
  const path = $("[data-tick-path]", root);
  const length = 40;
  path.style.strokeDasharray = length;
  path.style.strokeDashoffset = length * (1 - inOut(seg(t, 6.95, 7.15)));
}

let resetReady = false;

window.renderAt = (seconds) => {
  const t = ((seconds % T) + T) % T;
  // After 8.5s the story's board is the board as it began (the same as the frame at 0); before that, the copy of
  // the beginning fades in over the story from 8.15s.
  drawBoard(story, t < 8.5 ? t : 0);
  if (!resetReady) {
    drawBoard(reset, 0);
    resetReady = true;
  }
  reset.style.opacity = t < 8.5 ? inOut(seg(t, 8.15, 8.5)) : 0;

  const [x, y] = pointer(t);
  const pressed = PRESSES.some(([a, b]) => t >= a && t < b);
  cursor.style.transform = `translate(${x}px, ${y}px) scale(${pressed ? 0.88 : 1})`;
};

// The copy of the board as it began, for the fade at the end.
reset.innerHTML = story.innerHTML;
window.STORY = { T };
window.ready = document.fonts.ready.then(() => window.renderAt(0));
