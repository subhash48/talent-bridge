import { ClockIcon } from "@sanity/icons/Clock";
import { ColorWheelIcon } from "@sanity/icons/ColorWheel";
import { CogIcon } from "@sanity/icons/Cog";
import { ComposeIcon } from "@sanity/icons/Compose";
import { DocumentTextIcon } from "@sanity/icons/DocumentText";
import { DocumentsIcon } from "@sanity/icons/Documents";
import { EditIcon } from "@sanity/icons/Edit";
import { HelpCircleIcon } from "@sanity/icons/HelpCircle";
import { MenuIcon } from "@sanity/icons/Menu";
import { PublishIcon } from "@sanity/icons/Publish";
import { RestoreIcon } from "@sanity/icons/Restore";
import { SearchIcon } from "@sanity/icons/Search";
import { TagIcon } from "@sanity/icons/Tag";
import { UserIcon } from "@sanity/icons/User";
import { WarningOutlineIcon } from "@sanity/icons/WarningOutline";
import type { DefaultDocumentNodeResolver, StructureResolver } from "sanity/structure";

import { DevicePreview } from "../components/DevicePreview";

import { PAGE_SINGLETONS } from "./documents";
import { API_VERSION } from "./env";

/*
 * The Studio's left-hand navigation, in the order the marketing team works: the pages, SEO, questions and answers, the
 * blog, then what's unpublished, what's waiting for review, and what changed recently. Media (the image library) and
 * Preview (the live website with drafts) are tools in the top bar.
 */

/** Every type the marketing team edits (lists across types use it). */
const MARKETING_TYPES = ["homePage", "recruitersPage", "candidatesPage", "smallBusinessPage", "pricingPage", "siteSettings", "designSettings", "navigation", "routeSeo", "post", "author", "category", "faq", "sectionBlock", "landingPage", "testimonial", "redirect", "definition"];
const TYPES = JSON.stringify(MARKETING_TYPES);


export const structure: StructureResolver = (S) => {
  const filtered = (id: string, title: string, filter: string, icon: typeof EditIcon, params: Record<string, unknown> = {}, ordering: { field: string; direction: "asc" | "desc" }[] = [{ field: "_updatedAt", direction: "desc" }]) =>
    S.listItem()
      .id(id)
      .title(title)
      .icon(icon)
      .child(S.documentList().id(id).title(title).apiVersion(API_VERSION).filter(filter).params(params).defaultOrdering(ordering));

  return S.list()
    .title("Hirvello Marketing Studio")
    .items([
      S.listItem()
        .id("pages")
        .title("Website pages")
        .icon(DocumentsIcon)
        .child(
          S.list()
            .title("Website pages")
            .items(PAGE_SINGLETONS.map((singleton) => singletonItem(S, singleton))),
        ),

      S.documentTypeListItem("landingPage").title("Landing pages"),
      S.documentTypeListItem("sectionBlock").title("Reusable sections"),
      singletonItem(S, { id: "navigation", title: "Navigation and footer" }).icon(MenuIcon),
      singletonItem(S, { id: "designSettings", title: "Design & Branding" }).icon(ColorWheelIcon),

      S.listItem()
        .id("seo")
        .title("SEO manager")
        .icon(SearchIcon)
        .child(
          S.list()
            .title("SEO manager")
            .items([
              singletonItem(S, { id: "siteSettings", title: "Site settings and default SEO" }).icon(CogIcon),
              S.documentTypeListItem("routeSeo").title("SEO for other pages"),
              S.documentTypeListItem("redirect").title("Redirects"),
              S.divider(),
              filtered(
                "seo-missing",
                "Missing a search description",
                `_type in ["homePage", "recruitersPage", "candidatesPage", "smallBusinessPage", "pricingPage", "post", "routeSeo"] && !defined(seo.description) && !(_type == "post" && defined(excerpt))`,
                WarningOutlineIcon,
              ),
              filtered("seo-hidden", "Hidden from search engines", `_type in ${TYPES} && seo.noIndex == true`, WarningOutlineIcon),
            ]),
        ),

      S.listItem()
        .id("aeo")
        .title("Questions and answers (AEO)")
        .icon(HelpCircleIcon)
        .child(
          S.list()
            .title("Questions and answers")
            .items([
              S.documentTypeListItem("faq").title("All questions and answers"),
              S.documentTypeListItem("definition").title("Definitions"),
              filtered("faq-stale", "Needs checking (6+ months)", `_type == "faq" && (!defined(reviewedAt) || dateTime(reviewedAt + "T00:00:00Z") < dateTime(now()) - 60*60*24*183)`, ClockIcon, {}, [
                { field: "reviewedAt", direction: "asc" },
              ]),
            ]),
        ),

      S.listItem()
        .id("blog")
        .title("Blog")
        .icon(DocumentTextIcon)
        .child(
          S.list()
            .title("Blog")
            .items([
              S.documentTypeListItem("post").title("Articles"),
              filtered("post-scheduled", "Scheduled (future date)", `_type == "post" && publishedAt > now()`, ClockIcon, {}, [{ field: "publishedAt", direction: "asc" }]),
              S.divider(),
              S.documentTypeListItem("author").title("Authors").icon(UserIcon),
              S.documentTypeListItem("category").title("Categories").icon(TagIcon),
              S.documentTypeListItem("testimonial").title("Testimonials"),
            ]),
        ),

      S.divider(),

      filtered("drafts", "Drafts and previews", `_type in ${TYPES} && _id in path("drafts.**")`, EditIcon),

      S.listItem()
        .id("publishing")
        .title("Publishing")
        .icon(PublishIcon)
        .child(
          S.list()
            .title("Publishing")
            .items([
              filtered("in-review", "Waiting for review", `_type in ${TYPES} && _id in path("drafts.**") && review.status == "inReview"`, ComposeIcon),
              filtered("approved", "Approved, ready to publish", `_type in ${TYPES} && _id in path("drafts.**") && review.status == "approved"`, PublishIcon),
              filtered("changes", "Changes requested", `_type in ${TYPES} && _id in path("drafts.**") && review.status == "changesRequested"`, WarningOutlineIcon),
            ]),
        ),

      filtered("history", "Content history (recently changed)", `_type in ${TYPES}`, RestoreIcon),
    ]);
};

/** Documents that are a page of their own get a Devices tab: the page at desktop, tablet and phone widths. */
const PREVIEWABLE = [...PAGE_SINGLETONS.map((page) => page.id), "post", "landingPage", "routeSeo"];

type Builder = Parameters<StructureResolver>[0];

function documentViews(S: Builder, schemaType: string) {
  return PREVIEWABLE.includes(schemaType) ? [S.view.form(), S.view.component(DevicePreview).id("devices").title("Devices")] : [S.view.form()];
}

export const defaultDocumentNode: DefaultDocumentNodeResolver = (S, { schemaType }) => S.document().views(documentViews(S, schemaType));

/** A singleton's list item: its one document, by its fixed id, with the views its type gets. */
function singletonItem(S: Builder, singleton: { id: string; title: string }) {
  return S.listItem()
    .id(singleton.id)
    .title(singleton.title)
    .schemaType(singleton.id)
    .child(S.document().id(singleton.id).documentId(singleton.id).schemaType(singleton.id).title(singleton.title).views(documentViews(S, singleton.id)));
}
