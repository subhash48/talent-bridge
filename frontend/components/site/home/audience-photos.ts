/*
 * The photographs in "Different needs. One connected platform." (Ecosystem.tsx), one per audience row. All three are
 * from Pexels, free to use under the Pexels License (https://www.pexels.com/license/): commercial use and editing are
 * allowed and no credit is required, but identifiable people may not be shown in a bad light or as endorsing a product.
 * So they illustrate who each row is for; they are not Hirvello's customers or team, and the page never says they are.
 * Downloaded on 2026-12-21, cropped to 16:9 with no filter and saved at 1600×900 in public/images/who-its-for/;
 * `source` is where each came from.
 */

export type AudiencePhoto = {
  src: string;
  alt: string;
  width: number;
  height: number;
  /** The photograph's page on Pexels. */
  source: string;
  photographer: string;
};

export const AUDIENCE_PHOTOS = {
  recruiters: {
    src: "/images/who-its-for/recruiters.jpg",
    alt: "A recruiter reading a résumé across the desk from a candidate in a bright office",
    width: 1600,
    height: 900,
    source: "https://www.pexels.com/photo/candidate-having-an-interview-5439148/",
    photographer: "Tima Miroshnichenko",
  },
  smallBusinesses: {
    src: "/images/who-its-for/small-business.jpg",
    alt: "A man leaning on the counter of a small juice bar, under its chalkboard menu",
    width: 1600,
    height: 900,
    source: "https://www.pexels.com/photo/a-man-in-a-restaurant-counter-8230015/",
    photographer: "Los Muertos Crew",
  },
  candidates: {
    src: "/images/who-its-for/candidates.jpg",
    alt: "A young woman working on a laptop at a café table",
    width: 1600,
    height: 900,
    source: "https://www.pexels.com/photo/young-woman-working-on-laptop-5538320/",
    photographer: "Zen Chung",
  },
} satisfies Record<"recruiters" | "smallBusinesses" | "candidates", AudiencePhoto>;
