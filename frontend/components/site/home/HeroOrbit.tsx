"use client";

import { Check } from "lucide-react";
import { motion, useAnimationFrame, useMotionValue, useTransform, type MotionValue } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/*
 * The three cards that circle the hero's laptop, as in the approved reference (2026-12-30), in time with the demo on
 * its display: the clock is the video's own (currentTime, smoothed between its updates), so they come out of the
 * screen as Maya Chen is shortlisted, circle the laptop clockwise while her interview is scheduled, and go back in
 * once it is confirmed, every ten seconds. Pausing the video stops them where they are.
 *
 * Each card's angle turns at the same pace the whole time (61.5° a second); the card leaves the screen along a widening
 * spiral and returns along a narrowing one. Times and angles are the reference's, frame by frame: the cards appear at
 * 0.8, 1.2 and 1.7 seconds, take about 1.2 seconds to reach the orbit, and go back in the same order from 8.35 seconds,
 * fading as they go, gone by 9.1. At 4.23 seconds the match card is at 10° (just below the right-hand side), Shortlisted
 * at 134° and Interview set at -107°, measured clockwise from the right.
 */
const LOOP = 10;
const SPEED = (61.5 * Math.PI) / 180;
const ANCHOR = 4.23; // when the cards are at the angles below
const DEG = Math.PI / 180;
const RETURN = 8.35; // when the first card starts back into the screen; the others follow, 0.12 seconds apart
const RETURNING = 0.6; // how long each takes

type CardSpec = { id: string; title: string; detail: string; icon: ReactNode; spawn: number; angle: number };

/** The match ring: 94% of the way round, from the top, with the number in it. */
function MatchRing() {
  const r = 15;
  const length = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 40 40" aria-hidden className="orbit-ring">
      <circle cx="20" cy="20" r={r} className="orbit-ring-track" />
      <circle cx="20" cy="20" r={r} className="orbit-ring-value" strokeDasharray={`${length * 0.94} ${length}`} transform="rotate(-72 20 20)" />
      <text x="20" y="20" dy="0.36em" textAnchor="middle">
        94
      </text>
    </svg>
  );
}

/** A calendar page showing the 12th. */
function CalendarDay() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className="orbit-calendar">
      <rect x="5" y="7" width="22" height="20" rx="4" />
      <path d="M5 13h22M11 4.5v5M21 4.5v5" />
      <text x="16" y="21.8" textAnchor="middle">
        12
      </text>
    </svg>
  );
}

const CARDS: CardSpec[] = [
  { id: "match", title: "94% match", detail: "Product Designer", icon: <MatchRing />, spawn: 0.8, angle: 10.4 },
  { id: "shortlisted", title: "Shortlisted", detail: "Portfolio reviewed", icon: <Check aria-hidden strokeWidth={3} />, spawn: 1.2, angle: 134 },
  { id: "interview", title: "Interview set", detail: "Tue, Jan 12 · 10 AM", icon: <CalendarDay />, spawn: 1.7, angle: -107 },
];

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const easeOut = (p: number) => 1 - (1 - p) * (1 - p);

type CardValues = {
  x: MotionValue<number>;
  y: MotionValue<number>;
  scale: MotionValue<number>;
  opacity: MotionValue<number>;
  rotate: MotionValue<number>;
  zIndex: MotionValue<number>;
  depth: MotionValue<number>;
};

function useCardValues(): CardValues {
  return {
    x: useMotionValue(0),
    y: useMotionValue(0),
    scale: useMotionValue(0.35),
    opacity: useMotionValue(0),
    rotate: useMotionValue(0),
    zIndex: useMotionValue(1),
    depth: useMotionValue(0),
  };
}

function OrbitCard({ card, values }: { card: CardSpec; values: CardValues }) {
  // Nearer cards (lower on the orbit) cast a longer, darker shadow.
  const boxShadow = useTransform(
    values.depth,
    (d) => `0 ${2 + d * 2}px ${5 + d * 3}px rgb(9 35 68 / ${0.06 + d * 0.03}), 0 ${18 + d * 12}px ${34 + d * 16}px -${14 + d * 4}px rgb(9 35 68 / ${0.26 + d * 0.12})`,
  );
  return (
    <motion.div className="orbit-anchor" style={{ x: values.x, y: values.y, scale: values.scale, opacity: values.opacity, rotate: values.rotate, zIndex: values.zIndex }}>
      <motion.div className="orbit-card" data-card={card.id} style={{ boxShadow }}>
        <span className="orbit-icon">{card.icon}</span>
        <span className="orbit-text">
          <b>{card.title}</b>
          <span>{card.detail}</span>
          <i />
        </span>
      </motion.div>
    </motion.div>
  );
}

