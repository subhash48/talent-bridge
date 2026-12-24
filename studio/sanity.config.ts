import "@fontsource-variable/manrope";

import { visionTool } from "@sanity/vision";
import { defineConfig, defineSingleton } from "sanity";
import { media } from "sanity-plugin-media";
import { presentationTool } from "sanity/presentation";
import { structureTool } from "sanity/structure";

import { HirvelloMark, StudioLogo } from "./components/Logo";
import { resolveActions, ReviewBadge, REVIEWED_TYPES } from "./configuration/actions";
import { API_VERSION, apiHost, dataset, projectId } from "./configuration/env";
import { presentationOptions } from "./configuration/presentation";
import { SINGLETONS } from "./configuration/documents";
import { defaultDocumentNode, structure } from "./configuration/structure";
import { hirvelloTheme } from "./configuration/theme";
import { isAdministrator } from "./configuration/workflow";
import { schemaTypes } from "./schemas";
import { administrationTool } from "./tools/AdministrationTool";
import { aeoManagerTool } from "./tools/AeoManagerTool";
import { seoManagerTool } from "./tools/SeoManagerTool";

/**
 * Hirvello Marketing Studio (studio.hirvello.com): where the marketing team edits the public website's words,
 * pictures, articles, questions and answers, and SEO, previews drafts, and publishes. It edits content only: the
 * website's layouts and the product (sign-in, applications, recruiting, Supabase) are out of its reach.
 */
export default defineConfig({
  name: "hirvello",
  title: "Hirvello Marketing Studio",
  icon: HirvelloMark,
  projectId,
  dataset,
  ...(apiHost ? { apiHost } : {}),
  theme: hirvelloTheme,
  studio: { components: { logo: StudioLogo } },

  plugins: [
    structureTool({ title: "Content", structure, defaultDocumentNode }),
    presentationTool(presentationOptions),
    media(),
    // The query playground reads the raw dataset: engineering only (see tools below).
    visionTool({ defaultApiVersion: API_VERSION, title: "Queries" }),
  ],

  // Administration is everyone's (read-only unless you're an Administrator); the query playground is for administrators.
  tools: (previous, { currentUser }) => {
    const tools = [...previous, seoManagerTool, aeoManagerTool, administrationTool];
    return isAdministrator(currentUser?.roles) ? tools : tools.filter((tool) => tool.name !== "vision");
  },

  schema: { types: schemaTypes },

  document: {
    singletons: SINGLETONS.map(({ id, title }) => defineSingleton({ documentId: id, schemaType: id, title })),
    actions: resolveActions,
    badges: (previous, context) => (REVIEWED_TYPES.includes(context.schemaType) ? [...previous, ReviewBadge] : previous),
  },
});
