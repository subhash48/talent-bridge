import { AlertCircle, CircleCheck, CircleDashed, CircleHelp, CircleMinus, RotateCw, Sparkles, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/utils";
import { STATUS_LABELS, type EvidenceStatus } from "@/types/career";

// Each status pairs a word with its colour and icon, so colour is never the only signal.
const STATUS: Record<EvidenceStatus, { icon: LucideIcon; tone: string }> = {
  evidenced: { icon: CircleCheck, tone: "bg-success/[0.08] text-success ring-success/20" },
  partially_evidenced: { icon: CircleDashed, tone: "bg-caution/[0.08] text-caution ring-caution/20" },
  related: { icon: CircleHelp, tone: "bg-accent-soft text-brand-ink ring-brand-ink/15" },
  needs_verification: { icon: CircleHelp, tone: "bg-caution/[0.08] text-caution ring-caution/20" },
  not_evidenced: { icon: CircleMinus, tone: "bg-ink/[0.05] text-charcoal ring-ink/10" },
};

export function StatusBadge({ status, className }: { status: EvidenceStatus; className?: string }) {
  const { icon: Icon, tone } = STATUS[status];
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[12px] font-medium ring-1 ring-inset", tone, className)}>
      <Icon aria-hidden className="size-3.5" />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function PanelLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}

export function PanelError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-[14px] border border-danger/20 bg-danger/[0.04] p-4 text-sm text-ink">
      <p className="flex items-start gap-2">
        <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
        {message}
      </p>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RotateCw aria-hidden /> Try again
        </Button>
      )}
    </div>
  );
}

/** Says whether an answer came from the AI (checked against the résumé) or from Hirvello's rules. */
export function GeneratorNote({ generator, children }: { generator: "ai" | "rules"; children?: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-[12px] text-stone">
      <Sparkles aria-hidden className="mt-0.5 size-3.5 shrink-0 text-brand-ink" />
      <span>
        {generator === "ai" ? "Written with AI and checked against your résumé and the job." : "Written from your résumé and the job by Hirvello's rules."}
        {children && <> {children}</>}
      </span>
    </p>
  );
}

export function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h3 className={cn("text-[0.9375rem] font-semibold text-ink", className)}>{children}</h3>;
}

/** A list of plain sentences, or nothing when it's empty. */
export function Bullets({ items, className }: { items: string[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <ul className={cn("flex list-disc flex-col gap-1.5 pl-5 text-sm leading-relaxed text-charcoal marker:text-faint", className)}>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
