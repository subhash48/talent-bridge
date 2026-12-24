import { Fragment } from "react";

import { accentLines } from "@/lib/cms/shape";

/**
 * A headline as the Marketing Studio writes it: a line break where the editor typed one, and the accent words (if the
 * headline contains them) in the brand blue, the way the built-in headlines have always looked.
 */
export function AccentText({ text, accent }: { text: string; accent?: string | null }) {
  return accentLines(text, accent).map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {line.before}
      {line.accent && (
        <span data-accent className="text-accent">
          {line.accent}
        </span>
      )}
      {line.after}
    </Fragment>
  ));
}
