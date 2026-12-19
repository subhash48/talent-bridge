import { serializeJsonLd } from "@/lib/cms/json-ld";

type JsonLdData = Record<string, unknown>;

/** Structured data for search engines. The JSON is escaped (serializeJsonLd), so content can't break out of the tag. */
export function JsonLd({ data }: { data: JsonLdData | (JsonLdData | null)[] | null }) {
  const items = (Array.isArray(data) ? data : [data]).filter((item): item is JsonLdData => Boolean(item));
  if (!items.length) return null;
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(items.length === 1 ? items[0] : items) }} />;
}
