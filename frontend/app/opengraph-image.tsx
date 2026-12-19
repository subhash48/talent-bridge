import { ImageResponse } from "next/og";

import { MARK_PATHS } from "@/components/shared/HirvelloLogo";

// The preview a shared link shows: the logo, Bobby's hello and headline, and Bobby himself, drawn (no picture file).
export const alt = "Hirvello. Hi, I’m Bobby. Job hunting? I’m on it.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", backgroundColor: "#f5f8fc", padding: "0 80px" }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <svg viewBox="0 0 40 34" width={46} height={39}>
              {MARK_PATHS.map((d) => (
                <path key={d} d={d} fill="#2f6bff" />
              ))}
            </svg>
            <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: -2, color: "#14233b" }}>Hirvello</div>
          </div>
          <div style={{ marginTop: 56, fontSize: 34, fontWeight: 600, letterSpacing: -1, color: "#14233b" }}>Hi, I’m Bobby.</div>
          <div style={{ marginTop: 14, fontSize: 92, fontWeight: 800, letterSpacing: -5, lineHeight: 1, color: "#14233b" }}>Job hunting?</div>
          <div style={{ marginTop: 6, fontSize: 92, fontWeight: 800, letterSpacing: -5, lineHeight: 1, color: "#2f6bff" }}>I’m on it.</div>
        </div>
        <div
          style={{
            width: 330,
            height: 330,
            borderRadius: 999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 40,
            backgroundImage: "radial-gradient(circle at 34% 28%, #9cc4ff 0%, #2f6bff 30%, #0b2fb8 68%, #061a78 100%)",
            boxShadow: "0 40px 80px -30px rgba(47,107,255,0.7)",
          }}
        >
          <div style={{ width: 30, height: 72, borderRadius: 99, backgroundColor: "#fdfeff", boxShadow: "0 0 24px #91ebff" }} />
          <div style={{ width: 30, height: 72, borderRadius: 99, backgroundColor: "#fdfeff", boxShadow: "0 0 24px #91ebff" }} />
        </div>
      </div>
    ),
    size,
  );
}
