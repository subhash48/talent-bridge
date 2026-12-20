import { ImageResponse } from "next/og";

import { MARK_PATHS } from "@/components/shared/HirvelloLogo";

// The preview a shared link shows, in the approved palette: the logo, the home page's headline (its last words in
// teal) and Bobby on two faint orbits, all drawn here (no picture file).
export const alt = "Hirvello: the hiring agent that finds the real ones.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#0b1519";
const TEAL = "#08636c";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", backgroundColor: "#e2f2f8", padding: "0 80px", position: "relative" }}>
        <svg viewBox="0 0 600 300" width={760} height={380} style={{ position: "absolute", right: -150, top: 125 }}>
          <ellipse cx="300" cy="150" rx="290" ry="92" transform="rotate(-13 300 150)" fill="none" stroke="rgba(8,99,108,0.22)" strokeWidth="1.5" />
          <ellipse cx="300" cy="150" rx="250" ry="84" transform="rotate(30 300 150)" fill="none" stroke="rgba(8,99,108,0.14)" strokeWidth="1.5" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <svg viewBox="0 0 40 34" width={46} height={39}>
              {MARK_PATHS.map((d) => (
                <path key={d} d={d} fill={TEAL} />
              ))}
            </svg>
            <div style={{ fontSize: 42, fontWeight: 500, letterSpacing: -1.5, color: INK }}>Hirvello</div>
          </div>
          <div style={{ marginTop: 64, fontSize: 82, fontWeight: 400, letterSpacing: -3.5, lineHeight: 1.02, color: INK }}>The hiring agent</div>
          <div style={{ fontSize: 82, fontWeight: 400, letterSpacing: -3.5, lineHeight: 1.02, color: INK }}>that finds the</div>
          <div style={{ fontSize: 82, fontWeight: 400, letterSpacing: -3.5, lineHeight: 1.02, color: TEAL }}>real ones.</div>
        </div>
        <div
          style={{
            width: 280,
            height: 280,
            borderRadius: 999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 34,
            marginRight: 40,
            backgroundImage: "radial-gradient(circle at 34% 28%, #a7f0f4 0%, #1aa3ad 26%, #08636c 62%, #04343a 100%)",
            boxShadow: "0 40px 80px -30px rgba(8,80,90,0.6)",
          }}
        >
          <div style={{ width: 26, height: 62, borderRadius: 99, backgroundColor: "#f4fefe", boxShadow: "0 0 24px #a0f5fa" }} />
          <div style={{ width: 26, height: 62, borderRadius: 99, backgroundColor: "#f4fefe", boxShadow: "0 0 24px #a0f5fa" }} />
        </div>
      </div>
    ),
    size,
  );
}
