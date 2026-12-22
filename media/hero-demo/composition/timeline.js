/*
 * The demo's timeline. Every frame is a pure function of time: window.renderAt(t) draws the frame at video time t
 * (seconds) from nothing but t, so frames can be rendered in any order and the loop point is exact.
 *
 * The story runs T seconds in "story time" s, from the Jobs page back to the Jobs page. The video starts OFFSET
 * seconds into the story, on its poster frame (the board with five new applicants): s = (t + OFFSET) mod T. The
 * page shows that same frame as its picture, so the moment the video starts is invisible.
 *
 *   A  0.0–3.4   Jobs → Create job → "Product Designer is open"
 *   B  3.4–6.4   The job's board: five applications arrive in Sourced
 *   C  6.4–9.5   Screening → Screen all: evidence against the approved criteria (nobody is moved or rejected)
 *   D  9.5–11.6  Laura's evidence → Advance, with a reason → Record decision
 *   E  11.6–16.7 Candidates → Laura's panel → ⋮ Move to stage → Interview → Schedule interview
 *   F  16.7–19.4 ⋮ Move to stage → Hired
 *      19.4–20.0 back to the Jobs page as it was at 0.0
 */
(() => {
  "use strict";

  const T = 20;
  const OFFSET = 5.97;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  // ——— Icons: lucide's own drawings (icons.js) ———
  for (const el of $$("i[data-icon]")) {
    const body = window.ICONS[el.dataset.icon];
    if (!body) throw new Error(`icons.js has no "${el.dataset.icon}": add it to tools/icons.mjs`);
    el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
  }

  // ——— Easing ———
  const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
  const prog = (s, a, b) => clamp((s - a) / (b - a));
  const lerp = (a, b, k) => a + (b - a) * k;
  const easeOut = (k) => 1 - (1 - k) ** 3;
  const easeOutQuint = (k) => 1 - (1 - k) ** 5;
  const easeIn = (k) => k ** 3;
  const easeInOut = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
  const inside = (s, a, b) => s >= a && s < b;
  /** 0 before a, eases to 1 by a + fadeIn, holds, eases back to 0 by b. */
  const shown = (s, a, b, fadeIn = 0.2, fadeOut = 0.2) =>
    Math.min(easeOut(prog(s, a, a + fadeIn)), 1 - easeIn(prog(s, b - fadeOut, b)));

  const px = (n) => `${Math.round(n * 100) / 100}px`;
  const set = (el, styles) => Object.assign(el.style, styles);
  const toggle = (el, name, on) => el.classList.toggle(name, Boolean(on));

  // ——— Typing: keystrokes with a person's uneven rhythm, fixed by a seed ———
  function typist(text, a, b, seed) {
    let x = seed;
    const random = () => (x = (x * 16807) % 2147483647) / 2147483647;
    const gaps = [...text].map((ch) => (ch === " " ? 1.6 : 1) * (0.6 + 0.8 * random()));
    const total = gaps.reduce((sum, gap) => sum + gap, 0);
    let elapsed = 0;
    const times = gaps.map((gap) => a + ((elapsed += gap) / total) * (b - a));
    return (s) => {
      let n = 0;
      while (n < times.length && s >= times[n]) n += 1;
      return { text: text.slice(0, n), lastKey: n ? times[n - 1] : -Infinity };
    };
  }

  /** An input: its typed value, placeholder, focus ring and blinking caret. */
  function field(el, s, { focus, typed }) {
    const value = typed ? typed(s) : { text: "", lastKey: -Infinity };
    const focused = inside(s, focus[0], focus[1]);
    $(".val", el).textContent = value.text;
    const placeholder = $(".ph", el);
    if (placeholder) placeholder.style.display = value.text ? "none" : "";
    toggle(el, "focus", focused);
    const since = s - Math.max(value.lastKey, focus[0]);
    const caretOn = focused && (since < 0.45 || Math.floor((since - 0.45) / 0.5) % 2 === 1);
    $(".caret", el).style.display = caretOn ? "block" : "none";
    if (placeholder && caretOn && !value.text) placeholder.before($(".caret", el));
    else $(".val", el).after($(".caret", el));
  }

  // ——— Story times ———
  const ARRIVALS = [4.35, 4.6, 4.85, 5.1, 5.35]; // Maya, Ethan, Laura, Jordan, Sofia
  const SCREENED = [7.62, 7.86, 8.1, 8.34, 8.58]; // the queue's rows, top to bottom
  const TOASTS = [
    [3.05, 5.85],
    [8.88, 10.25],
    [14.7, 16.15],
    [16.56, 18.0],
    [18.12, 19.6],
  ];

  // ——— The cursor: where it goes, when, and where it clicks ———
  const AT = {
    rest: [430, 300],
    createJob: [553, 69],
    createSubmit: [417, 312],
    jobCard: [140, 168],
    park: [470, 252],
    railScreening: [26.5, 131],
    screenAll: [551, 95],
    lauraRow: [160, 246],
    advance: [328, 307],
    note: [450, 347],
    record: [356, 376],
    railCandidates: [26.5, 98],
    candidateRow: [160, 152],
    more: [547, 37],
    moveToStage: [440, 148],
    interview: [300, 194],
    schedule: [395, 167],
    nearSubmit: [430, 292],
    scheduleSubmit: [408, 321],
    hired: [296, 240],
  };
  const MOVES = [
    [0.25, 0.8, "createJob"],
    [2.42, 2.78, "createSubmit"],
    [3.4, 3.85, "jobCard"],
    [4.0, 4.45, "park"],
    [6.0, 6.38, "railScreening"],
    [6.85, 7.3, "screenAll"],
    [9.0, 9.42, "lauraRow"],
    [9.95, 10.25, "advance"],
    [10.36, 10.56, "note"],
    [11.24, 11.5, "record"],
    [11.96, 12.25, "railCandidates"],
    [12.68, 13.0, "candidateRow"],
    [13.48, 13.75, "more"],
    [13.98, 14.18, "moveToStage"],
    [14.38, 14.6, "interview"],
    [14.85, 15.15, "schedule"],
    [15.3, 15.6, "nearSubmit"],
    [16.08, 16.38, "scheduleSubmit"],
    [16.95, 17.2, "more"],
    [17.42, 17.6, "moveToStage"],
    [17.8, 18.02, "hired"],
    [19.35, 19.95, "rest"],
  ];
  const CLICKS = [0.85, 2.82, 3.9, 6.42, 7.34, 9.46, 10.29, 10.6, 11.54, 12.29, 13.04, 13.79, 14.64, 15.19, 16.42, 17.24, 18.06];

  function cursorAt(s) {
    let [x, y] = AT.rest;
    for (const [a, b, target] of MOVES) {
      if (s < a) break;
      const [tx, ty] = AT[target];
      if (s >= b) {
        x = tx;
        y = ty;
        continue;
      }
      // A hand's path: eased, with a slight bow to one side.
      const k = easeInOut((s - a) / (b - a));
      const dx = tx - x;
      const dy = ty - y;
      const distance = Math.hypot(dx, dy) || 1;
      const bow = Math.sin(Math.PI * k) * Math.min(12, distance * 0.07);
      return [x + dx * k - (dy / distance) * bow, y + dy * k + (dx / distance) * bow];
    }
    return [x, y];
  }

  /** 0..1: how far a click at c presses down at s. */
  const pressAt = (s, c) => clamp(1 - Math.abs(s - c) / 0.09);
  const pressed = (s, c) => `scale(${1 - 0.035 * pressAt(s, c)})`;

  // ——— Elements ———
  const el = {
    pageJobs: $("#pageJobs"),
    pageBoard: $("#pageBoard"),
    pageScreen: $("#pageScreen"),
    pageCands: $("#pageCands"),
    railPill: $("#railPill"),
    railIcons: $$(".rail-icon"),
    btnCreate: $("#btnCreate"),
    jobsOpen: $("#jobsOpen"),
    chipAll: $("#chipAll"),
    chipOpen: $("#chipOpen"),
    jobNew: $("#jobNew"),
    jobCs: $("#jobCs"),
    jobData: $("#jobData"),
    cards: $$(".card"),
    countSourced: $("#countSourced"),
    emptySourced: $("#emptySourced"),
    btnScreen: $("#btnScreen"),
    screenIcon: $("#screenIcon"),
    screenSpin: $("#screenSpin"),
    rows: $$(".row"),
    choose: $("#choose"),
    evidence: $("#evidence"),
    chAdvance: $("#chAdvance"),
    noteLabel: $("#noteLabel"),
    note: $("#note"),
    btnRecord: $("#btnRecord"),
    recordLabel: $("#recordLabel"),
    rowLaura: $("#rowLaura"),
    lauraStage: $("#lauraStage"),
    scrim: $("#scrim"),
    sheet: $("#sheet"),
    btnMore: $("#btnMore"),
    stepFill: $("#stepFill"),
    steps: $$(".step"),
    btnSchedule: $("#btnSchedule"),
    appStage: $("#appStage"),
    statNext: $("#statNext"),
    nextValue: $("#nextValue"),
    nextHint: $("#nextHint"),
    menu: $("#menu"),
    itemMove: $("#itemMove"),
    submenu: $("#submenu"),
    radios: $$("#submenu .item"),
    scrimModal: $("#scrimModal"),
    dlgCreate: $("#dlgCreate"),
    btnCreateSubmit: $("#btnCreateSubmit"),
    inTitle: $("#inTitle"),
    inDept: $("#inDept"),
    inLocation: $("#inLocation"),
    dlgSchedule: $("#dlgSchedule"),
    inInterview: $("#inInterview"),
    btnScheduleSubmit: $("#btnScheduleSubmit"),
    toasts: TOASTS.map((_, i) => $(`#toast${i}`)),
    cursor: $("#cursor"),
    ripple: $("#ripple"),
  };

  // The rail: eight items from the top, Settings at the bottom; the pill sits behind the current one.
  const RAIL_TOP = (index) => 16 + 33 * index;
  el.railIcons.forEach((icon, index) => {
    icon.style.top = px(icon.dataset.nav === "settings" ? 327 : RAIL_TOP(index));
  });
  const RAIL = { candidates: 1, screening: 2, jobs: 3 };

  // The screening queue's evidence dots, one per approved criterion.
  for (const dots of $$(".row .dots")) {
    dots.innerHTML = dots.dataset.dots
      .split(" ")
      .map((status) => `<i data-status="${status}"></i>`)
      .join("");
  }

  // Stage colours on the board's cards: an arrival is outlined for a moment.
  el.cards.forEach((card) => card.insertAdjacentHTML("beforeend", '<i class="ring"></i>'));
  el.statNext.insertAdjacentHTML("beforeend", '<span class="flash"></span>');

  const typeTitle = typist("Product Designer", 1.15, 1.7, 11);
  const typeDept = typist("Design", 1.77, 1.97, 23);
  const typeLocation = typist("London, UK", 2.05, 2.4, 37);
  const typeNote = typist("Strong design systems work.", 10.64, 11.2, 41);
  const typeInterview = typist("Portfolio review", 15.5, 16.05, 53);

  const JOB_SLOTS = [
    [14, 96],
    [286, 96],
    [14, 222],
  ];

  const mix = (from, to, k) => from.map((value, i) => Math.round(lerp(value, to[i], k)));
  const FAINT = [86, 112, 124];
  const ON_BRAND = [253, 254, 254];

  /** Draws story time s. */
  function draw(s) {
    // ——— Pages ———
    const jobsOpacity = s < 4.1 ? 1 - easeIn(prog(s, 3.95, 4.1)) : easeOut(prog(s, 19.52, 19.82));
    const boardOpacity = shown(s, 4.05, 6.6, 0.2, 0.14);
    const screenOpacity = shown(s, 6.56, 12.47, 0.2, 0.14);
    const candsOpacity = shown(s, 12.43, 19.52, 0.2, 0.17);
    const page = (node, opacity, enter) =>
      set(node, {
        opacity: String(opacity),
        visibility: opacity > 0.001 ? "visible" : "hidden",
        transform: `translateY(${px(5 * (1 - easeOut(enter)))})`,
      });
    page(el.pageJobs, jobsOpacity, s < 19 ? 1 : prog(s, 19.52, 19.82));
    page(el.pageBoard, boardOpacity, prog(s, 4.05, 4.25));
    page(el.pageScreen, screenOpacity, prog(s, 6.56, 6.76));
    page(el.pageCands, candsOpacity, prog(s, 12.43, 12.63));

    // ——— Rail: Jobs → Screening → Candidates → Jobs ———
    let rail = RAIL.jobs;
    rail = lerp(rail, RAIL.screening, easeInOut(prog(s, 6.42, 6.68)));
    rail = lerp(rail, RAIL.candidates, easeInOut(prog(s, 12.29, 12.55)));
    rail = lerp(rail, RAIL.jobs, easeInOut(prog(s, 19.4, 19.7)));
    el.railPill.style.top = px(RAIL_TOP(rail) - 5.5);
    el.railIcons.forEach((icon, index) => {
      const on = icon.dataset.nav === "settings" ? 0 : clamp(1 - Math.abs(rail - index));
      icon.style.color = `rgb(${mix(FAINT, ON_BRAND, on).join(" ")})`;
    });

    // ——— A: Jobs, and a new one ———
    const fresh = s < 2.96 || s >= 19; // the page as it was before the new job (and again for the loop)
    const insert = fresh ? 0 : easeInOut(prog(s, 2.96, 3.36));
    const place = (node, from, to, k) =>
      set(node, { left: px(lerp(from[0], to[0], k)), top: px(lerp(from[1], to[1], k)) });
    place(el.jobCs, JOB_SLOTS[0], JOB_SLOTS[1], insert);
    place(el.jobData, JOB_SLOTS[1], JOB_SLOTS[2], insert);
    const newIn = fresh ? 0 : easeOut(prog(s, 3.06, 3.36));
    place(el.jobNew, JOB_SLOTS[0], JOB_SLOTS[0], 0);
    const lift = inside(s, 3.82, 3.98) ? -1 : 0;
    set(el.jobNew, {
      opacity: String(newIn),
      transform: `translateY(${px(lift + 4 * (1 - newIn))}) scale(${lerp(0.97, 1, newIn)})`,
      boxShadow: `inset 0 0 0 ${inside(s, 3.82, 3.98) ? 1 : 1.5}px rgb(71 119 129 / ${0.5 * (1 - prog(s, 3.6, 4.2))}), inset 0 0 0 1px var(--line), var(--shadow-soft)`,
    });
    toggle(el.jobNew, "hover", inside(s, 3.82, 3.98));
    const counted = !fresh && s >= 3.0;
    el.jobsOpen.textContent = counted ? "3" : "2";
    el.chipAll.textContent = counted ? "(3)" : "(2)";
    el.chipOpen.textContent = counted ? "(3)" : "(2)";
    toggle(el.btnCreate, "hover", inside(s, 0.78, 0.95));
    el.btnCreate.style.transform = pressed(s, 0.85);

    // Create a job
    const createOpen = shown(s, 0.9, 3.06, 0.22, 0.2);
    const createEnter = easeOut(prog(s, 0.9, 1.12));
    const createLeave = easeIn(prog(s, 2.86, 3.06));
    set(el.dlgCreate, {
      opacity: String(createOpen),
      visibility: createOpen > 0.001 ? "visible" : "hidden",
      transform: `scale(${lerp(0.96, 1, createEnter) - 0.03 * createLeave})`,
    });
    field(el.inTitle, s, { focus: [1.12, 1.74], typed: typeTitle });
    field(el.inDept, s, { focus: [1.74, 2.02], typed: typeDept });
    field(el.inLocation, s, { focus: [2.02, 2.86], typed: typeLocation });
    toggle(el.btnCreateSubmit, "hover", inside(s, 2.74, 2.9));
    el.btnCreateSubmit.style.transform = pressed(s, 2.82);

    // ——— B: the board fills ———
    let arrived = 0;
    el.cards.forEach((card, i) => {
      const a = ARRIVALS[i];
      if (s < a + 0.12) {
        card.style.opacity = "0";
        return;
      }
      arrived += 1;
      let below = 0; // newest first: each later arrival pushes this card down one place
      for (let j = i + 1; j < ARRIVALS.length; j += 1) below += easeInOut(prog(s, ARRIVALS[j], ARRIVALS[j] + 0.28));
      const enter = easeOut(prog(s, a + 0.12, a + 0.42));
      set(card, {
        opacity: String(enter),
        transform: `translateY(${px(34 + 50 * below - 7 * (1 - enter))}) scale(${lerp(0.97, 1, enter)})`,
      });
      $(".ring", card).style.opacity = String(1 - prog(s, a + 0.28, a + 0.6));
    });
    el.countSourced.textContent = String(arrived);
    el.emptySourced.style.opacity = String(1 - prog(s, ARRIVALS[0], ARRIVALS[0] + 0.14));

    // ——— C: Screen all ———
    const busy = inside(s, 7.36, 8.86);
    toggle(el.btnScreen, "hover", inside(s, 7.27, 7.36));
    toggle(el.btnScreen, "disabled", busy);
    el.btnScreen.style.transform = pressed(s, 7.34);
    el.screenIcon.style.display = busy ? "none" : "";
    set(el.screenSpin, {
      display: busy ? "inline-block" : "none",
      transform: `rotate(${((s - 7.36) / 0.8) * 360}deg)`,
    });
    el.rows.forEach((row, i) => {
      const done = s >= SCREENED[i];
      const waiting = s >= 7.36 && !done;
      $(".wait", row).style.display = s < 7.36 ? "" : "none";
      const dots = $(".dots", row);
      dots.style.display = s < 7.36 ? "none" : "flex";
      [...dots.children].forEach((dot, d) => {
        if (waiting) {
          dot.className = "dot-wait";
          dot.style.opacity = String(0.5 + 0.5 * Math.sin(((s - 7.36) / 0.9) * 2 * Math.PI - i * 0.7 - d * 0.35));
          dot.style.transform = "";
        } else {
          const pop = easeOut(prog(s, SCREENED[i] + 0.05 * d, SCREENED[i] + 0.05 * d + 0.2));
          dot.className = `dot-${dot.dataset.status}`;
          dot.style.opacity = String(pop);
          dot.style.transform = `scale(${lerp(0.4, 1, pop)})`;
        }
      });
    });

    // ——— D: Laura's evidence, Advance, Record decision ———
    const laura = el.rows[2];
    toggle(laura, "hover", inside(s, 9.38, 9.46));
    toggle(laura, "active", s >= 9.46);
    laura.style.transform = pressed(s, 9.46);
    const tag = $(".tag", laura);
    const tagIn = easeOut(prog(s, 11.58, 11.8));
    set(tag, { opacity: String(tagIn), transform: `scale(${lerp(0.7, 1, tagIn)})` });
    for (const row of el.rows) if (row !== laura) $(".tag", row).style.opacity = "0";
    const panel = easeInOut(prog(s, 9.5, 9.8));
    el.choose.style.opacity = String(1 - panel);
    set(el.evidence, { opacity: String(panel), transform: `translateY(${px(4 * (1 - panel))})` });
    const advancing = inside(s, 10.29, 11.58);
    toggle(el.chAdvance, "on", advancing);
    toggle(el.chAdvance, "hover", inside(s, 10.22, 10.29));
    el.chAdvance.style.transform = pressed(s, 10.29);
    el.noteLabel.textContent = advancing ? "Why (job-related reasons only)" : "Note";
    el.recordLabel.textContent = advancing ? "Record decision" : "Add note";
    const noting = s < 11.58 ? typeNote : null;
    field(el.note, s, { focus: [10.6, 11.54], typed: noting });
    toggle(el.btnRecord, "disabled", !(noting && noting(s).text));
    toggle(el.btnRecord, "hover", inside(s, 11.46, 11.56));
    el.btnRecord.style.transform = pressed(s, 11.54);

    // ——— E: Candidates, Laura's panel, Move to stage, Schedule interview ———
    toggle(el.rowLaura, "hover", inside(s, 12.97, 13.04));
    toggle(el.rowLaura, "selected", s >= 13.04);
    const stage = s < 14.7 ? "sourced" : s < 18.12 ? "interview" : "hired";
    const STAGE_NAMES = { sourced: "Sourced", interview: "Interview", hired: "Hired" };
    el.lauraStage.className = `badge stage ${stage}`;
    el.lauraStage.textContent = STAGE_NAMES[stage];
    el.appStage.textContent = STAGE_NAMES[stage];

    const scrim = s < 19 ? easeOut(prog(s, 13.08, 13.3)) : 1 - easeInOut(prog(s, 19.35, 19.6));
    set(el.scrim, { opacity: String(scrim), visibility: scrim > 0.001 ? "visible" : "hidden" });
    const sheetIn = s < 19 ? easeOutQuint(prog(s, 13.08, 13.42)) : 1 - easeIn(prog(s, 19.35, 19.65));
    set(el.sheet, {
      transform: `translateX(${px(310 * (1 - sheetIn))})`,
      visibility: sheetIn > 0.001 ? "visible" : "hidden",
    });

    // The panel's progress: Sourced → Interview (fills two steps) → Hired (every step complete, with ticks).
    const fill = lerp(lerp(0, 2 / 3, easeInOut(prog(s, 14.7, 15.2))), 1, easeInOut(prog(s, 18.12, 18.62)));
    el.stepFill.style.width = `${fill * 100}%`;
    el.steps.forEach((step, i) => {
      const at = i / 3;
      const current = stage === "sourced" ? 0 : stage === "interview" ? 2 : 4;
      const reached = fill >= at - 0.001;
      const active = current === i && reached;
      const done = !active && (i < current ? fill > at + 0.001 || current === 4 : false);
      step.className = `step${active ? " active" : ""}${done || (current === 4 && reached) ? " done" : ""}${current === 4 && reached ? " hired" : ""}`;
    });

    const menuOpen = Math.max(shown(s, 13.81, 14.66, 0.13, 0.1), shown(s, 17.26, 18.08, 0.13, 0.1));
    const menuEnter = s < 16 ? easeOut(prog(s, 13.81, 13.94)) : easeOut(prog(s, 17.26, 17.39));
    set(el.menu, {
      opacity: String(menuOpen),
      visibility: menuOpen > 0.001 ? "visible" : "hidden",
      transform: `scale(${lerp(0.96, 1, menuEnter)})`,
    });
    toggle(el.btnMore, "on", inside(s, 13.79, 14.66) || inside(s, 17.24, 18.08));
    el.btnMore.style.transform = pressed(s, s < 16 ? 13.79 : 17.24);
    toggle(el.itemMove, "hover", inside(s, 14.12, 14.66) || inside(s, 17.56, 18.08));
    const subOpen = Math.max(shown(s, 14.22, 14.66, 0.12, 0.1), shown(s, 17.64, 18.08, 0.12, 0.1));
    const subEnter = s < 16 ? easeOut(prog(s, 14.22, 14.34)) : easeOut(prog(s, 17.64, 17.76));
    set(el.submenu, {
      opacity: String(subOpen),
      visibility: subOpen > 0.001 ? "visible" : "hidden",
      transform: `scale(${lerp(0.96, 1, subEnter)})`,
    });
    const ticked = s < 16 ? "sourced" : "interview";
    const hovered = inside(s, 14.54, 14.66) ? "interview" : inside(s, 17.96, 18.08) ? "hired" : "";
    for (const radio of el.radios) {
      $(".tick", radio).classList.toggle("on", radio.dataset.stage === ticked);
      toggle(radio, "hover", radio.dataset.stage === hovered);
    }

    toggle(el.btnSchedule, "hover", inside(s, 15.08, 15.22));
    el.btnSchedule.style.transform = pressed(s, 15.19);
    const scheduled = s >= 16.56;
    el.nextValue.textContent = scheduled ? "Portfolio review" : "Nothing scheduled";
    el.nextHint.textContent = scheduled ? "Tomorrow · 10:00 AM" : "Plan the next touchpoint";
    $(".flash", el.statNext).style.opacity = String(scheduled ? 1 - prog(s, 16.9, 17.8) : 0);

    const scheduleOpen = shown(s, 15.24, 16.66, 0.22, 0.2);
    const scheduleEnter = easeOut(prog(s, 15.24, 15.46));
    const scheduleLeave = easeIn(prog(s, 16.46, 16.66));
    set(el.dlgSchedule, {
      opacity: String(scheduleOpen),
      visibility: scheduleOpen > 0.001 ? "visible" : "hidden",
      transform: `scale(${lerp(0.96, 1, scheduleEnter) - 0.03 * scheduleLeave})`,
    });
    field(el.inInterview, s, { focus: [15.46, 16.42], typed: typeInterview });
    toggle(el.btnScheduleSubmit, "hover", inside(s, 16.33, 16.45));
    el.btnScheduleSubmit.style.transform = pressed(s, 16.42);

    const modalScrim = Math.max(shown(s, 0.9, 3.04, 0.18, 0.18), shown(s, 15.24, 16.64, 0.18, 0.18));
    set(el.scrimModal, { opacity: String(modalScrim), visibility: modalScrim > 0.001 ? "visible" : "hidden" });

    // ——— Toasts ———
    TOASTS.forEach(([a, b], i) => {
      const toast = el.toasts[i];
      const enter = easeOut(prog(s, a, a + 0.24));
      const leave = easeIn(prog(s, b - 0.2, b));
      const opacity = Math.min(enter, 1 - leave);
      set(toast, {
        opacity: String(opacity),
        visibility: opacity > 0.001 ? "visible" : "hidden",
        transform: `translate(${px(8 * leave)}, ${px(10 * (1 - enter))}) scale(${lerp(0.97, 1, enter)})`,
      });
    });

    // ——— Cursor ———
    const [x, y] = cursorAt(s);
    const press = Math.max(0, ...CLICKS.map((c) => pressAt(s, c)));
    el.cursor.style.transform = `translate(${px(x - 1)}, ${px(y - 1)}) scale(${1 - 0.12 * press})`;
    const click = CLICKS.filter((c) => s >= c && s < c + 0.4).pop();
    if (click === undefined) {
      el.ripple.style.opacity = "0";
    } else {
      const k = (s - click) / 0.4;
      const [cx, cy] = cursorAt(click);
      const size = 4 + 22 * easeOut(k);
      set(el.ripple, {
        opacity: String(0.9 * (1 - k) ** 2),
        width: px(size),
        height: px(size),
        transform: `translate(${px(cx - size / 2)}, ${px(cy - size / 2)})`,
      });
    }
  }

  const story = (t) => (((t + OFFSET) % T) + T) % T;

  window.STORY = { T, OFFSET };
  window.renderStory = (s) => draw(((s % T) + T) % T);
  window.renderAt = (t) => draw(story(t));
  window.ready = Promise.all([
    document.fonts.ready,
    ...$$("img").map((img) => (img.complete ? Promise.resolve() : new Promise((resolve) => (img.onload = img.onerror = resolve)))),
  ]).then(() => {
    window.renderAt(0);
    return true;
  });
})();
