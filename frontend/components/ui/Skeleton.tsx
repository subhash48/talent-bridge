import { cn } from "@/lib/utils";

/** A placeholder while something loads: a pale shape with a soft light sweeping across it (still, with reduced motion). */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("shimmer rounded-[12px]", className)} />;
}
