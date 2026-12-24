import { SearchIcon } from "@sanity/icons/Search";
import { Badge, Box, Button, Card, Container, Flex, Grid, Heading, Spinner, Stack, Text } from "@sanity/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useClient, type Tool } from "sanity";
import { useRouter } from "sanity/router";

import { API_VERSION, previewOrigin } from "../configuration/env";
import { AUDITED_TYPES, auditSite, searchSnippet, type AuditedPage, type Level } from "../configuration/seo-audit";

/*
 * SEO Manager: every page's title, description, pictures, headings and internal links checked against common
 * practice, with search previews at desktop and phone widths. It reads the latest version of each page (drafts
 * included) and changes nothing; each finding opens the page to fix it there. Not a ranking and not a Google score.
 */

const LEVELS: Record<Level, { label: string; tone: "critical" | "caution" | "default" }> = {
  critical: { label: "Fix", tone: "critical" },
  caution: { label: "Improve", tone: "caution" },
  info: { label: "Note", tone: "default" },
};

type Result = ReturnType<typeof auditSite>;

function SearchPreview({ page, device }: { page: AuditedPage; device: "desktop" | "mobile" }) {
  const snippet = searchSnippet({ title: page.builtInTitle ? `${page.name} · Hirvello` : page.title, description: page.description, path: page.path, origin: previewOrigin }, device);
  return (
    <Card padding={4} radius={3} border style={{ maxWidth: device === "desktop" ? 600 : 360, background: "#fff" }} data-testid={`search-preview-${device}`}>
      <Stack gap={3}>
        <Flex gap={2} align="center">
          <Box style={{ width: 26, height: 26, borderRadius: 13, background: "#e8f0f1", display: "grid", placeItems: "center", fontSize: 12, color: "#08636c", fontWeight: 600 }}>H</Box>
          <Stack gap={1}>
            <Text size={1} style={{ color: "#202124" }}>
              {snippet.site}
            </Text>
            <Text size={0} style={{ color: "#4d5156" }} textOverflow="ellipsis">
              {snippet.address}
            </Text>
          </Stack>
        </Flex>
        <Text size={device === "desktop" ? 3 : 2} style={{ color: "#1a0dab", lineHeight: 1.3 }}>
          {snippet.title}
        </Text>
        <Text size={1} style={{ color: "#4d5156", lineHeight: 1.5 }}>
          {snippet.description}
        </Text>
      </Stack>
    </Card>
  );
}

function PageDetail({ page }: { page: AuditedPage }) {
  const router = useRouter();
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  return (
    <Card padding={4} radius={3} border>
      <Stack gap={4}>
        <Flex justify="space-between" align="flex-start" gap={3} wrap="wrap">
          <Stack gap={2}>
            <Heading as="h2" size={1}>
              {page.name}
            </Heading>
            <Text size={1} muted>
              {page.path ?? "No address yet"}
              {page.unpublishedChanges ? " · checked with its unpublished changes" : ""}
            </Text>
          </Stack>
          <Button text="Open to fix" mode="ghost" onClick={() => router.navigateIntent("edit", { id: page.id, type: page.type })} />
        </Flex>
        <Flex gap={2}>
          <Button text="Desktop" mode={device === "desktop" ? "default" : "ghost"} onClick={() => setDevice("desktop")} />
          <Button text="Phone" mode={device === "mobile" ? "default" : "ghost"} onClick={() => setDevice("mobile")} />
        </Flex>
        <SearchPreview page={page} device={device} />
        <Text size={1} muted>
          An approximation of a search result. Google writes its own titles and snippets when it chooses to, and this preview says nothing about where the page ranks.
        </Text>
        <Stack gap={3}>
          {page.issues.length ? (
            page.issues.map((issue, index) => (
              <Flex key={index} gap={3} align="flex-start">
                <Box style={{ minWidth: 70 }}>
                  <Badge tone={LEVELS[issue.level].tone}>{LEVELS[issue.level].label}</Badge>
                </Box>
                <Text size={1}>{issue.message}</Text>
              </Flex>
            ))
          ) : (
            <Text size={1}>Nothing to fix on this page.</Text>
          )}
        </Stack>
      </Stack>
    </Card>
  );
}

