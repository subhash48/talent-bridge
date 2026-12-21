// Hirvello's load test: one run at one number of concurrent users. .github/workflows/load-test.yml runs it once per
// level (10, 50, 100, 500) against staging only; docs/CI-CD.md, Load testing, explains the setup and the report.
//
//   k6 run -e API_URL=https://staging-api.example -e VUS=10 -e DURATION=2m loadtest/k6/hirvello.js
//
// Each virtual user is one person using Hirvello, with a pause of one to three seconds between pages:
//   job seekers (most of them, signed out)  search the job board, open a job, look at another tab
//   candidates (synthetic accounts)         who am I, the portal home, my applications, my saved jobs; each
//                                           candidate applies to LOADTEST_JOB_ID once per run
//   recruiters (synthetic accounts)         who am I, the dashboard, the pipeline, the jobs
// With INCLUDE_AI=true candidates also ask the assistant one question per run (it costs AI credits on staging).
//
// Sign-in respects Supabase Auth's rate limits: setup() signs each synthetic account in once, a second apart, and
// every virtual user shares those tokens. No account is created and no email is sent. Without accounts, only the
// signed-out pages run, and the report says so.
//
// Thresholds here only stop a run early when staging is plainly failing (a quarter of requests failing), so the
// next level isn't run against a broken service. They are not targets, and passing them proves no capacity.

import encoding from "k6/encoding";
import http from "k6/http";
import { check, group, sleep } from "k6";
import { Counter } from "k6/metrics";

const API = (__ENV.API_URL || "").replace(/\/+$/, "");
const V1 = `${API}/api/v1`;
const SUPABASE_URL = (__ENV.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_KEY = __ENV.SUPABASE_PUBLISHABLE_KEY || "";
const PASSWORD = __ENV.LOADTEST_PASSWORD || "";
const list = (value) => (value || "").split(",").map((item) => item.trim()).filter(Boolean);
const CANDIDATES = list(__ENV.LOADTEST_CANDIDATE_EMAILS).slice(0, 10);
const RECRUITERS = list(__ENV.LOADTEST_RECRUITER_EMAILS).slice(0, 10);
const JOB_ID = __ENV.LOADTEST_JOB_ID || "";
const INCLUDE_AI = __ENV.INCLUDE_AI === "true";
const VUS = Number(__ENV.VUS || 10);
const RESUME = __ENV.RESUME_PATH ? encoding.b64encode(open(__ENV.RESUME_PATH, "b")) : "";
const WORDS = ["engineer", "designer", "analyst", "kitchen", "cashier", "remote", "manager", "data", ""];

const signInsFailed = new Counter("sign_ins_failed");
const rateLimited = new Counter("rate_limited");
// k6 reports a request's own timings only for submetrics with a threshold: "max>=0" always passes.
const REQUESTS = [
  "board: search", "board: job", "board: tab", "auth: me", "candidate: home", "candidate: applications",
  "candidate: saved jobs", "candidate: apply", "candidate: assistant", "recruiter: dashboard", "recruiter: pipeline",
  "recruiter: jobs",
];

export const options = {
  scenarios: {
    users: { executor: "constant-vus", vus: VUS, duration: __ENV.DURATION || "2m", gracefulStop: "30s" },
  },
  thresholds: {
    http_req_failed: [{ threshold: "rate<0.25", abortOnFail: true, delayAbortEval: "30s" }],
    ...Object.fromEntries(REQUESTS.map((name) => [`http_req_duration{name:${name}}`, ["max>=0"]])),
  },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max", "count"],
  setupTimeout: "120s",
  userAgent: "hirvello-load-test",
  discardResponseBodies: false,
};

function signIn(email) {
  const response = http.post(
    `${SUPABASE_URL}/auth/v1/token?grant_type=password`,
    JSON.stringify({ email, password: PASSWORD }),
    { headers: { apikey: SUPABASE_KEY, "content-type": "application/json" }, tags: { name: "auth: sign in" } },
  );
  check(response, { "sign-in works": (r) => r.status === 200 });
  if (response.status !== 200) {
    signInsFailed.add(1);
    return null;
  }
  return response.json("access_token");
}

export function setup() {
  if (!API) throw new Error("Set API_URL to the staging API (without /api/v1).");
  const health = http.get(`${API}/health`, { tags: { name: "health" } });
  if (health.status !== 200) throw new Error(`${API}/health answered ${health.status}: is staging up?`);
  const tokens = { candidates: [], recruiters: [], workDays: [] };
  if (JOB_ID) {
    // A job that lists its work days only takes applicants who can work some of them: offer all of them.
    const job = http.get(`${V1}/careers/jobs/${JOB_ID}`, { tags: { name: "board: job" } });
    if (job.status !== 200) throw new Error(`LOADTEST_JOB_ID ${JOB_ID} answered ${job.status}: is it an open job?`);
    tokens.workDays = job.json("work_days") || [];
  }
  if (SUPABASE_URL && SUPABASE_KEY && PASSWORD) {
    for (const [kind, emails] of [["candidates", CANDIDATES], ["recruiters", RECRUITERS]]) {
      for (const email of emails) {
        const token = signIn(email);
        if (token) tokens[kind].push(token);
        sleep(1); // well under Supabase Auth's sign-in rate limit
      }
    }
  }
  console.log(`Signed in ${tokens.candidates.length} candidates and ${tokens.recruiters.length} recruiters.`);
  return tokens;
}

const json = (token) => ({ headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } });
const think = () => sleep(1 + Math.random() * 2);
const ok = (response, name) => check(response, { [`${name} answers`]: (r) => r.status >= 200 && r.status < 300 });