/**
 * The cards, over the laptop (`video` is the demo playing on its display). Nothing shows until the demo runs, so not
 * for reduced motion or while it waits for a click. On a phone the orbit narrows to the screen's width and passes
 * above and below the display instead of beside it.
 */
export function HeroOrbit({ video }: { video: HTMLVideoElement | null }) {
  const root = useRef<HTMLDivElement>(null);
  // The video that has played: the cards show from the moment this one runs, and not for one that hasn't yet.
  const [played, setPlayed] = useState<HTMLVideoElement | null>(null);
  const shown = video !== null && played === video;
  const values = [useCardValues(), useCardValues(), useCardValues()];
  const geometry = useRef({ width: 0, height: 0, card: { width: 0, height: 0 }, viewport: 0 });
  const clock = useRef({ media: -1, wall: 0 });

  useEffect(() => {
    if (!video) return;
    const show = () => setPlayed(video);
    video.addEventListener("playing", show);
    video.addEventListener("timeupdate", show);
    return () => {
      video.removeEventListener("playing", show);
      video.removeEventListener("timeupdate", show);
    };
  }, [video]);

  // The laptop's size, a card's size and the window's width, kept up to date.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => {
      const card = element.querySelector<HTMLElement>(".orbit-card");
      geometry.current = {
        width: element.offsetWidth,
        height: element.offsetHeight,
        card: { width: card?.offsetWidth ?? 0, height: card?.offsetHeight ?? 0 },
        viewport: document.documentElement.clientWidth,
      };
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  useAnimationFrame((now) => {
    if (!video || !shown) return;
    // The video's time, carried forward between its updates (some browsers only move currentTime a few times a frame).
    const current = video.currentTime;
    let t = current;
    if (!video.paused) {
      if (current !== clock.current.media) clock.current = { media: current, wall: now };
      t = clock.current.media + Math.min((now - clock.current.wall) / 1000, 0.1);
    }
    t = ((t % LOOP) + LOOP) % LOOP;

    const { width, height, card, viewport } = geometry.current;
    if (!width) return;
    // The ellipse is centred on the display. In the reference its half-widths are 0.8 and 0.315 of the display's width.
    const display = width * 0.79423;
    let a = display * 0.799;
    let b = display * 0.315;
    const room = viewport / 2 - card.width / 2 - 8;
    if (a > room) {
      // A narrow screen: the cards stay on it, and pass above and below the display rather than across it.
      a = Math.max(room, 0);
      b = Math.max(b, height * 0.425 + card.height / 2 + 6);
    }

    CARDS.forEach((spec, index) => {
      const v = values[index];
      const angle = spec.angle * DEG + SPEED * (t - ANCHOR);
      const out = easeOut(clamp((t - spec.spawn) / 1.3));
      const leaving = RETURN + 0.12 * index;
      const back = clamp((t - leaving) / RETURNING) ** 2;
      const reach = (0.18 + 0.82 * out) * (1 - 0.85 * back);
      const grown = (0.3 + 0.7 * clamp((t - spec.spawn) / 1.2)) * (1 - 0.65 * back);
      const visible = t < spec.spawn ? 0 : Math.min(clamp((t - spec.spawn) / 0.4), 1 - clamp((t - leaving - 0.05) / 0.45));
      const sin = Math.sin(angle);
      v.x.set(a * reach * Math.cos(angle));
      v.y.set(b * reach * sin);
      v.scale.set(grown * (1 + 0.1 * sin));
      v.opacity.set(visible);
      v.rotate.set(2.5 * Math.cos(angle) * reach);
      v.zIndex.set(Math.round(10 + 10 * sin));
      v.depth.set((sin + 1) / 2);
    });
  });

  return (
    <div ref={root} aria-hidden className="orbit" data-shown={shown || undefined}>
      {CARDS.map((card, index) => (
        <OrbitCard key={card.id} card={card} values={values[index]} />
      ))}
    </div>
  );
}
