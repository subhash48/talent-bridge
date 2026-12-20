import { cn } from "@/lib/utils";

/**
 * While an answer is on its way: three dots that rise in turn and a few words saying so. Screen readers hear the
 * words once; the dots are for the eyes. Bobby's own avatar beside it narrows his eyes at the same time.
 */
export function BobbyThinking({ label = "Bobby is thinking…", className }: { label?: string; className?: string }) {
  return (
    <span className={cn("inline-flex h-7 items-center gap-2.5 text-[13px] font-medium text-stone", className)}>
      <span aria-hidden className="inline-flex items-center gap-1">
        {[0, 160, 320].map((delay) => (
          <span key={delay} className="size-1.5 animate-typing rounded-full bg-accent" style={{ animationDelay: `${delay}ms` }} />
        ))}
      </span>
      {label}
    </span>
  );
}
