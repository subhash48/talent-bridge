/*
 * What each page document starts with when it's first opened: the copy the website shows today (it lives in the
 * frontend's components as their defaults, e.g. HERO_DEFAULTS in frontend/components/site/home/Hero.tsx). An editor
 * starts from the live words rather than an empty form. Until a document is published, the website keeps showing its
 * built-in copy, so opening one changes nothing.
 */

export const homePageInitial = {
  // The home page (/), as approved in December 2026: frontend/lib/experiences.ts and frontend/components/site/home.
  // Business HQ (/business) keeps its own built-in words.
  hero: {
    // No pill: the approved hero has none (the field stays, optional, for an announcement). One line, as in the skyline
    // hero (2026-12-30): narrow screens wrap it on their own.
    title: "The hiring agent that finds real ones.",
    accent: "real ones.",
    description: "AI that screens, shortlists, and helps you hire the right talent, faster.",
    primaryCtaLabel: "Get started",
    secondaryCtaLabel: "See how it works",
  },
  howItWorks: {
    eyebrow: "How it works",
    title: "Less searching.\nMore clarity.",
    intro: "Bobby brings relevant roles, résumé evidence and application updates together. You decide which opportunities are worth your time.",
    steps: [
      { _key: "step1", title: "Roles worth a look", text: "Discover opportunities from employer career sites and Hirvello’s job board." },
      { _key: "step2", title: "Know where you stand", text: "See each requirement beside the evidence from your résumé." },
      { _key: "step3", title: "Never left guessing", text: "Keep track of applications, interviews and what happens next." },
    ],
  },
  // The evidence demo (frontend/components/site/evidence): its words. The sample stays empty, so the website keeps the
  // built-in one, which was checked against the evidence engine.
  evidence: {
    eyebrow: "Evidence, not keywords",
    title: "Read the experience.\nNot just the keywords.",
    accent: "Not just the keywords.",
    intro: "A keyword filter looks for a job’s exact words. Hirvello quotes what each applicant actually did, says how they used each skill, and leaves the decision to a person.",
  },
  audiences: {
    eyebrow: "Who it’s built for",
    title: "Different needs.\nOne connected platform.",
    intro: "From the first job post to the next career move, Hirvello brings both sides of hiring closer together.",
    recruiters: { line: "See the evidence behind each candidate. Manage your pipeline and keep hiring moving." },
    smallBusinesses: { line: "Describe who you need. Turn a conversation into a job post and manage applicants in one place." },
    candidates: { line: "Discover relevant roles, compare requirements with your résumé and follow your applications." },
  },
  product: {
    eyebrow: "Meet Bobby",
    title: "Less busywork.\nMore human decisions.",
    intro: "Tell Bobby what you need in plain language. See the work behind each suggestion, and decide what happens next.",
  },
  // The approved order under the hero (frontend/components/site/home/HomePage.tsx).
  layout: ["howItWorks", "evidence", "audiences", "product", "why", "faq", "closing"].map((section) => ({ _key: section, _type: "builtInSection", section, hidden: false })),
  closing: {
    title: "Ready to hire with\nmore clarity?",
    accent: "more clarity?",
    text: "Start free while Hirvello is in beta, or see it on a 30-minute call with the team.",
    primaryCtaLabel: "Get started",
    secondaryCtaLabel: "Book a demo",
  },
};

