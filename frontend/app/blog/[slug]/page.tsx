import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";

import { JsonLd } from "@/components/cms/JsonLd";
import { PortableText } from "@/components/cms/PortableText";
import { FaqSection } from "@/components/site/FaqSection";
import { SitePage } from "@/components/site/SitePage";
import { siteUrl } from "@/lib/cms/config";
import { getPost, getPostSlugs, getRedirect, getSiteSettings } from "@/lib/cms/content";
import { hasImage, imageUrl } from "@/lib/cms/image";
import { articleJsonLd, breadcrumbJsonLd } from "@/lib/cms/json-ld";
import { absoluteUrl, buildMetadata, canonicalUrl } from "@/lib/cms/metadata";
import { formatDate } from "@/lib/cms/shape";
import { enter } from "@/lib/motion";
import { safeExternalUrl } from "@/lib/external-url";

type Props = { params: Promise<{ slug: string }> };

// Articles published before the build are made then; one published later is made on its first visit.
export async function generateStaticParams() {
  return (await getPostSlugs()).filter((slug) => /^[a-z0-9-]{1,120}$/.test(slug)).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [post, settings] = await Promise.all([getPost(slug), getSiteSettings()]);
  if (!post?.title) return { title: "Article not found", robots: { index: false } };
  return buildMetadata({
    path: `/blog/${slug}`,
    fallback: { title: post.title, description: post.excerpt ?? "" },
    seo: { ...post.seo, socialImage: hasImage(post.seo?.socialImage) ? post.seo?.socialImage : post.mainImage },
    settings,
    article: { publishedTime: post.publishedAt, modifiedTime: post.updatedAt ?? post._updatedAt, authors: post.author?.name ? [post.author.name] : [] },
  });
}

