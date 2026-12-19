"use client";

import Image from "next/image";
import { useEffect, useRef, type CSSProperties, type RefObject } from "react";

import { cn } from "@/lib/utils";

import styles from "./bobby.module.css";

/** What Bobby is doing: waiting, working something out, or answering. */
export type BobbyState = "idle" | "thinking" | "speaking";

type BobbyProps = {
  /** Any CSS length; the eyes, glow and shadow follow it. */
  size?: string;
  state?: BobbyState;
  /** Eyes follow the pointer, and Bobby lifts under it. For the large Bobby only. */
  interactive?: boolean;
  /** A shadow on the ground under him, for a Bobby standing on a stage. */
  grounded?: boolean;
  /** Load the picture first: the large Bobby at the top of a page. */
  preload?: boolean;
  /** Read out instead of hidden, where Bobby himself is the content. */
  label?: string;
  className?: string;
};

// The orb's picture at the smallest size that stays sharp at twice the size it's shown.
function source(size: string) {
  const px = size.endsWith("rem") ? Number.parseFloat(size) * 16 : Number.parseFloat(size);
  if (!Number.isFinite(px) || px > 80) return "/bobby/bobby-480.webp";
  return px > 48 ? "/bobby/bobby-160.webp" : "/bobby/bobby-96.webp";
}

/**
 * Bobby, Hirvello's assistant: the glass orb with two glowing eyes. He floats, blinks, narrows his eyes while
 * thinking and bobs while answering (bobby.module.css). Decorative unless given a label.
 */
export function Bobby({ size = "2rem", state = "idle", interactive = false, grounded = false, preload = false, label, className }: BobbyProps) {
  const root = useRef<HTMLSpanElement>(null);
  useGaze(root, interactive);

  return (
    <span
      ref={root}
      data-state={state}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(styles.bobby, interactive && styles.interactive, className)}
      style={{ "--size": size } as CSSProperties}
    >
      <span className={styles.halo} />
      {grounded && <span className={styles.shadow} />}
      <span className={styles.body}>
        <Image
          src={source(size)}
          alt=""
          width={480}
          height={480}
          unoptimized
          preload={preload}
          draggable={false}
          data-keep-bright
          className={styles.orb}
        />
        <span className={styles.face}>
          <i className={styles.eye} />
          <i className={styles.eye} />
        </span>
      </span>
    </span>
  );
}

/** A small, still Bobby beside his words: a message, a panel's title, a menu item. */
export function BobbyAvatar({ size = "1.75rem", state = "idle", className }: { size?: string; state?: BobbyState; className?: string }) {
  return <Bobby size={size} state={state} className={cn(styles.still, className)} />;
}

/**
 * Moves the eyes towards the pointer by setting --look-x and --look-y (-1 to 1) on Bobby, at most once a frame and
 * without re-rendering. Off for touch screens and reduced motion, where there's no pointer to follow or the motion
 * isn't wanted.
 */
function useGaze(root: RefObject<HTMLSpanElement | null>, enabled: boolean) {
  useEffect(() => {
    const element = root.current;
    if (!enabled || !element) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce), (pointer: coarse)").matches) return;

    let frame = 0;
    let x = 0;
    let y = 0;
    const apply = () => {
      frame = 0;
      const box = element.getBoundingClientRect();
      const clamp = (value: number) => Math.max(-1, Math.min(1, value));
      const dx = clamp((x - (box.left + box.width / 2)) / (window.innerWidth / 2));
      const dy = clamp((y - (box.top + box.height / 2)) / (window.innerHeight / 2));
      element.style.setProperty("--look-x", dx.toFixed(3));
      element.style.setProperty("--look-y", dy.toFixed(3));
    };
    const onMove = (event: PointerEvent) => {
      x = event.clientX;
      y = event.clientY;
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    const onLeave = () => {
      element.style.setProperty("--look-x", "0");
      element.style.setProperty("--look-y", "0");
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [root, enabled]);
}
