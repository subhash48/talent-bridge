/** A résumé line as a quotation: without the bullet or number it was listed under. */
export function quoteText(line: string): string {
  return line.replace(/^\s*(?:[-*•–▪●◦]|\d+[.)])\s+/, "");
}
