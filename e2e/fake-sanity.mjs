// A stand-in for Sanity's content lake (the Marketing Studio's dataset), so the e2e run needs no Sanity project. It
// answers the website's GROQ queries with groq-js over documents the journeys put here, the way the real query API
// does in the parts the website relies on:
//   - perspectives: "published" (the default: no drafts), "drafts" (each draft laid over its published document,
//     under the published id) and "raw" (everything, as stored);
//   - tokens: a request with the read token sees every document; one without sees no document whose id has a dot in
//     it (drafts, preview secrets), whatever perspective it asks for; a wrong token is refused (401).
// For the journeys: POST /__docs {docs, delete}, POST /__reset, POST /__fail {on}, GET /__log (the queries asked).
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

import { evaluate, parse } from "groq-js";

const PORT = Number(process.env.FAKE_SANITY_PORT ?? 8400);
const TOKEN = process.env.FAKE_SANITY_TOKEN ?? "e2e-sanity-read-token";
const DATASET = process.env.FAKE_SANITY_DATASET ?? "production";

const docs = new Map();
let failing = false;
let log = [];

const isDraft = (id) => id.startsWith("drafts.");
const isVersion = (id) => id.startsWith("versions.");
const publishedId = (id) => id.replace(/^drafts\./, "");

function store(doc) {
  if (!doc || typeof doc._id !== "string" || typeof doc._type !== "string") throw new Error("Each document needs _id and _type.");
  const now = new Date().toISOString();
  const previous = docs.get(doc._id);
  docs.set(doc._id, { _createdAt: previous?._createdAt ?? now, ...doc, _updatedAt: doc._updatedAt ?? now, _rev: randomUUID() });
}

/** The documents a request may see, through its perspective. */
function datasetFor(perspective, authorized) {
  const visible = [...docs.values()].filter((doc) => authorized || !doc._id.includes("."));
  if (perspective === "raw") return visible;
  const published = visible.filter((doc) => !isDraft(doc._id) && !isVersion(doc._id));
  if (perspective !== "drafts" && perspective !== "previewDrafts") return published;
  const overlaid = new Map(published.map((doc) => [doc._id, doc]));
  for (const draft of visible.filter((doc) => isDraft(doc._id))) {
    overlaid.set(publishedId(draft._id), { ...draft, _id: publishedId(draft._id), _originalId: draft._id });
  }
  return [...overlaid.values()];
}

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf-8");
  return text ? JSON.parse(text) : {};
}

async function query(req, res, url) {
  const authorization = req.headers.authorization;
  if (authorization && authorization !== `Bearer ${TOKEN}`) return send(res, 401, { error: { description: "Unauthorized - Session not found" }, statusCode: 401 });
  if (failing) return send(res, 500, { error: { description: "The content lake is unavailable (e2e)." }, statusCode: 500 });
  let groq = url.searchParams.get("query");
  const params = {};
  for (const [key, value] of url.searchParams) if (key.startsWith("$")) params[key.slice(1)] = JSON.parse(value);
  if (req.method === "POST") {
    const body = await readBody(req);
    groq = body.query;
    Object.assign(params, body.params ?? {});
  }
  if (!groq) return send(res, 400, { error: { description: "Missing query" }, statusCode: 400 });
  const perspective = url.searchParams.get("perspective") ?? "published";
  const authorized = Boolean(authorization);
  log.push({ perspective, authorized, query: groq.replace(/\s+/g, " ").slice(0, 80), at: Date.now() });
  const started = Date.now();
  try {
    const value = await evaluate(parse(groq, { params }), { dataset: datasetFor(perspective, authorized), params, timestamp: new Date() });
    send(res, 200, { query: groq, result: (await value.get()) ?? null, ms: Date.now() - started });
  } catch (error) {
    send(res, 400, { error: { description: error.message, type: "queryParseError" }, statusCode: 400 });
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname === "/health") return send(res, 200, { ok: true });
    if (url.pathname === "/__docs" && req.method === "POST") {
      const { docs: incoming = [], delete: remove = [] } = await readBody(req);
      for (const id of remove) docs.delete(id);
      for (const doc of incoming) store(doc);
      return send(res, 200, { count: docs.size });
    }
    if (url.pathname === "/__reset" && req.method === "POST") {
      docs.clear();
      failing = false;
      log = [];
      return send(res, 200, { ok: true });
    }
    if (url.pathname === "/__fail" && req.method === "POST") {
      failing = Boolean((await readBody(req)).on);
      return send(res, 200, { failing });
    }
    if (url.pathname === "/__log") return send(res, 200, log);
    const match = /^\/v[\w-]+\/data\/query\/([\w-]+)$/.exec(url.pathname);
    if (match && (req.method === "GET" || req.method === "POST")) {
      if (match[1] !== DATASET) return send(res, 404, { error: { description: "Dataset not found" }, statusCode: 404 });
      return await query(req, res, url);
    }
    send(res, 404, { error: { description: `Nothing at ${url.pathname}` }, statusCode: 404 });
  } catch (error) {
    send(res, 500, { error: { description: error.message }, statusCode: 500 });
  }
}).listen(PORT, () => console.log(`fake Sanity content lake on http://localhost:${PORT}`));
