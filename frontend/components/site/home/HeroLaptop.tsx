"use client";

import Image from "next/image";
import { useState } from "react";

import { HeroDemoVideo } from "@/components/site/home/HeroDemoVideo";
import { HeroOrbit } from "@/components/site/home/HeroOrbit";
import { cn } from "@/lib/utils";

/*
 * The picture on the display: the demo's first frame (media/hero-demo renders both), 1652 by 952, the display's own
 * proportions. The page shows it until the video runs, and alone for anyone who prefers reduced motion.
 */
const PICTURE = { src: "/images/hero/hero-screen.png", width: 1652, height: 952 };

const ALT =
  "Hirvello’s recruiter workspace on a laptop: the Product Designer job’s pipeline, with applicants in Applied, Shortlisted and Interviews. In the demo on its screen the recruiter moves Maya Chen to Shortlisted, schedules her interview for Tuesday, January 12 at 10:00 AM and sees it confirmed. An illustrative example with sample candidates.";

/**
 * The hero's laptop, seen from the front and drawn in CSS (globals.css, "The laptop"): the lid and its display, the
 * notch, the silver base and its shadow. The display shows the picture, then the product demo plays over it
 * (HeroDemoVideo), and three cards circle the laptop in time with it (HeroOrbit reads the video's clock).
 */
export function HeroLaptop({ className }: { className?: string }) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  return (
    <div className={cn("laptop", className)}>
      <span aria-hidden className="laptop-shadow" />
      <span aria-hidden className="laptop-lid" />
      <div className="laptop-display">
        <Image
          src={PICTURE.src}
          width={PICTURE.width}
          height={PICTURE.height}
          alt={ALT}
          preload
          fetchPriority="high"
          sizes="(min-width: 1024px) 44vw, (min-width: 768px) 37rem, 80vw"
          className="size-full object-cover select-none"
        />
        <HeroDemoVideo onVideo={setVideo} />
      </div>
      <span aria-hidden className="laptop-notch" />
      <span aria-hidden className="laptop-base" />
      <HeroOrbit video={video} />
    </div>
  );
}