export const recruitersPageInitial = {
  eyebrow: "For recruiters",
  title: "A workspace that keeps every candidate informed.",
  intro:
    "For recruiting teams and growing companies: your pipeline, and the conversations that go with it, so no candidate waits weeks without a word. Matching only uses criteria about the job that you choose, always shows its reasons, and never gives anyone a score.",
  groups: [
    {
      _key: "pipeline",
      title: "Your pipeline",
      items: [
        { _key: "a", name: "Candidates by job and stage", text: "Every application in one pipeline, with filters you can share with your team." },
        { _key: "b", name: "Jobs", text: "Draft a job with the assistant, read it over, and open it on the Hirvello job board." },
        { _key: "c", name: "Interviews", text: "Propose times, book the interview and remind the candidate to confirm." },
      ],
    },
    {
      _key: "waiting",
      title: "Nobody left waiting",
      items: [
        { _key: "a", name: "Who's waiting on you", text: "Today lists the stage change nobody mentioned and the question with no reply." },
        { _key: "b", name: "Your own response times", text: "Decide how long a candidate may wait for news, rule by rule, and see who's past it." },
        { _key: "c", name: "Updates for the people you pick", text: "One message each, written from that candidate's own application, for you to approve." },
      ],
    },
    {
      _key: "help",
      title: "Help along the way",
      items: [
        { _key: "a", name: "An assistant you can talk to", text: "Ask in your own words, typed or spoken. It drafts and searches; nothing happens until you say yes." },
        { _key: "b", name: "A portal for candidates", text: "They follow their application, messages, interviews and preparation without having to email you." },
        { _key: "c", name: "Analytics", text: "Time between updates, messages still unanswered, and how often your team keeps to its rules." },
      ],
    },
  ],
  // Under the feature groups (frontend/components/site/RecruitersSection.tsx), with the built-in sample.
  evidence: {
    hidden: false,
    eyebrow: "See the evidence",
    title: "Every requirement, beside\nthe line that shows it.",
    accent: "the line that shows it.",
    intro: "Hirvello reads each application against the requirements you set. It quotes the résumé, says how each skill was used and marks what’s worth asking about. There’s no score: your team decides.",
  },
  primaryCtaLabel: "Book a demo",
  secondaryCtaLabel: "Existing customer? Sign in",
};

export const candidatesPageInitial = {
  eyebrow: "For candidates",
  title: "Know where every application stands.",
  intro:
    "Apply to a role on the Hirvello job board, or create your account first. Either way, everything about your applications is in one portal: where you stand, what happens next, and how to prepare.",
  features: [
    "Where each application stands",
    "What happens next, and when",
    "Messages from the hiring team",
    "Interviews you can confirm",
    "Help preparing for each interview",
    "About each company",
    "An assistant for your preparation",
    "Every application in one account",
  ],
  example: {
    title: "My applications",
    applications: [
      { _key: "a", company: "Harbor Street Dental", role: "Front desk coordinator", stage: "Interview" },
      { _key: "b", company: "Kestrel Freight", role: "Dispatch planner", stage: "Applied" },
      { _key: "c", company: "Juniper & Rye", role: "Line cook", stage: "Screening" },
    ],
    caption: "An example account. Apply to another company with the same email and it joins the same account.",
  },
  primaryCtaLabel: "Create a candidate account",
  secondaryCtaLabel: "Browse jobs",
  tertiaryCtaLabel: "Already applied? Sign in",
};

export const smallBusinessPageInitial = {
  eyebrow: "For small businesses",
  title: "Hiring shouldn't require learning recruiting software.",
  intro:
    "Simple Hire is Hirvello for local shops, restaurants, cafes, warehouses and other small employers. Say what you need, typed or out loud. Hirvello prepares it, and nothing is posted or sent until you've seen it and said yes.",
  steps: [
    { _key: "a", label: "Post a job", text: "Describe the job the way you'd tell a friend. Simple Hire writes it up for you to check." },
    { _key: "b", label: "See who applied", text: "Each applicant comes with the reasons they fit what you asked for." },
    { _key: "c", label: "Contact the ones you like", text: "Send a message from Hirvello. You read it before it goes." },
    { _key: "d", label: "Set up an interview", text: "Pick a time that suits you and invite the candidate." },
  ],
  example: {
    quote: "I need two workers for my restaurant. Evening shift, $18 an hour. They should have kitchen experience and be available Friday and Saturday.",
    draftLabel: "Ready to post",
    jobTitle: "Kitchen assistant",
    facts: ["$18/hour", "Evening shift", "Friday + Saturday", "2 openings"],
    caption:
      "Then: “Show me 3 applicants with kitchen experience who are available Friday and Saturday.” Each one comes with the reasons they match, and you choose whom to contact.",
  },
  primaryCtaLabel: "Start Simple Hire",
  secondaryCtaLabel: "Already using Simple Hire? Sign in",
};

