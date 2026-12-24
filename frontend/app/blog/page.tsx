import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { AccentText } from "@/components/site/AccentText";
import { siteContainer } from "@/components/site/Section";
import { Eyebrow } from "@/components/site/SectionIntro";
import { SitePage } from "@/components/site/SitePage";
import { getPosts, getRouteSeo, getSiteSettings } from "@/lib/cms/content";
import { hasImage, imageUrl } from "@/lib/cms/image";
import { buildMetadata } from "@/lib/cms/metadata";
import { formatDate } from "@/lib/cms/shape";
import { enter, listPart } from "@/lib/motion";

const FALLBACK = { title: "Blog", description: "Articles and guides from Hirvello on hiring, candidate communication and running a clearer hiring process." };

export async function generateMetadata(): Promise<Metadata> {
  const [posts, seo, settings] = await Promise.all([getPosts(), getRouteSeo("/blog"), getSiteSettings()]);
  const metadata = buildMetadata({ path: "/blog", fallback: FALLBACK, seo, settings });
  // An empty blog isn't worth a search result: it's kept out of the index (and the sitemap) until there's an article.
  return posts.length ? metadata : { ...metadata, robots: { index: false, follow: true } };
}

/** Every published article, newest first: written and published in the Marketing Studio, no deploy needed. */
export default async function BlogPage() {
  const posts = await getPosts();
  return (
    <SitePage previewPath="/blog">
      <section aria-labelledby="blog-title" className="py-14 sm:py-20">
        <div className={siteContainer}>
          <Eyebrow {...enter("rise")}>Blog</Eyebrow>
          <h1 id="blog-title" {...enter("settle", 1)} className="mt-6 max-w-3xl text-[clamp(2.25rem,4.6vw,3.75rem)] leading-[1.03] font-normal tracking-[-0.04em] text-balance text-ink">
            <AccentText text="Articles and guides" accent="guides" />
          </h1>
          <p {...enter("rise", 2)} className="mt-4 max-w-2xl text-[1rem] leading-relaxed text-pretty text-charcoal sm:text-[1.0625rem]">
            How hiring works when nobody is left waiting: for recruiters, candidates and small businesses.
          </p>

          {posts.length === 0 ? (
            <p className="mt-12 text-[1rem] text-charcoal">The first articles are on their way.</p>
          ) : (
            <ul className="mt-12 grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-3 lg:gap-8">
              {posts.map((post, index) => {
                const date = formatDate(post.publishedAt);
                const cover = hasImage(post.mainImage) ? imageUrl(post.mainImage, 800, 500) : null;
                return (
                  // The first row of articles comes in with the page; the rest as each scrolls into view.
                  <li key={post._id} {...listPart(index, 3)}>
                    <article className="flex h-full flex-col">
                      {cover && post.mainImage?.alt && (
                        <div className="rounded-[20px] bg-accent-soft/55 p-2.5 ring-1 ring-accent-soft/80">
                          <Image src={cover} alt={post.mainImage.alt} width={800} height={500} sizes="(min-width: 1024px) 380px, (min-width: 640px) 50vw, 100vw" className="aspect-[8/5] w-full rounded-[14px] object-cover" />
                        </div>
                      )}
                      {post.categories?.[0]?.title && <p className="mt-5 text-[0.875rem] font-semibold text-brand-ink">{post.categories[0].title}</p>}
                      <h2 className="mt-2 text-[1.375rem] leading-snug font-semibold tracking-[-0.015em] text-balance text-ink">
                        <Link href={`/blog/${post.slug}`} className="hover:text-brand-ink">
                          {post.title}
                        </Link>
                      </h2>
                      {post.excerpt && <p className="mt-2 text-[1rem] leading-relaxed text-pretty text-charcoal">{post.excerpt}</p>}
                      <p className="mt-auto pt-4 text-[0.875rem] text-stone">
                        {post.author?.name}
                        {post.author?.name && date && " · "}
                        {date && <time dateTime={post.publishedAt}>{date}</time>}
                      </p>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </SitePage>
  );
}
