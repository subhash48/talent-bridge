import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Hirvello",
    short_name: "Hirvello",
    description: "The hiring agent that finds the real ones. AI that screens, shortlists and helps you hire the right talent, faster.",
    start_url: "/",
    display: "standalone",
    background_color: "#E2F2F8",
    theme_color: "#08636C",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