function jobSeeker() {
  group("job seeker", () => {
    const word = WORDS[Math.floor(Math.random() * WORDS.length)];
    const search = http.get(`${V1}/careers/search?limit=20${word ? `&q=${word}` : ""}`, { tags: { name: "board: search" } });
    ok(search, "search");
    think();
    const items = search.status === 200 ? search.json("items") || [] : [];
    const job = items.length ? items[Math.floor(Math.random() * items.length)] : null;
    if (job && job.id) {
      ok(http.get(`${V1}/careers/jobs/${job.id}`, { tags: { name: "board: job" } }), "job");
      think();
    }
    const source = Math.random() < 0.5 ? "recruiter" : "small_business";
    ok(http.get(`${V1}/careers/search?limit=20&source=${source}`, { tags: { name: "board: tab" } }), "tab");
    think();
  });
}

// first: this is the first simulated user given this account, which applies (and asks) once per run.
function candidate(token, first, workDays) {
  group("candidate", () => {
    ok(http.get(`${V1}/me`, { ...json(token), tags: { name: "auth: me" } }), "me");
    ok(http.get(`${V1}/candidate/me`, { ...json(token), tags: { name: "candidate: home" } }), "portal home");
    think();
    ok(http.get(`${V1}/candidate/applications`, { ...json(token), tags: { name: "candidate: applications" } }), "applications");
    think();
    ok(http.get(`${V1}/candidate/saved-jobs`, { ...json(token), tags: { name: "candidate: saved jobs" } }), "saved jobs");
    // Each candidate applies once per run: applying again is "already applied", and ten in ten minutes is 429.
    if (JOB_ID && RESUME && first && __ITER === 0) {
      const response = http.post(
        `${V1}/candidate/jobs/${JOB_ID}/apply`,
        JSON.stringify({ resume: { file_name: "load-test.docx", content_type: "", data: RESUME }, availability: workDays }),
        { ...json(token), tags: { name: "candidate: apply" }, responseCallback: http.expectedStatuses(200, 201, 429) },
      );
      if (response.status === 429) rateLimited.add(1);
      if (![200, 201, 429].includes(response.status)) console.warn(`apply: HTTP ${response.status} ${String(response.body).slice(0, 300)}`);
      check(response, { "apply answers": (r) => [200, 201, 429].includes(r.status) });
    }
    if (INCLUDE_AI && first && __ITER === 0) {
      const response = http.post(
        `${V1}/candidate/ai/ask`,
        JSON.stringify({ message: "What happens next with my application?" }),
        { ...json(token), tags: { name: "candidate: assistant" }, timeout: "60s" },
      );
      ok(response, "assistant");
    }
    think();
  });
}

function recruiter(token) {
  group("recruiter", () => {
    ok(http.get(`${V1}/me`, { ...json(token), tags: { name: "auth: me" } }), "me");
    ok(http.get(`${V1}/dashboard/summary`, { ...json(token), tags: { name: "recruiter: dashboard" } }), "dashboard");
    think();
    ok(http.get(`${V1}/candidates?page=1`, { ...json(token), tags: { name: "recruiter: pipeline" } }), "pipeline");
    think();
    ok(http.get(`${V1}/jobs`, { ...json(token), tags: { name: "recruiter: jobs" } }), "jobs");
    think();
  });
}

export default function (tokens) {
  // A steady mix: 6 in 10 users are job seekers, 3 candidates and 1 a recruiter (when there are accounts for them).
  const slot = __VU % 10;
  const ten = Math.floor(__VU / 10);
  if (slot >= 6 && slot <= 8 && tokens.candidates.length) {
    const nth = ten * 3 + (slot - 6); // the nth candidate user: accounts are handed out in turn
    candidate(tokens.candidates[nth % tokens.candidates.length], nth < tokens.candidates.length, tokens.workDays);
  } else if (slot === 9 && tokens.recruiters.length) {
    recruiter(tokens.recruiters[ten % tokens.recruiters.length]);
  } else {
    jobSeeker();
  }
}

export function handleSummary(data) {
  const out = __ENV.SUMMARY_PATH || `k6-summary-${VUS}.json`;
  return { [out]: JSON.stringify(data, null, 2), stdout: `\nSummary written to ${out}\n` };
}
