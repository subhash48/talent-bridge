import { Fragment } from "react";

import { accentLines } from "@/lib/cms/shape";

/**
 * A headline as the Marketing Studio writes it: a line break where the editor typed one, and the accent words (if the
 * headline contains them) in steel blue and Playfair Display Italic, as in the approved skyline hero (2026-12-30).
 */
export function AccentText({ text, accent }: { text: string; accent?: string | null }) {
  return accentLines(text, accent).map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {line.before}
      {line.accent && (
        <span data-accent className="font-serif tracking-[-0.01em] text-accent italic">
          {line.accent}
        </span>
      )}
      {line.after}
    </Fragment>
  ));
}
