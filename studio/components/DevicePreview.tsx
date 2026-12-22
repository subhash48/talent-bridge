import { createPreviewSecret } from "@sanity/preview-url-secret/create-secret";
import { RefreshIcon } from "@sanity/icons/Refresh";
import { Box, Button, Card, Flex, Stack, Text } from "@sanity/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useClient, useCurrentUser } from "sanity";
import type { UserViewComponent } from "sanity/structure";

import { API_VERSION, previewOrigin } from "../configuration/env";
import { DEVICES, documentPath, fitScale, previewLink } from "../configuration/paths";

type Mode = (typeof DEVICES)[number]["id"] | "all";

/** Measures an element's width, so the frames can be scaled to fit the pane. */
function useWidth() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

function DeviceFrame({ src, device, available, reload }: { src: string; device: (typeof DEVICES)[number]; available: number; reload: number }) {
  const scale = fitScale(device.width, available);
  return (
    <Stack gap={2} style={{ width: device.width * scale }}>
      <Text size={1} muted>
        {device.title} · {device.width} px{scale < 1 ? ` · shown at ${Math.round(scale * 100)}%` : ""}
      </Text>
      <div style={{ width: device.width * scale, height: device.height * scale, overflow: "hidden", borderRadius: 12, boxShadow: "0 0 0 1px var(--card-border-color)" }}>
        <iframe
          key={reload}
          title={`${device.title} preview`}
          src={src}
          data-device={device.id}
          style={{ width: device.width, height: device.height, maxWidth: "none", border: 0, transform: `scale(${scale})`, transformOrigin: "0 0", background: "var(--card-bg-color)" }}
        />
      </div>
    </Stack>
  );
}

/**
 * Devices: the document's page on the website, with its drafts, at desktop, tablet and phone widths, side by side or
 * one at a time. Each frame is the real page (not a mock-up), opened through the website's preview check with a
 * one-hour secret, exactly as the Preview tool does.
 */
export const DevicePreview: UserViewComponent = ({ document }) => {
  const client = useClient({ apiVersion: API_VERSION });
  const user = useCurrentUser();
  const displayed = document.displayed as { _type?: string; slug?: { current?: string }; route?: string };
  const path = documentPath(displayed);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("all");
  const [reload, setReload] = useState(0);
  const [ref, width] = useWidth();

  useEffect(() => {
    if (!path) return;
    let live = true;
    createPreviewSecret(client, "hirvello-devices", window.location.origin, user?.id)
      .then((result) => live && setSecret(result.secret))
      .catch((reason: { statusCode?: number; message?: string }) =>
        live && setError(reason.statusCode === 403 ? "Your role can't open previews: ask for Contributor access or above." : `The preview couldn't start: ${reason.message ?? "unknown error"}`),
      );
    return () => {
      live = false;
    };
  }, [client, path, user?.id]);

  const src = useMemo(() => (secret && path ? previewLink(previewOrigin, secret, path) : null), [secret, path]);
  const shown: (typeof DEVICES)[number][] = mode === "all" ? [...DEVICES] : DEVICES.filter((device) => device.id === mode);
  const gap = 24;
  const totalWidth = shown.reduce((sum: number, device) => sum + device.width, 0);
  // Side by side, every frame shrinks by the same factor so their sizes stay comparable.
  const shared = mode === "all" ? fitScale(totalWidth, Math.max(0, width - gap * (shown.length - 1))) : undefined;

  if (!path) {
    return (
      <Box padding={4}>
        <Text muted>This document isn&rsquo;t a page of its own. Preview the pages that use it instead (the Preview tool lists them).</Text>
      </Box>
    );
  }

  return (
    <Stack gap={4} padding={4}>
      <Flex gap={2} wrap="wrap" align="center">
        <Button text="All three" mode={mode === "all" ? "default" : "ghost"} onClick={() => setMode("all")} />
        {DEVICES.map((device) => (
          <Button key={device.id} text={device.title} mode={mode === device.id ? "default" : "ghost"} onClick={() => setMode(device.id)} />
        ))}
        <Button icon={RefreshIcon} text="Reload" mode="bleed" onClick={() => setReload((value) => value + 1)} />
        <Text size={1} muted>
          {path} · drafts included
        </Text>
      </Flex>
      {error && (
        <Card padding={3} radius={2} tone="critical">
          <Text size={1}>{error}</Text>
        </Card>
      )}
      <div ref={ref} style={{ width: "100%" }}>
        {src && (
          <Flex gap={5} align="flex-start" wrap={mode === "all" ? "nowrap" : "wrap"}>
            {shown.map((device) => (
              <DeviceFrame key={device.id} src={src} device={device} available={shared ? device.width * shared : width} reload={reload} />
            ))}
          </Flex>
        )}
      </div>
    </Stack>
  );
};
