import Link from "next/link";

import { HirvelloMark } from "@/components/shared/HirvelloLogo";
import { buttonStyles } from "@/components/ui/Button";

export default function NotFound() {
  return (
    <main className="sky-backdrop flex min-h-dvh flex-col items-center justify-center px-5 text-center">
      <HirvelloMark className="h-12" />
      <p className="mt-10 text-[12px] font-medium tracking-[0.16em] text-faint uppercase">404</p>
      <h1 className="mt-4 text-[clamp(2rem,3.6vw,2.75rem)] leading-[1.05] font-normal tracking-[-0.04em] text-ink">This page doesn&apos;t exist</h1>
      <p className="mt-3 max-w-sm text-charcoal">The link may be out of date, or the record may have been removed.</p>
      <Link href="/" className={buttonStyles({ variant: "secondary", size: "lg", className: "mt-9 px-5" })}>
        Back to Hirvello
      </Link>
    </main>
  );
}
