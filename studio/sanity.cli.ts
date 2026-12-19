import { defineCliConfig } from "sanity/cli";

/*
 * The Sanity CLI's settings (sanity dev, build, schema validate, deploy). The Studio is built to static files
 * (`npm run build` → dist/) and served at studio.hirvello.com by its own Vercel project: see docs/marketing-studio.md.
 */
export default defineCliConfig({
  api: {
    projectId: process.env.SANITY_STUDIO_PROJECT_ID?.trim() || "unconfigured",
    dataset: process.env.SANITY_STUDIO_DATASET?.trim() || "production",
  },
  // Self-hosted: Sanity's automatic Studio updates only apply to studios Sanity hosts.
  deployment: { autoUpdates: false },
});
