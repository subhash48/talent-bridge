"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { formatDateTime } from "@/lib/format";
import type { CreatedInvitation } from "@/types/access";

/** The link of an invitation just made: shown this once, to pass on when it couldn't be emailed. */
export function InvitationLink({ created }: { created: CreatedInvitation }) {
  const [copied, setCopied] = useState(false);
  const sent = created.delivery !== "not_sent";
  return (
    <div className="rounded-[12px] border border-border bg-surface-raised p-3.5 text-sm" data-testid="invitation-link">
      <p className="text-charcoal">
        {sent
          ? `Invitation emailed to ${created.invitation.email}. You can also pass on this link:`
          : `Email isn't set up here, so pass this link to ${created.invitation.email} yourself:`}
      </p>
      <div className="mt-2 flex items-center gap-2">
        <Input readOnly value={created.link} aria-label="Invitation link" className="font-mono text-xs" onFocus={(event) => event.target.select()} />
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(created.link).then(() => setCopied(true));
          }}
        >
          {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="mt-2 text-xs text-faint">It works once, only for that address, until {formatDateTime(created.invitation.expiresAt)}.</p>
    </div>
  );
}
