import { CheckmarkCircleIcon } from "@sanity/icons/CheckmarkCircle";
import { CogIcon } from "@sanity/icons/Cog";
import { WarningOutlineIcon } from "@sanity/icons/WarningOutline";
import { Badge, Box, Button, Card, Container, Flex, Heading, Spinner, Stack, Text } from "@sanity/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useClient, useCurrentUser, type Tool } from "sanity";

import { API_VERSION, apiHost, dataset, previewOrigin, projectId, requireSecondApprover } from "../configuration/env";
import { initialDocument, missingSingletons, singletonStatus, SINGLETONS, type DocumentStatus } from "../configuration/documents";
import { isAdministrator } from "../configuration/workflow";

/*
 * Administration: is the Studio set up, do the website's documents exist, who may do what, and is the publish webhook
 * delivering. Only an Administrator can create documents here; everyone else sees the same page read-only.
 */

const STATUS: Record<DocumentStatus, { label: string; tone: "positive" | "caution" | "critical" }> = {
  missing: { label: "Missing", tone: "critical" },
  draftOnly: { label: "Draft only, never published", tone: "caution" },
  published: { label: "Published", tone: "positive" },
  publishedWithDraft: { label: "Published, with unpublished changes", tone: "positive" },
};

/** What each Sanity role can do in this project. Sanity enforces these on its API, whatever the Studio shows. */
export const ROLE_MATRIX = [
  { role: "Administrator", sanity: "administrator", can: "Edit, approve and publish everything; change Design & Branding and site-wide settings; manage members and roles at sanity.io/manage." },
  { role: "Editor", sanity: "editor", can: "Edit, approve and publish content. The publisher role." },
  { role: "Contributor", sanity: "contributor", can: "Edit drafts and ask for a review. Sanity refuses a Contributor's publish." },
  { role: "Viewer", sanity: "viewer", can: "Read and preview. Sanity refuses every change." },
];

type Hook = { id: string; name?: string; url?: string; dataset?: string; isDisabled?: boolean; rule?: { on?: string[]; filter?: string } };
type Attempt = { id: string; createdAt?: string; resultCode?: number; isFailure?: boolean; failureReason?: string };

function Section({ title, children, note }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <Card padding={4} radius={3} border>
      <Stack gap={4}>
        <Stack gap={2}>
          <Heading as="h2" size={1}>
            {title}
          </Heading>
          {note && (
            <Text size={1} muted>
              {note}
            </Text>
          )}
        </Stack>
        {children}
      </Stack>
    </Card>
  );
}

function Check({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <Flex gap={3} align="flex-start">
      <Text size={2}>{ok ? <CheckmarkCircleIcon style={{ color: "var(--card-badge-positive-icon-color)" }} /> : <WarningOutlineIcon style={{ color: "var(--card-badge-caution-icon-color)" }} />}</Text>
      <Stack gap={2}>
        <Text size={1} weight="medium">
          {label}
        </Text>
        <Text size={1} muted>
          {detail}
        </Text>
      </Stack>
    </Flex>
  );
}