export default async function ArticlePage({ params }: Props) {
  const { slug } = await params;
  const post = await getPost(slug);
  if (!post?.title) {
    // An article that moved: the Studio's redirect for its old address, else the usual 404.
    const moved = await getRedirect(`/blog/${slug}`);
    if (moved) (moved.permanent ? permanentRedirect : redirect)(moved.href);
    notFound();
  }

  const base = siteUrl();
  const url = canonicalUrl(`/blog/${slug}`, post.seo?.canonicalUrl, base);
  const published = formatDate(post.publishedAt);
  const updated = post.updatedAt && formatDate(post.updatedAt) !== published ? formatDate(post.updatedAt) : null;
  const cover = hasImage(post.mainImage) ? imageUrl(post.mainImage, 1600, 900) : null;
  const takeaways = (post.keyTakeaways ?? []).map((line) => line?.trim()).filter(Boolean);
  const authorLinks = (post.author?.links ?? []).map((link) => safeExternalUrl(link)).filter((link): link is string => Boolean(link));
  const sources = [...new Set((post.sources ?? []).map((link) => safeExternalUrl(link)).filter((link): link is string => Boolean(link)))];
  const reviewed = formatDate(post.reviewedAt);

  return (
    <SitePage previewPath={`/blog/${slug}`}>
      {/* How far down the page the reader is: a hairline under the header, moved by the browser's own scroll timeline
          where it has one (globals.css: reading-progress). The cover and the article itself never move. */}
      <div aria-hidden className="reading-progress" />
      <article className="px-5 py-10 sm:px-8 sm:py-14">
        <header className="mx-auto w-full max-w-[760px]">
          <nav aria-label="Breadcrumb" {...enter("rise")} className="text-[0.875rem] text-stone">
            <Link href="/blog" className="font-medium text-brand-ink hover:text-ink">
              Blog
            </Link>
            {post.categories?.[0]?.title && <span> · {post.categories[0].title}</span>}
          </nav>
          <h1 {...enter("settle", 1)} className="mt-5 text-[clamp(2.25rem,4.4vw,3.5rem)] leading-[1.04] font-normal tracking-[-0.04em] text-balance text-ink">
            {post.title}
          </h1>
          {post.excerpt && (
            <p {...enter("rise", 2)} className="mt-5 text-[1.125rem] leading-relaxed text-pretty text-charcoal">
              {post.excerpt}
            </p>
          )}
          <p {...enter("rise", 3)} className="mt-5 text-[0.9375rem] text-stone">
            {post.author?.name && <span className="font-medium text-ink">{post.author.name}</span>}
            {post.author?.name && published && " · "}
            {published && <time dateTime={post.publishedAt}>{published}</time>}
            {updated && (
              <>
                {" · Updated "}
                <time dateTime={post.updatedAt}>{updated}</time>
              </>
            )}
            {reviewed && (
              <>
                {" · Reviewed "}
                <time dateTime={post.reviewedAt}>{reviewed}</time>
                {post.reviewedBy && ` by ${post.reviewedBy}`}
              </>
            )}
          </p>
        </header>

        {cover && post.mainImage?.alt && (
          <figure className="mx-auto mt-10 w-full max-w-[1040px]">
            <div className="rounded-[22px] bg-accent-soft/55 p-3 ring-1 ring-accent-soft/80">
              <Image src={cover} alt={post.mainImage.alt} width={1600} height={900} priority sizes="(min-width: 1100px) 1016px, 100vw" className="aspect-[16/9] w-full rounded-[16px] object-cover" />
            </div>
            {post.mainImage.caption?.trim() && <figcaption className="mt-2 text-center text-[0.875rem] text-stone">{post.mainImage.caption}</figcaption>}
          </figure>
        )}

        <div className="mx-auto mt-10 w-full max-w-[760px]">
          {takeaways.length > 0 && (
            <aside aria-labelledby="takeaways-title" className="mb-10 rounded-[18px] bg-accent-soft/40 px-6 py-5 ring-1 ring-accent-soft/80">
              <h2 id="takeaways-title" className="text-[1rem] font-semibold text-ink">
                Key takeaways
              </h2>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[1rem] leading-relaxed text-charcoal marker:text-brand-ink">
                {takeaways.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </aside>
          )}
          <PortableText value={post.body} />

          {sources.length > 0 && (
            <section aria-labelledby="sources-title" className="mt-10">
              <h2 id="sources-title" className="text-[1rem] font-semibold text-ink">
                Sources
              </h2>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[0.9375rem] leading-relaxed text-charcoal">
                {sources.map((link) => (
                  <li key={link}>
                    <a href={link} target="_blank" rel="noopener noreferrer" className="break-words text-brand-ink underline underline-offset-4 hover:text-ink">
                      {link.replace(/^https:\/\/(www\.)?/, "")}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {post.author?.name && (
            <section aria-label="About the author" className="mt-14 border-t border-ink/[0.1] pt-6">
              <p className="text-[1rem] font-semibold text-ink">
                {post.author.name}
                {post.author.role && <span className="font-normal text-charcoal">, {post.author.role}</span>}
              </p>
              {post.author.bio && <p className="mt-2 text-[0.9375rem] leading-relaxed text-charcoal">{post.author.bio}</p>}
              {authorLinks.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-4 text-[0.9375rem]">
                  {authorLinks.map((link) => (
                    <li key={link}>
                      <a href={link} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-ink underline underline-offset-4 hover:text-ink">
                        {new URL(link).hostname.replace(/^www\./, "")}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </article>

      <FaqSection faqs={post.faqs} />

      {post.related && post.related.length > 0 && (
        <section aria-labelledby="related-title" className="px-5 pb-14 sm:px-8">
          <div className="mx-auto w-full max-w-[760px] border-t border-ink/[0.1] pt-8">
            <h2 id="related-title" className="text-[1.25rem] font-semibold text-ink">
              Read next
            </h2>
            <ul className="mt-4 flex flex-col gap-3">
              {post.related.slice(0, 3).map((related) => (
                <li key={related._id}>
                  <Link href={`/blog/${related.slug}`} className="text-[1.0625rem] font-semibold text-brand-ink underline-offset-4 hover:text-ink hover:underline">
                    {related.title}
                  </Link>
                  {related.excerpt && <p className="mt-1 text-[0.9375rem] text-charcoal">{related.excerpt}</p>}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <JsonLd
        data={[
          articleJsonLd({
            title: post.title,
            description: post.seo?.description?.trim() || post.excerpt || "",
            url,
            image: cover,
            publishedAt: post.publishedAt,
            updatedAt: post.updatedAt ?? post._updatedAt,
            authorName: post.author?.name,
            sources,
            base,
          }),
          breadcrumbJsonLd([
            { name: "Blog", url: absoluteUrl("/blog", base) },
            { name: post.title, url },
          ]),
        ]}
      />
    </SitePage>
  );
}
