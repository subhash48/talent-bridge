/**
 * "This employer may call or text me": asked only once a number is typed, never ticked for them. Without it the
 * application still goes, and the number isn't passed on.
 */
export function PhoneConsent({ id, employer, checked, onChange }: { id: string; employer: string | null; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label htmlFor={id} className="mt-2 flex items-start gap-2 text-[13px] leading-snug text-charcoal">
      <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]" />
      <span>
        {employer ?? "The employer"} may call or text me about this application.
        {!checked && <span className="block text-stone">Without this, your number isn&apos;t passed on.</span>}
      </span>
    </label>
  );
}
