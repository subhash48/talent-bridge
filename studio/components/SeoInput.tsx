import { Badge, Box, Card, Flex, Stack, Text } from "@sanity/ui";
import { useFormValue, type ObjectInputProps } from "sanity";

import { dataset, previewOrigin, projectId } from "../configuration/env";
import { imageUrlFromRef, lengthAdvice } from "../configuration/workflow";

type SeoValue = { title?: string; description?: string; socialTitle?: string; socialDescription?: string; noIndex?: boolean; socialImage?: { asset?: { _ref?: string }; alt?: string } };
type DocumentValue = { _type?: string; title?: string; excerpt?: string; slug?: { current?: string }; route?: string; mainImage?: { asset?: { _ref?: string } } };

const PATHS: Record<string, string> = { homePage: "/", recruitersPage: "/for-recruiters", candidatesPage: "/for-candidates", smallBusinessPage: "/for-small-businesses", pricingPage: "/pricing" };

function pathOf(document: DocumentValue | undefined): string {
  if (!document?._type) return "/";
  if (document._type === "post") return `/blog/${document.slug?.current ?? "…"}`;
  if (document._type === "routeSeo") return document.route ?? "/";
  return PATHS[document._type] ?? "/";
}

const TONES = { ok: "positive", caution: "caution", critical: "critical" } as const;

/**
 * The SEO fields, with what they'll look like above them: the search result (title, address, description) and the card
 * a shared link shows, plus length advice for the title and description. Falls back the way the website does: an
 * empty title or description shows the page's own.
 */
export function SeoInput(props: ObjectInputProps<SeoValue>) {
  const document = useFormValue([]) as DocumentValue | undefined;
  const value = props.value ?? {};
  const host = previewOrigin.replace(/^https?:\/\//, "");
  const title = value.title?.trim() || document?.title || "The page's own title";
  const description = value.description?.trim() || document?.excerpt || "The page's own description.";
  const imageRef = value.socialImage?.asset?._ref ?? document?.mainImage?.asset?._ref;
  const image = imageUrlFromRef(imageRef, projectId, dataset, 600);
  const titleAdvice = lengthAdvice("title", value.title);
  const descriptionAdvice = lengthAdvice("description", value.description);

  return (
    <Stack gap={4}>
      <Card padding={4} radius={3} border tone={value.noIndex ? "caution" : "default"}>
        <Stack gap={3}>
          <Flex align="center" justify="space-between" gap={2}>
            <Text size={1} weight="semibold" muted>
              Search result preview
            </Text>
            {value.noIndex && <Badge tone="caution">Hidden from search engines</Badge>}
          </Flex>
          <Text size={1} muted>
            {host}
            {pathOf(document) === "/" ? "" : ` › ${pathOf(document).slice(1).split("/").join(" › ")}`}
          </Text>
          <Text size={3} style={{ color: "#1a0dab" }} textOverflow="ellipsis">
            {title}
          </Text>
          <Text size={1} muted>
            {description.length > 160 ? `${description.slice(0, 157)}…` : description}
          </Text>
          <Flex gap={2} wrap="wrap">
            <Badge tone={TONES[titleAdvice.tone]}>Title: {titleAdvice.message}</Badge>
            <Badge tone={TONES[descriptionAdvice.tone]}>Description: {descriptionAdvice.message}</Badge>
          </Flex>
        </Stack>
      </Card>

      <Card radius={3} border overflow="hidden" style={{ maxWidth: 420 }}>
        {image ? (
          <img src={image} alt={value.socialImage?.alt ?? ""} style={{ display: "block", width: "100%", aspectRatio: "1200 / 630", objectFit: "cover" }} />
        ) : (
          <Box padding={4} style={{ aspectRatio: "1200 / 630", background: "linear-gradient(160deg, #f9fbff, #d6e6fc 75%, #b7d0f8)" }}>
            <Text size={1} muted>
              No sharing image: the built-in Hirvello card is used.
            </Text>
          </Box>
        )}
        <Stack gap={2} padding={3}>
          <Text size={0} muted>
            {host.toUpperCase()}
          </Text>
          <Text size={1} weight="semibold" textOverflow="ellipsis">
            {value.socialTitle?.trim() || title}
          </Text>
          <Text size={1} muted textOverflow="ellipsis">
            {value.socialDescription?.trim() || description}
          </Text>
        </Stack>
      </Card>

      {props.renderDefault(props)}
    </Stack>
  );
}