function SeoManagerPage() {
  const client = useClient({ apiVersion: API_VERSION });
  const raw = useMemo(() => client.withConfig({ perspective: "raw" }), [client]);
  const [result, setResult] = useState<Result | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [docs, settings] = await Promise.all([
        raw.fetch(`*[_type in $types]`, { types: AUDITED_TYPES }, { tag: "hirvello.seo-audit" }),
        raw.fetch<{ description?: string } | null>(`*[_id == "siteSettings"][0].defaultSeo{description}`, {}, { tag: "hirvello.seo-audit" }),
      ]);
      setResult(auditSite(docs, { now: new Date().toISOString(), siteOrigin: previewOrigin, defaultDescription: settings?.description }));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }, [raw]);

  useEffect(() => {
    void load();
  }, [load]);

  const page = result?.pages.find((candidate) => candidate.id === selected) ?? result?.pages[0];

  return (
    <Box padding={4} style={{ overflow: "auto", height: "100%" }}>
      <Container width={4}>
        <Stack gap={5}>
          <Stack gap={3}>
            <Heading as="h1" size={3}>
              SEO Manager
            </Heading>
            <Text muted>
              Checks each page&rsquo;s title, description, pictures, headings and internal links against common practice, drafts included. It&rsquo;s a checklist, not a ranking
              and not a score from Google: search engines decide what they show and where.
            </Text>
          </Stack>
          {error && (
            <Card padding={3} radius={2} tone="critical">
              <Text size={1}>Couldn&rsquo;t read the pages: {error}</Text>
            </Card>
          )}
          {!result && !error && <Spinner />}
          {result && (
            <>
              <Flex gap={2} align="center" wrap="wrap">
                <Badge tone="critical">{result.counts.critical} to fix</Badge>
                <Badge tone="caution">{result.counts.caution} to improve</Badge>
                <Badge>{result.pages.length} pages checked</Badge>
                <Button text="Check again" mode="bleed" onClick={() => void load()} />
              </Flex>
              <Grid gridTemplateColumns={[1, 1, 2]} gap={4}>
                <Stack gap={2}>
                  {result.pages.map((candidate) => {
                    const critical = candidate.issues.filter((issue) => issue.level === "critical").length;
                    const caution = candidate.issues.filter((issue) => issue.level === "caution").length;
                    return (
                      <Card
                        key={candidate.id}
                        as="button"
                        padding={3}
                        radius={2}
                        border
                        tone={candidate.id === page?.id ? "primary" : "default"}
                        onClick={() => setSelected(candidate.id)}
                        style={{ textAlign: "left", cursor: "pointer" }}
                      >
                        <Flex justify="space-between" gap={3} align="center">
                          <Stack gap={2}>
                            <Text size={1} weight="medium">
                              {candidate.name}
                            </Text>
                            <Text size={0} muted>
                              {candidate.path ?? "No address yet"}
                              {candidate.neverPublished ? " · never published" : candidate.unpublishedChanges ? " · unpublished changes" : ""}
                            </Text>
                          </Stack>
                          <Flex gap={1}>
                            {critical > 0 && <Badge tone="critical">{critical}</Badge>}
                            {caution > 0 && <Badge tone="caution">{caution}</Badge>}
                            {!critical && !caution && <Badge tone="positive">OK</Badge>}
                          </Flex>
                        </Flex>
                      </Card>
                    );
                  })}
                </Stack>
                {page && <PageDetail key={page.id} page={page} />}
              </Grid>
            </>
          )}
        </Stack>
      </Container>
    </Box>
  );
}

export const seoManagerTool: Tool = {
  name: "seo",
  title: "SEO Manager",
  icon: SearchIcon,
  component: SeoManagerPage,
};
