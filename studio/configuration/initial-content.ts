/*
 * What each page document starts with when it's first opened: the copy the website shows today (it lives in the
 * frontend's components as their defaults, e.g. HERO_DEFAULTS in frontend/components/site/home/Hero.tsx). An editor
 * starts from the live words rather than an empty form. Until a document is published, the website keeps showing its
 * built-in copy, so opening one changes nothing.
 */

export const homePageInitial = {
  // The opening, How it works and the closing are Hirvello Personal's (/): frontend/lib/experiences.ts and the
  // home sections. Who it's for and The product appear on Business HQ (/business).
  hero: {
    eyebrow: "Hi, I’m Bobby.",
    title: "Job hunting?\nI’m on it.",
    accent: "I’m on it.",
    description: "I gather roles from employer career sites and show what your résumé says against each one. You pick the ones worth applying to.",
    primaryCtaLabel: "Find jobs",
    secondaryCtaLabel: "Sign in",
  },
  howItWorks: {
    eyebrow: "How it works",
    title: "Less searching. More hearing back.",
    intro: "Bobby keeps an eye on employers’ own career sites, reads each job against your résumé and keeps every application in one place.",
    steps: [
      { _key: "step1", title: "Roles worth a look", text: "Jobs from employer career sites and Hirvello’s board, saved and sorted for you." },
      { _key: "step2", title: "Know where you stand", text: "Each requirement beside what your résumé says. No scores, just the evidence." },
      { _key: "step3", title: "Never left guessing", text: "Every application, interview and message, with what happens next." },
    ],
  },
  audiences: {
    eyebrow: "Who it's for",
    title: "One product. Three ways in.",
    intro: "The right workspace for every side of hiring.",
    recruiters: { line: "Run a clearer hiring process." },
    candidates: { line: "Know what happens next." },
    smallBusinesses: { line: "Hire without the complexity." },
  },
  product: {
    eyebrow: "The product",
    title: "A hiring system that keeps its word.",
    intro: "Everything Hirvello does comes back to one promise: nobody in your hiring process is left guessing.",
    features: [
      { _key: "feature1", title: "Communication gaps, noticed", text: "A stage change nobody mentioned, a question with no reply, an interview with no follow-up: Today shows who's waiting." },
      { _key: "feature2", title: "Updates, drafted", text: "One message each, written from the candidate's own application. You review it; nothing is sent until you approve." },
      { _key: "feature3", title: "An assistant that does the work", text: "Ask in your own words, typed or spoken. It drafts jobs, finds matches and proposes times, with the reasons shown." },
      { _key: "feature4", title: "Every application, followed", text: "Candidates see where each application stands, what comes next, their messages and their interviews, in one portal." },
    ],
    ctaLabel: "See the whole product",
  },
  closing: {
    title: "Your next job, with less guessing.",
    accent: "with less guessing.",
    text: "Look through the board now. Create an account when you’re ready to apply and follow along.",
    primaryCtaLabel: "Find jobs",
    secondaryCtaLabel: "Create account",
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
  primaryCtaLabel: "Create a company workspace",
  secondaryCtaLabel: "Recruiter sign in",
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

export const siteSettingsInitial = {
  organizationName: "Hirvello",
  defaultSeo: {
    title: "Hirvello: talent is everywhere. Find the real ones.",
    description: "Talent is everywhere. Hirvello finds the real ones, and keeps recruiters and candidates informed throughout hiring.",
  },
};
