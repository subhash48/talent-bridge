import { createDataAttribute } from "@sanity/visual-editing/create-data-attribute";
import { ArrowUpRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { JsonLd } from "@/components/cms/JsonLd";
import { PortableText } from "@/components/cms/PortableText";
import { AutoplayVideo } from "@/components/cms/sections/AutoplayVideo";
import { AccentText } from "@/components/site/AccentText";
import { EvidenceSection } from "@/components/site/evidence/EvidenceSection";
import { FaqSection } from "@/components/site/FaqSection";
import { NEW_TAB, NEW_TAB_NOTE } from "@/components/site/nav";
import { PricingPlans } from "@/components/site/pricing/PricingPlans";
import { Eyebrow, sectionTitle } from "@/components/site/SectionIntro";
import { buttonStyles } from "@/components/ui/Button";
import { cmsConfig } from "@/lib/cms/config";
import { resolveLink, type ResolvedLink } from "@/lib/cms/destinations";
import { isPreview } from "@/lib/cms/fetch";
import { hasImage, imageUrl } from "@/lib/cms/image";
import { definedTermSetJsonLd } from "@/lib/cms/json-ld";
import { safeExternalUrl } from "@/lib/external-url";
import { appearanceOf, columnsOf, comparisonTable, partMotion, pricingCategory, usableDefinitions, visibleSections, type Appearance, type PartMotion } from "@/lib/cms/sections";
import { lines, text as textOr } from "@/lib/cms/shape";
import type { CmsImage, CmsSection } from "@/lib/cms/types";
import { cn } from "@/lib/utils";

/*
 * The page builder's sections on the website (studio/schemas/sections.ts): each predefined kind has one component,
 * built from the site's own pieces (SectionIntro's headline, the Button styles, FaqSection, PricingPlans), so a page an
 * editor assembles looks like the rest of the site. Hidden sections, unknown kinds and buttons without an approved
 * destination render nothing. Pictures are served at fixed sizes with their space reserved (no layout shift); text is
 * text, never HTML.
 *
 * In the Studio's Preview each section carries a data-sanity attribute naming its place in the document, so it can
 * be selected, and dragged to reorder, on the page itself.
 *
 * Each section comes in the way its appearance says (lib/cms/sections.ts partMotion): its headline, then its text,
 * buttons, pictures and items, numbered as they appear, so the motion follows whatever the editor wrote.
 */

type Editing = { id: string; type: string; field: string };
type PartProps = { section: CmsSection; level: "h1" | "h2"; appearance: Appearance; motion: PartMotion };

const BACKGROUNDS: Record<Appearance["background"], string> = {
  page: "",
  surface: "bg-surface",
  tint: "bg-accent-soft/60",
  // --accent-from: a headline's teal words light up from the panel's own text colour, never from dark ink.
  brand: "bg-brand text-on-brand [--accent-from:var(--color-on-brand)] [&_h1]:text-on-brand [&_h2]:text-on-brand [&_h3]:text-on-brand [&_p]:text-on-brand/90",
};
const WIDTHS: Record<Appearance["width"], string> = { narrow: "max-w-[52rem]", standard: "max-w-[1320px]", wide: "max-w-[1500px]" };

function Shell({ appearance, label, editing, path, children, id }: { appearance: Appearance; label?: string; editing?: Editing | null; path: string; id: string; children: ReactNode }) {
  const dataSanity = editing
    ? createDataAttribute({ projectId: cmsConfig.projectId, dataset: cmsConfig.dataset, baseUrl: cmsConfig.studioUrl, id: editing.id, type: editing.type, path: `${editing.field}[_key=="${path}"]` }).toString()
    : undefined;
  const padded = "py-[calc(var(--section-space,5rem)*0.8)] sm:py-[var(--section-space,5rem)]";
  return (
    <section
      id={id}
      aria-label={label}
      data-sanity={dataSanity}
      data-section
      data-reveal-intensity={appearance.motion !== "none" && appearance.intensity !== "site" ? appearance.intensity : undefined}
      className={cn("scroll-mt-24", padded, BACKGROUNDS[appearance.background], appearance.align === "center" && "text-center")}
    >
      <div className={cn("mx-auto w-full px-5 sm:px-8 lg:px-16", WIDTHS[appearance.width])}>{children}</div>
    </section>
  );
}

function Headline({ section, level, appearance, motion }: PartProps) {
  const Heading = level;
  const eyebrow = section.eyebrow?.trim();
  const title = section.title?.trim();
  if (!title && !eyebrow) return null;
  return (
    <div {...motion(0, "headline")} className={cn(appearance.align === "center" && "mx-auto flex flex-col items-center")}>
      {eyebrow && <Eyebrow tone={appearance.background === "brand" ? "dark" : "light"}>{eyebrow}</Eyebrow>}
      {title && (
        <Heading className={cn(eyebrow && "mt-6", sectionTitle, level === "h1" ? "text-[clamp(2.5rem,5vw,4.5rem)]" : "text-[clamp(2rem,3.6vw,3.25rem)]", "leading-[1.04]", appearance.align === "center" && "max-w-[20ch]")}>
          <AccentText text={title} accent={section.accent} />
        </Heading>
      )}
    </div>
  );
}

function Lede({ value, appearance, motion }: { value?: string; appearance: Appearance; motion: PartMotion }) {
  if (!value?.trim()) return null;
  return <p {...motion(1)} className={cn("mt-5 max-w-[46ch] text-[1.0625rem] leading-relaxed text-pretty text-charcoal", appearance.align === "center" && "mx-auto")}>{textOr(value, "")}</p>;
}

function CtaButton({ link, primary, onBrand }: { link: ResolvedLink; primary: boolean; onBrand: boolean }) {
  const className = primary
    ? buttonStyles({ size: "lg", className: cn("h-12 px-7 text-[1rem]", onBrand && "bg-on-brand bg-none text-brand hover:bg-on-brand/90") })
    : buttonStyles({ variant: "secondary", size: "lg", className: "h-12 px-7 text-[1rem]" });
  return link.external ? (
    <a href={link.href} {...NEW_TAB} className={cn(className, "group")}>
      {link.label}
      <span className="sr-only">{NEW_TAB_NOTE}</span>
      <ArrowUpRight aria-hidden />
    </a>
  ) : (
    <Link href={link.href} className={className}>
      {link.label}
    </Link>
  );
}

function Buttons({ section, appearance, motion }: { section: CmsSection; appearance: Appearance; motion: PartMotion }) {
  const links = [resolveLink(section.primaryCta), resolveLink(section.secondaryCta)];
  if (!links[0] && !links[1]) return null;
  return (
    <div {...motion(2)} className={cn("mt-9 flex flex-wrap items-center gap-3", appearance.align === "center" && "justify-center")}>
      {links.map((link, index) => link && <CtaButton key={index} link={link} primary={index === 0} onBrand={appearance.background === "brand"} />)}
    </div>
  );
}

function Picture({ image, width, height, sizes, priority = false, className }: { image?: CmsImage; width: number; height: number; sizes: string; priority?: boolean; className?: string }) {
  if (!hasImage(image)) return null;
  const src = imageUrl(image, width, height);
  if (!src) return null;
  return <Image src={src} alt={image.alt} width={width} height={height} sizes={sizes} priority={priority} className={cn("h-auto w-full rounded-[20px] bg-ink/5 object-cover", className)} />;
}

function Hero(props: PartProps) {
  const { section, appearance, motion } = props;
  const picture = hasImage(section.image);
  return (
    <div className={cn("grid items-center gap-10", picture && appearance.align !== "center" && "md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-14")}>
      <div>
        <Headline {...props} />
        <Lede value={section.text} appearance={appearance} motion={motion} />
        <Buttons section={section} appearance={appearance} motion={motion} />
      </div>
      {hasImage(section.image) && (
        <div {...motion(3)}>
          <Picture image={section.image} width={1200} height={900} sizes="(min-width: 768px) 50vw, 100vw" priority={props.level === "h1"} />
        </div>
      )}
    </div>
  );
}

function Features(props: PartProps) {
  const { section, appearance, motion } = props;
  const columns = columnsOf(section.columns, [2, 3, 4], 3);
  const items = (section.items ?? []).filter((item) => item.title?.trim() && item.text?.trim()).slice(0, 8);
  const Item = props.level === "h1" ? "h2" : "h3";
  return (
    <>
      <Headline {...props} />
      <Lede value={section.intro} appearance={appearance} motion={motion} />
      <ul className={cn("mt-12 grid gap-5 text-left sm:grid-cols-2", columns === 3 && "lg:grid-cols-3", columns === 4 && "lg:grid-cols-4")}>
        {items.map((item, index) => (
          <li key={item._key ?? index} {...motion(2 + index)} className="sky-card rounded-[20px] p-6">
            <Item className="text-[1.1875rem] leading-snug font-medium tracking-[-0.02em] text-ink">{item.title}</Item>
            <p className="mt-2.5 text-[0.9375rem] leading-relaxed text-stone">{item.text}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

function Media(props: PartProps) {
  const { section, appearance, motion } = props;
  const image = section.image;
  const dimensions = image?.asset?.metadata?.dimensions;
  const width = 1600;
  const height = dimensions ? Math.round((dimensions.height / dimensions.width) * width) : 900;
  const video = section.mediaType === "video" || section.mediaType?.startsWith("video") ? section.video : null;
  const poster = hasImage(image) ? (imageUrl(image, width) ?? undefined) : undefined;
  // Phones see the editor's still picture for phones instead, when there is one (sized from its own proportions).
  const phone = hasImage(section.mobileImage) ? section.mobileImage : null;
  const phoneDimensions = phone?.asset?.metadata?.dimensions;
  const phoneHeight = phoneDimensions ? Math.round((phoneDimensions.height / phoneDimensions.width) * 900) : 1200;
  return (
    <>
      <Headline {...props} />
      <Lede value={section.text} appearance={appearance} motion={motion} />
      <figure {...motion(2)} className={cn((section.title || section.text) && "mt-10")}>
        {phone && <Picture image={phone} width={900} height={phoneHeight} sizes="100vw" className="md:hidden" />}
        <div className={cn(phone && "max-md:hidden")}>
        {video?.url && poster ? (
          section.autoplay ? (
            <AutoplayVideo src={video.url} type={video.mimeType} poster={poster} label={image?.alt ?? section.title ?? "Video"} width={width} height={height} />
          ) : (
            <video controls playsInline preload="none" poster={poster} aria-label={image?.alt ?? section.title ?? "Video"} width={width} height={height} className="h-auto w-full rounded-[20px] bg-ink/5">
              <source src={video.url} type={video.mimeType} />
            </video>
          )
        ) : (
          <Picture image={image} width={width} height={height} sizes="(min-width: 1320px) 1200px, 100vw" />
        )}
        </div>
        {image?.caption?.trim() && <figcaption className="mt-3 text-[0.875rem] text-stone">{image.caption}</figcaption>}
      </figure>
    </>
  );
}

function Gallery(props: PartProps) {
  const { section, motion } = props;
  const columns = columnsOf(section.columns, [2, 3], 3);
  const images = (section.images ?? []).filter((image): image is CmsImage & { _key?: string; alt: string } => hasImage(image)).slice(0, 12);
  return (
    <>
      <Headline {...props} />
      <ul className={cn("grid gap-4 sm:grid-cols-2", section.title && "mt-10", columns === 3 && "lg:grid-cols-3")}>
        {images.map((image, index) => (
          <li key={image._key ?? index} {...motion(1 + index)}>
            <figure>
              <Picture image={image} width={900} height={675} sizes={columns === 3 ? "(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" : "(min-width: 640px) 50vw, 100vw"} />
              {image.caption?.trim() && <figcaption className="mt-2 text-[0.875rem] text-stone">{image.caption}</figcaption>}
            </figure>
          </li>
        ))}
      </ul>
    </>
  );
}

function TextBlock(props: PartProps) {
  const { section, appearance, motion } = props;
  return (
    <div className={cn(appearance.width !== "narrow" && "max-w-[46rem]", appearance.align === "center" && "mx-auto")}>
      <Headline {...props} />
      {section.body?.length ? (
        <div {...motion(1)} className={cn("text-left text-[1.0625rem] leading-[1.7] text-charcoal", section.title && "mt-8")}>
          <PortableText value={section.body} />
        </div>
      ) : null}
    </div>
  );
}

function CallToAction(props: PartProps) {
  const { section, appearance, motion } = props;
  return (
    <div className={cn(appearance.background === "page" && "sky-card rounded-[28px] px-7 py-12 sm:px-12 sm:py-14")}>
      <Headline {...props} />
      <Lede value={section.text} appearance={appearance} motion={motion} />
      <Buttons section={section} appearance={appearance} motion={motion} />
    </div>
  );
}

/** Real people's words, with their permission on record (the query keeps only those). No stars, no ratings. */
function Testimonials(props: PartProps) {
  const { section, motion } = props;
  const items = (section.testimonials ?? []).filter((item) => item.quote?.trim() && item.name?.trim()).slice(0, 6);
  if (!items.length) return null;
  return (
    <>
      <Headline {...props} />
      <ul className={cn("grid gap-5 text-left md:grid-cols-2", items.length >= 3 && "lg:grid-cols-3", (section.title || section.eyebrow) && "mt-12")}>
        {items.map((item) => (
          <li key={item._id} {...motion(1 + items.indexOf(item))}>
            <figure className="sky-card flex h-full flex-col justify-between gap-6 rounded-[20px] p-7">
              <blockquote className="text-[1.0625rem] leading-relaxed text-pretty text-ink">
                <p>“{item.quote}”</p>
              </blockquote>
              <figcaption className="flex items-center gap-3">
                {hasImage(item.image) && <Picture image={item.image} width={96} height={96} sizes="48px" className="size-12 shrink-0 rounded-full" />}
                <span className="text-[0.9375rem] leading-snug">
                  <span className="block font-medium text-ink">{item.name}</span>
                  {(item.role || item.company) && <span className="block text-stone">{[item.role, item.company].filter((part) => part?.trim()).join(", ")}</span>}
                </span>
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </>
  );
}

function Pricing(props: PartProps) {
  const { section, appearance, motion } = props;
  return (
    <>
      <Headline {...props} />
      <Lede value={section.intro} appearance={appearance} motion={motion} />
      <div {...motion(2)} className={cn("text-left", (section.title || section.intro) && "mt-10")}>
        <PricingPlans initialCategory={pricingCategory(section.audience)} initialInterval="month" />
      </div>
    </>
  );
}

function Sources({ links, appearance }: { links?: string[]; appearance: Appearance }) {
  const usable = [...new Set((links ?? []).map((link) => safeExternalUrl(link)).filter((link): link is string => Boolean(link)))].slice(0, 12);
  if (!usable.length) return null;
  return (
    <p className={cn("mt-6 text-[0.875rem] leading-relaxed text-stone", appearance.align === "center" && "mx-auto max-w-[46rem]")}>
      Sources:{" "}
      {usable.map((link, index) => (
        <span key={link}>
          {index > 0 && " · "}
          <a href={link} {...NEW_TAB} className="underline underline-offset-4 hover:text-ink">
            {new URL(link).hostname.replace(/^www\./, "")}
            <span className="sr-only">{NEW_TAB_NOTE}</span>
          </a>
        </span>
      ))}
    </p>
  );
}

function Definitions(props: PartProps) {
  const { section, appearance, motion } = props;
  const definitions = usableDefinitions(section.definitions);
  if (!definitions.length) return null;
  const sources = definitions.flatMap((definition) => definition.sources ?? []);
  return (
    <>
      <Headline {...props} />
      <Lede value={section.intro} appearance={appearance} motion={motion} />
      <dl className={cn("grid gap-x-10 gap-y-8 text-left md:grid-cols-2", (section.title || section.intro) && "mt-10")}>
        {definitions.map((definition, index) => (
          <div key={definition._id} {...motion(2 + index)} className="border-t border-ink/[0.1] pt-5">
            <dt className="text-[1.125rem] font-semibold text-ink">{definition.term}</dt>
            <dd className="mt-2 text-[1rem] leading-relaxed text-charcoal">
              <span className="text-ink">{definition.shortDefinition}</span>
              {definition.definition?.trim() && <span className="mt-2 block">{definition.definition}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <Sources links={sources} appearance={appearance} />
      <JsonLd data={definedTermSetJsonLd(section.title ? lines(section.title).join(" ") : "Definitions", definitions)} />
    </>
  );
}

function Comparison(props: PartProps) {
  const { section, appearance, motion } = props;
  const table = comparisonTable(section);
  if (!table) return null;
  const caption = section.title ? lines(section.title).join(" ") : "Comparison";
  return (
    <>
      <Headline {...props} />
      <Lede value={section.intro} appearance={appearance} motion={motion} />
      {/* Wide tables scroll sideways on a phone instead of squeezing; the region is focusable so the keyboard can too. */}
      <div role="region" aria-label={caption} tabIndex={0} {...motion(2)} className={cn("overflow-x-auto rounded-[18px] ring-1 ring-ink/[0.1]", (section.title || section.intro) && "mt-10")}>
        <table className="w-full min-w-[36rem] border-collapse text-left text-[0.9375rem]">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="bg-surface">
              <td className="px-5 py-4" />
              {table.columns.map((column, index) => (
                <th key={index} scope="col" className={cn("px-5 py-4 font-semibold text-ink", index === 0 && "text-brand-ink")}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.key} className="border-t border-ink/[0.08]">
                <th scope="row" className="px-5 py-4 font-medium text-ink">
                  {row.criterion}
                </th>
                {row.values.map((value, index) => (
                  <td key={index} className="px-5 py-4 align-top leading-relaxed text-charcoal">
                    {value || <span className="text-stone">—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Sources links={section.sources} appearance={appearance} />
    </>
  );
}

/** The first heading level a section gets: the page's h1 when it's the page's first section and the page has none. */
function levelFor(index: number, h1First: boolean): "h1" | "h2" {
  return index === 0 && h1First ? "h1" : "h2";
}

export type SectionsProps = {
  sections: readonly (CmsSection | null | undefined)[] | null | undefined;
  /** The document holding the sections and the field they're in, for the Studio's Preview. */
  document: { id: string; type: string; field: string };
  /** On a page with no headline of its own (a landing page), the first section's headline is the page's h1. */
  h1First?: boolean;
  /** Extra kinds (testimonials, definitions, comparisons) rendered by the page. */
  renderExtra?: (section: CmsSection & { _type: string }, level: "h1" | "h2", appearance: Appearance) => ReactNode;
};

/** The page builder's sections, in the editor's order. Nothing at all when there are none to show. */
export async function Sections({ sections, document, h1First = false, renderExtra }: SectionsProps) {
  const visible = visibleSections(sections);
  if (!visible.length) return null;
  const editing = (await isPreview()) ? document : null;
  return visible.map((section, index) => {
    const appearance = appearanceOf(section.appearance);
    const level = levelFor(index, h1First);
    const props = { section, level, appearance, motion: partMotion(appearance, { onLoad: level === "h1" }) };
    const id = `section-${section._key ?? index}`.replace(/[^a-zA-Z0-9_-]/g, "");
    const label = section.title ? lines(section.title).join(" ") : undefined;
    let body: ReactNode = null;
    switch (section._type) {
      case "heroSection":
        body = <Hero {...props} />;
        break;
      case "featuresSection":
        body = <Features {...props} />;
        break;
      case "mediaSection":
        body = <Media {...props} />;
        break;
      case "gallerySection":
        body = <Gallery {...props} />;
        break;
      case "textSection":
        body = <TextBlock {...props} />;
        break;
      case "ctaSection":
        body = <CallToAction {...props} />;
        break;
      case "pricingSection":
        body = <Pricing {...props} />;
        break;
      case "testimonialsSection":
        body = <Testimonials {...props} />;
        break;
      case "definitionsSection":
        body = <Definitions {...props} />;
        break;
      case "comparisonSection":
        body = <Comparison {...props} />;
        break;
      case "evidenceSection":
        // The evidence demo is a whole section of its own, with its own entrance; a section set to no motion keeps it,
        // and its demonstration, still.
        return (
          <div key={section._key ?? index} data-section data-still={appearance.motion === "none" ? "" : undefined} data-sanity={editing ? createDataAttribute({ projectId: cmsConfig.projectId, dataset: cmsConfig.dataset, baseUrl: cmsConfig.studioUrl, id: editing.id, type: editing.type, path: `${editing.field}[_key=="${section.path}"]` }).toString() : undefined}>
            {/* Its window is light: on deep teal it would lose its words, so a deep teal choice sits on the tint. */}
            <EvidenceSection content={section} id={id} className={BACKGROUNDS[appearance.background === "brand" ? "tint" : appearance.background]} />
          </div>
        );
      case "faqSection":
        // FaqSection is a whole section of its own (heading, questions, FAQPage structured data). Like the evidence demo,
        // it brings its parts in itself; a section set to no motion keeps them still.
        return (
          <div key={section._key ?? index} data-section data-still={appearance.motion === "none" ? "" : undefined} data-sanity={editing ? createDataAttribute({ projectId: cmsConfig.projectId, dataset: cmsConfig.dataset, baseUrl: cmsConfig.studioUrl, id: editing.id, type: editing.type, path: `${editing.field}[_key=="${section.path}"]` }).toString() : undefined}>
            <FaqSection faqs={section.faqs} id={id} title={section.title} />
          </div>
        );
      default:
        body = renderExtra ? renderExtra(section, level, appearance) : null;
    }
    if (!body) return null;
    return (
      <Shell key={section._key ?? index} appearance={appearance} label={label} editing={editing} path={section.path} id={id}>
        {body}
      </Shell>
    );
  });
}