function WebsiteDocuments({ admin }: { admin: boolean }) {
  const client = useClient({ apiVersion: API_VERSION });
  const raw = useMemo(() => client.withConfig({ perspective: "raw" }), [client]);
  const [existing, setExisting] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "positive" | "critical"; text: string } | null>(null);

  const load = useCallback(async () => {
    const ids = SINGLETONS.flatMap((singleton) => [singleton.id, `drafts.${singleton.id}`]);
    const found = await raw.fetch<string[]>(`*[_id in $ids]._id`, { ids }, { tag: "hirvello.setup" });
    setExisting(new Set(found));
  }, [raw]);

  useEffect(() => {
    load().catch((error: Error) => setMessage({ tone: "critical", text: `Couldn't read the documents: ${error.message}` }));
  }, [load]);

  const missing = existing ? missingSingletons(existing) : [];

  async function createMissing() {
    setBusy(true);
    setMessage(null);
    try {
      const transaction = raw.transaction();
      for (const singleton of missing) transaction.createIfNotExists(initialDocument(singleton));
      await transaction.commit({ tag: "hirvello.setup", visibility: "sync" });
      setMessage({ tone: "positive", text: `Created ${missing.length} document${missing.length === 1 ? "" : "s"} with the website's current copy. Nothing on the website changed.` });
      await load();
    } catch (error) {
      setMessage({ tone: "critical", text: `Nothing was created: ${(error as Error).message}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="Website documents"
      note="Each page the Studio writes is one document. Until it exists, Preview says “Missing a main document” for that page. Creating it copies the words the website shows today, published, so visitors see no change."
    >
      {!existing ? (
        <Flex gap={2} align="center">
          <Spinner muted />
          <Text size={1} muted>
            Checking…
          </Text>
        </Flex>
      ) : (
        <Stack gap={3} as="ul" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {SINGLETONS.map((singleton) => {
            const status = STATUS[singletonStatus(singleton.id, existing)];
            return (
              <Flex as="li" key={singleton.id} gap={3} align="center" justify="space-between">
                <Text size={1}>
                  {singleton.title}
                  {singleton.route && <span style={{ opacity: 0.6 }}> · {singleton.route}</span>}
                </Text>
                <Badge tone={status.tone}>{status.label}</Badge>
              </Flex>
            );
          })}
        </Stack>
      )}
      {existing && missing.length > 0 && (
        <Stack gap={2}>
          <Box>
            <Button
              text={busy ? "Creating…" : `Create ${missing.length} missing document${missing.length === 1 ? "" : "s"} from the website`}
              tone="primary"
              disabled={!admin || busy}
              onClick={createMissing}
            />
          </Box>
          {!admin && (
            <Text size={1} muted>
              Only an Administrator can create them.
            </Text>
          )}
        </Stack>
      )}
      {existing && missing.length === 0 && (
        <Text size={1} muted>
          Every document exists.
        </Text>
      )}
      {message && (
        <Card padding={3} radius={2} tone={message.tone}>
          <Text size={1}>{message.text}</Text>
        </Card>
      )}
    </Section>
  );
}

function PublishWebhook() {
  const client = useClient({ apiVersion: API_VERSION });
  const hooksClient = useMemo(() => client.withConfig({ apiVersion: "2021-10-04" }), [client]);
  const [state, setState] = useState<{ hooks: (Hook & { attempts: Attempt[] })[] } | { error: string } | null>(null);
  const expected = `${previewOrigin}/api/revalidate`;

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const hooks = await hooksClient.request<Hook[]>({ uri: "/hooks", tag: "hirvello.setup" });
        const withAttempts = await Promise.all(
          hooks.map(async (hook) => ({
            ...hook,
            attempts: await hooksClient.request<Attempt[]>({ uri: `/hooks/${encodeURIComponent(hook.id)}/attempts`, tag: "hirvello.setup" }).catch(() => []),
          })),
        );
        if (live) setState({ hooks: withAttempts });
      } catch (error) {
        if (live) setState({ error: (error as { statusCode?: number }).statusCode === 403 ? "Your role can't read the project's webhooks: an Administrator can." : (error as Error).message });
      }
    })();
    return () => {
      live = false;
    };
  }, [hooksClient]);

  return (
    <Section title="Publish webhook" note={`Publishing tells the website to refresh within seconds. Sanity sends a signed request to ${expected}; without it, published changes still appear within 10 minutes.`}>
      {!state && <Spinner muted />}
      {state && "error" in state && <Check ok={false} label="Couldn't read the webhooks" detail={state.error} />}
      {state && "hooks" in state && state.hooks.length === 0 && <Check ok={false} label="No webhook" detail={`Add one at sanity.io/manage (API → Webhooks) for ${expected}. docs/marketing-studio.md lists its settings.`} />}
      {state &&
        "hooks" in state &&
        state.hooks.map((hook) => {
          const last = hook.attempts[0];
          const pointsHere = hook.url === expected;
          return (
            <Stack key={hook.id} gap={3}>
              <Check
                ok={pointsHere && !hook.isDisabled}
                label={`${hook.name || "Webhook"}${hook.isDisabled ? " (disabled)" : ""}`}
                detail={`${hook.url ?? "no address"}${pointsHere ? "" : ` · expected ${expected}`} · dataset ${hook.dataset ?? "?"}`}
              />
              <Text size={1} muted>
                {last
                  ? `Last delivery ${last.createdAt ? new Date(last.createdAt).toLocaleString() : ""}: ${last.isFailure ? `failed (${last.resultCode ?? last.failureReason ?? "no answer"})` : `delivered (${last.resultCode})`}. ${hook.attempts.length} recent attempt${hook.attempts.length === 1 ? "" : "s"}, ${hook.attempts.filter((attempt) => attempt.isFailure).length} failed.`
                  : "No deliveries yet: publish something to send one."}
              </Text>
            </Stack>
          );
        })}
    </Section>
  );
}

function AdministrationPage() {
  const user = useCurrentUser();
  const admin = isAdministrator(user?.roles);
  const roles = user?.roles.map((role) => role.title || role.name).join(", ") || "none";
  return (
    <Box padding={[3, 4, 5]} style={{ overflow: "auto", height: "100%" }}>
      <Container width={2}>
        <Stack gap={5}>
          <Stack gap={3}>
            <Heading as="h1" size={3}>
              Administration
            </Heading>
            <Text muted>
              Signed in as {user?.name ?? "?"} ({roles}). The Studio edits the public marketing pages only: it has no access to Hirvello&rsquo;s product, accounts, prices or
              code.
            </Text>
          </Stack>

          <Section title="Setup">
            <Stack gap={4}>
              <Check ok={projectId !== "unconfigured"} label="Sanity project" detail={projectId === "unconfigured" ? "SANITY_STUDIO_PROJECT_ID isn't set where the Studio is built." : `${projectId} · dataset ${dataset}`} />
              <Check ok={/^https:\/\//.test(previewOrigin)} label="Preview opens the website" detail={previewOrigin} />
              <Check ok={requireSecondApprover} label="A second person approves" detail={requireSecondApprover ? "Whoever asks for a review can't approve it." : "Turned off (SANITY_STUDIO_REQUIRE_SECOND_APPROVER=false)."} />
              {apiHost && <Check ok={false} label="Test API" detail={`This Studio talks to a stand-in at ${apiHost}, for tests only.`} />}
            </Stack>
          </Section>

          <WebsiteDocuments admin={admin} />

          <Section
            title="Roles and permissions"
            note="Members and their roles are managed at sanity.io/manage, by an Administrator. Sanity checks the role on every request; the Studio's buttons only follow it."
          >
            <Stack gap={3}>
              {ROLE_MATRIX.map((row) => (
                <Flex key={row.role} gap={3} align="flex-start">
                  <Box style={{ minWidth: 110 }}>
                    <Badge tone={user?.roles.some((role) => role.name === row.sanity) ? "primary" : "default"}>{row.role}</Badge>
                  </Box>
                  <Text size={1}>{row.can}</Text>
                </Flex>
              ))}
              <Text size={1} muted>
                On Sanity&rsquo;s Free plan every member is an Administrator, so review is a safeguard rather than a lock. Growth adds Editor, Contributor and Viewer. Only Enterprise
                custom roles can stop an Editor from publishing Design &amp; Branding.
              </Text>
            </Stack>
          </Section>

          <PublishWebhook />
        </Stack>
      </Container>
    </Box>
  );
}

export const administrationTool: Tool = {
  name: "administration",
  title: "Administration",
  icon: CogIcon,
  component: AdministrationPage,
};
