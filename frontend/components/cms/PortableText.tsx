import { PortableText as PortableTextRenderer, type PortableTextBlock, type PortableTextComponents } from "@portabletext/react";
import Image from "next/image";
import Link from "next/link";

import { imageUrl } from "@/lib/cms/image";
import { documentPath, safeLinkHref } from "@/lib/cms/shape";
import type { CmsImage } from "@/lib/cms/types";
import { EXTERNAL_LINK_PROPS } from "@/lib/external-url";

/*
 * An article's body from the Studio, rendered as React elements: never as HTML, so nothing an editor types (or pastes)
 * can become a script. Only the block types the Studio offers have a component here; anything unknown renders nothing.
 * Links pass safeLinkHref (https, mailto: or a path on this site) and leave the site in a new tab; links to other pages
 * of the site use next/link.
 */

type LinkMark = { _type: "link"; href?: string };
type InternalLinkMark = { _type: "internalLink"; target?: { _type?: string; slug?: string | null } | null };

const components: PortableTextComponents = {
  block: {
    normal: ({ children }) => <p className="mt-5 first:mt-0">{children}</p>,
    h2: ({ children }) => <h2 className="mt-12 text-[clamp(1.5rem,2.4vw,1.875rem)] leading-tight font-semibold tracking-[-0.02em] text-ink">{children}</h2>,
    h3: ({ children }) => <h3 className="mt-9 text-[1.3125rem] leading-snug font-semibold tracking-[-0.01em] text-ink">{children}</h3>,
    h4: ({ children }) => <h4 className="mt-7 text-[1.125rem] font-semibold text-ink">{children}</h4>,
    blockquote: ({ children }) => <blockquote className="mt-6 border-l-2 border-accent pl-5 text-[1.0625rem] text-ink italic">{children}</blockquote>,
  },
  list: {
    bullet: ({ children }) => <ul className="mt-5 list-disc space-y-2 pl-6 marker:text-brand-ink">{children}</ul>,
    number: ({ children }) => <ol className="mt-5 list-decimal space-y-2 pl-6 marker:text-brand-ink">{children}</ol>,
  },
  marks: {
    strong: ({ children }) => <strong className="font-semibold text-ink">{children}</strong>,
    em: ({ children }) => <em>{children}</em>,
    code: ({ children }) => <code className="rounded bg-ink/[0.06] px-1.5 py-0.5 text-[0.9em]">{children}</code>,
    link: ({ value, children }) => {
      const link = safeLinkHref((value as LinkMark | undefined)?.href);
      if (!link) return <>{children}</>;
      const className = "font-medium text-brand-ink underline underline-offset-4 hover:text-ink";
      if (link.external) {
        return (
          <a href={link.href} {...EXTERNAL_LINK_PROPS} className={className}>
            {children}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        );
      }
      return link.href.startsWith("/") ? (
        <Link href={link.href} className={className}>
          {children}
        </Link>
      ) : (
        <a href={link.href} className={className}>
          {children}
        </a>
      );
    },
    internalLink: ({ value, children }) => {
      const path = documentPath((value as InternalLinkMark | undefined)?.target);
      return path ? (
        <Link href={path} className="font-medium text-brand-ink underline underline-offset-4 hover:text-ink">
          {children}
        </Link>
      ) : (
        <>{children}</>
      );
    },
  },
  types: {
    figure: ({ value }) => {
      const image = value as CmsImage;
      const src = imageUrl(image, 1440);
      const dimensions = image.asset?.metadata?.dimensions;
      if (!src || !image.alt?.trim()) return null;
      const width = 1440;
      const height = dimensions ? Math.round((dimensions.height / dimensions.width) * width) : 960;
      return (
        <figure className="mt-8">
          <Image src={src} alt={image.alt} width={width} height={height} sizes="(min-width: 800px) 720px, 100vw" className="w-full rounded-[14px]" />
          {image.caption?.trim() && <figcaption className="mt-2 text-[0.875rem] text-stone">{image.caption}</figcaption>}
        </figure>
      );
    },
  },
  unknownType: () => null,
  unknownMark: ({ children }) => <>{children}</>,
  unknownBlockStyle: ({ children }) => <p className="mt-5">{children}</p>,
};

export function PortableText({ value }: { value?: PortableTextBlock[] | null }) {
  if (!value?.length) return null;
  return (
    <div className="text-[1.0625rem] leading-[1.75] text-pretty text-charcoal">
      <PortableTextRenderer value={value} components={components} />
    </div>
  );
}
