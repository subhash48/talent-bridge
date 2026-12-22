import Image from "next/image";

import { HeroDemoVideo } from "@/components/site/home/HeroDemoVideo";
import { cn } from "@/lib/utils";

/*
 * The picture: a silver laptop and a cup of coffee, cut out so they stand straight on the page, the laptop's display
 * showing the demo's first frame (a new Product Designer job's pipeline, five applicants in). media/hero-demo makes it
 * and the video; its out/video-box.json gives these numbers: the picture is 1857 by 1298 pixels, and the video (1166
 * by 868, the display's bounding box) sits at 85, 48 in it.
 */
const PICTURE = { src: "/images/hero/hero-laptop.png", width: 1857, height: 1298 };
const SCREEN = { left: "4.5773%", top: "3.6980%", width: "62.7894%", height: "66.8721%" };
// The display's four corners in the video, 2.5 pixels out into the bezel, which is the same near-black in both: the
// video's edge never shows, whatever the browser rounds.
const DISPLAY = "polygon(-0.11% 5.81%, 88.89% -0.08%, 100.15% 85.16%, 10.81% 99.99%)";

const ALT =
  "Hirvello’s recruiter workspace on a laptop, beside a cup of coffee. In the demo on its screen a recruiter opens a Product Designer job and five people apply, Screen all lays out the evidence from each application, then one applicant moves to interview, has one scheduled and is hired.";

/**
 * The hero's laptop. The picture is the whole of it for anyone who prefers reduced motion or saves data, and until
 * the video loads; the video then plays on the display alone, so the laptop, the cup and the page never move.
 */
export function HeroLaptop({ className }: { className?: string }) {
  return (
    <div className={cn("relative", className)}>
      <Image
        src={PICTURE.src}
        width={PICTURE.width}
        height={PICTURE.height}
        alt={ALT}
        preload
        fetchPriority="high"
        sizes="(min-width: 1440px) 750px, (min-width: 1024px) 52vw, (min-width: 640px) min(44rem, calc(100vw - 4rem)), calc(100vw - 2.5rem)"
        className="h-auto w-full select-none"
      />
      <HeroDemoVideo screen={SCREEN} clipPath={DISPLAY} />
    </div>
  );
}