// The pricing page's built-in words (frontend/components/site/pricing/PricingPlans.tsx). No prices: those are the catalog's.
export const pricingPageInitial = {
  eyebrow: "Pricing",
  title: "Simple plans for every side of hiring.",
  accent: "every side of hiring.",
  intro:
    "Candidates apply free. Small businesses start free. Recruiting teams start with a demo. Every plan says exactly what it includes, and what's still coming.",
  candidate: {
    intro: "Finding and applying for jobs is free, always. Plans add AI help for your applications and interviews.",
    basic: "Everything you need to apply and keep track.",
    plus: "AI help with your résumé, applications and interviews.",
    pro: "The most AI help, for an active search.",
    note: "Paying never changes how employers see you: they don't know your plan, and it plays no part in how applications are reviewed.",
  },
  smallBusiness: {
    intro: "Post a job, see who applied and hire, with Bobby doing the writing. Start free and grow when you need to.",
    basic: "One job at a time, for one person hiring.",
    plus: "A few roles at once, with a small team.",
    pro: "Busy hiring across several roles.",
    note: "Business verification is separate from your plan: every business is verified the same way, and paying doesn't skip it.",
  },
  recruiter: {
    intro: "For recruiting teams. Every workspace starts with a demo: we verify your organization and set it up with you.",
    basic: "A small team's pipeline, interviews and messages.",
    plus: "AI-assisted screening and analytics for a growing team.",
    pro: "Larger teams with many open roles.",
    note: "Plans are bought after your organization is verified and your workspace is approved. Paying never stands in for either.",
  },
  comparisonTitle: "Compare plans",
  creditsTitle: "What AI credits pay for",
};

// The header and footer as they are (frontend/components/site/nav.ts, SiteHeader.tsx, SiteFooter.tsx).
const link = (_key: string, label: string, page: string) => ({ _key, _type: "ctaLink", label, kind: "page", page });
export const navigationInitial = {
  headerLinks: [
    link("product", "Product", "/product"),
    link("how", "How it works", "/#how-it-works"),
    link("recruiters", "Recruiters", "/for-recruiters"),
    link("business", "Small Business", "/for-small-businesses"),
    link("candidates", "Candidates", "/for-candidates"),
    link("pricing", "Pricing", "/pricing"),
  ],
  footerTagline: "The hiring agent that finds the real ones.",
  footerColumns: [
    { _key: "product", _type: "footerColumn", title: "Product", links: [link("product", "Product", "/product"), link("how", "How it works", "/#how-it-works"), link("pricing", "Pricing", "/pricing")] },
    { _key: "hiring", _type: "footerColumn", title: "Hiring", links: [link("recruiters", "Recruiters", "/for-recruiters"), link("business", "Small Business", "/for-small-businesses"), link("demo", "Book a demo", "demo")] },
    { _key: "candidates", _type: "footerColumn", title: "Candidates", links: [link("jobs", "Find jobs", "/jobs"), link("gigs", "Find gigs", "/gigs"), link("candidates", "For candidates", "/for-candidates")] },
    { _key: "company", _type: "footerColumn", title: "Company", links: [link("about", "About", "/about"), link("careers", "Careers", "/about/careers"), link("contact", "Contact", "/contact")] },
  ],
};

export const siteSettingsInitial = {
  organizationName: "Hirvello",
  defaultSeo: {
    title: "Hirvello: talent is everywhere. Find the real ones.",
    description: "Talent is everywhere. Hirvello finds the real ones, and keeps recruiters and candidates informed throughout hiring.",
  },
};
