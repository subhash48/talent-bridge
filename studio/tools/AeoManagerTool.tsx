import { BulbOutlineIcon } from "@sanity/icons/BulbOutline";
import { Badge, Box, Button, Card, Container, Flex, Heading, Spinner, Stack, Text } from "@sanity/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useClient, type Tool } from "sanity";
import { useRouter } from "sanity/router";

import { AEO_TYPES, auditAeo, PLACING_TYPES, STRUCTURED_DATA, type AeoItem } from "../configuration/aeo-audit";
import { API_VERSION } from "../configuration/env";
import type { Level } from "../configuration/seo-audit";

/*
 * AEO Manager: are the questions, definitions and articles clear, current, sourced and attributable, and what
 * structured data does the website publish from them. It reads the latest version of each (drafts included) and
 * changes nothing; Open takes the editor to the document.
 */

const LEVELS: Record<Level, { label: string; tone: "critical" | "caution" | "default" }> = {
  critical: { label: "Fix", tone: "critical" },
  caution: { label: "Improve", tone: "caution" },
  info: { label: "Note", tone: "default" },
};
const KINDS = ["All", "Question", "Definition", "Article", "Organization"] as const;

function Row({ item }: { item: AeoItem }) {
  const router = useRouter();
  return (
    <Card padding={3} radius={2} border>
      <Stack gap={3}>
        <Flex justify="space-between" align="flex-start" gap={3}>
          <Stack gap={2}>
            <Text size={0} muted>
              {item.kind}
            </Text>
            <Text size={1} weight="medium">
              {item.name}
            </Text>
          </Stack>
          <Flex gap={2} align="center">
            {!item.issues.some((issue) => issue.level !== "info") && <Badge tone="positive">OK</Badge>}
            <Button text="Open" mode="ghost" fontSize={1} padding={2} onClick={() => router.navigateIntent("edit", { id: item.id, type: item.type })} />
          </Flex>
        </Flex>
        {item.issues.map((issue, index) => (
          <Flex key={index} gap={3} align="flex-start">
            <Box style={{ minWidth: 70 }}>
              <Badge tone={LEVELS[issue.level].tone}>{LEVELS[issue.level].label}</Badge>
            </Box>
            <Text size={1}>{issue.message}</Text>
          </Flex>
        ))}
      </Stack>
    </Card>
  );
}

function AeoManagerPage() {
  const client = useClient({ apiVersion: API_VERSION });
  const raw = useMemo(() => client.withConfig({ perspective: "raw" }), [client]);
  const [result, setResult] = useState<ReturnType<typeof auditAeo> | null>(null);
  const [kind, setKind] = useState<(typeof KINDS)[number]>("All");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const docs = await raw.fetch(`*[_type in $types]`, { types: [...AEO_TYPES, ...PLACING_TYPES] }, { tag: "hirvello.aeo-audit" });
      setResult(auditAeo(docs, { now: new Date().toISOString() }));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }, [raw]);

  useEffect(() => {
    void load();
  }, [load]);

  const items = result?.items.filter((item) => kind === "All" || item.kind === kind) ?? [];

  return (
    <Box padding={4} style={{ overflow: "auto", height: "100%" }}>
      <Container width={3}>
        <Stack gap={5}>
          <Stack gap={3}>
            <Heading as="h1" size={3}>
              AEO Manager
            </Heading>
            <Text muted>
              Answer engines (AI assistants and AI search) are likelier to use content that is clear, current, sourced and signed. This checks the questions, definitions and
              articles for exactly that. It can&rsquo;t make any assistant quote Hirvello, and it promises no rankings or citations. Write only what&rsquo;s true today: no invented
              figures, no made-up customer stories.
            </Text>
          </Stack>
          {error && (
            <Card padding={3} radius={2} tone="critical">
              <Text size={1}>Couldn&rsquo;t read the content: {error}</Text>
            </Card>
          )}
          {!result && !error && <Spinner />}
          {result && (
            <>
              <Flex gap={2} align="center" wrap="wrap">
                <Badge tone="critical">{result.counts.critical} to fix</Badge>
                <Badge tone="caution">{result.counts.caution} to improve</Badge>
                <Button text="Check again" mode="bleed" onClick={() => void load()} />
              </Flex>
              <Flex gap={2} wrap="wrap">
                {KINDS.map((option) => (
                  <Button key={option} text={option === "All" || option === "Organization" ? option : `${option}s`} mode={kind === option ? "default" : "ghost"} onClick={() => setKind(option)} />
                ))}
              </Flex>
              <Stack gap={2}>
                {items.length ? items.map((item) => <Row key={item.id} item={item} />) : <Text size={1}>Nothing here yet.</Text>}
              </Stack>
            </>
          )}
          <Card padding={4} radius={3} border>
            <Stack gap={4}>
              <Heading as="h2" size={1}>
                Structured data the website publishes
              </Heading>
              <Text size={1} muted>
                Built from the content above, never typed by hand, and always the same words the page shows. Check a live page with Google&rsquo;s Rich Results Test.
              </Text>
              {STRUCTURED_DATA.map((row) => (
                <Stack key={row.type} gap={2}>
                  <Text size={1} weight="medium">
                    {row.type}
                  </Text>
                  <Text size={1} muted>
                    {row.where}. From: {row.from}.
                  </Text>
                </Stack>
              ))}
              <Text size={1} muted>
                Also: /llms.txt, a plain summary of the public pages, articles, definitions and answers for AI assistants, unless Site settings keep AI crawlers out.
              </Text>
            </Stack>
          </Card>
        </Stack>
      </Container>
    </Box>
  );
}

export const aeoManagerTool: Tool = {
  name: "aeo",
  title: "AEO Manager",
  icon: BulbOutlineIcon,
  component: AeoManagerPage,
};
