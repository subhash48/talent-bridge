import { Flex, Text } from "@sanity/ui";

/** Hirvello's mark (the same tile, V and spark as frontend/app/icon.svg), for the Studio's navigation bar and tab. */
export function HirvelloMark({ size = 24 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="17" fill="#2456cf" />
      <path d="M18 24 32 41 46 24" fill="none" stroke="#f8fbff" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="46.5" cy="15" r="3.6" fill="#cfe4ff" />
    </svg>
  );
}

/** The navigation bar's title: the mark, "hirvello" with its blue v, and what this is. */
export function StudioLogo() {
  return (
    <Flex align="center" gap={2} paddingX={1}>
      <HirvelloMark size={22} />
      <Text size={1} weight="bold">
        hir<span style={{ color: "#3266ff" }}>v</span>ello
      </Text>
      <Text size={1} muted>
        Marketing Studio
      </Text>
    </Flex>
  );
}
