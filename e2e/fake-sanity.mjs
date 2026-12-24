// A stand-in for a Sanity project (the Marketing Studio's), so the e2e run needs no Sanity account. Two clients use it:
//
// The website (lib/cms), through the query API, the way Sanity answers the parts it relies on:
//   - perspectives: "published" (the default: no drafts), "drafts" (each draft laid over its published document,
//     under the published id) and "raw" (everything, as stored);
//   - tokens: a request with a known token sees every document; one without sees no document whose id has a dot in it
//     (drafts, preview secrets), whatever perspective it asks for; an unknown token is refused (401).
//
// The Studio itself (studio/, built with SANITY_STUDIO_API_HOST pointing here), signed in as one of four people, one per
// Sanity role. Enough of the API for the Studio to run in a browser: who's signed in and their grants, documents,
// queries, edits and publishing (the Actions API and mutations), a live listener with mendoza effects, history and
// restore, and image uploads. Each role can do here exactly what Sanity lets it do: a Contributor writes drafts only, a
// Viewer nothing, Editors and Administrators everything. Publishing fires a signed webhook like Sanity's.
//
// For the journeys: POST /__docs {docs, delete}, POST /__reset, POST /__fail {on}, GET /__log (the queries asked),
// GET /__docs (every document), GET /__webhooks (deliveries), GET /__requests (paths the Studio asked for).
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";

import { Mutation } from "@sanity/mutator";
import { encodeSignatureHeader } from "@sanity/webhook";
import { evaluate, parse } from "groq-js";

import { STUDIO_USERS } from "./studio-users.mjs";

const PORT = Number(process.env.FAKE_SANITY_PORT ?? 8400);
const TOKEN = process.env.FAKE_SANITY_TOKEN ?? "e2e-sanity-read-token";
const DATASET = process.env.FAKE_SANITY_DATASET ?? "production";
const PROJECT = process.env.FAKE_SANITY_PROJECT ?? "e2eproj";
// Sanity's publish webhook (docs/marketing-studio.md "Webhook"): published changes to these types, signed.
const WEBHOOK_URL = process.env.FAKE_SANITY_WEBHOOK_URL?.trim() || "";
const WEBHOOK_SECRET = process.env.FAKE_SANITY_WEBHOOK_SECRET?.trim() || "";
const WEBHOOK_TYPES = (process.env.FAKE_SANITY_WEBHOOK_TYPES ?? "").split(",").map((type) => type.trim()).filter(Boolean);

// Sanity's own grants for each role (as the Studio's role debugger lists them).
const ALL = '_id in path("**")';
const GRANTS = {
  administrator: [{ filter: ALL, permissions: ["read", "create", "history", "update"] }],
  editor: [{ filter: ALL, permissions: ["read", "create", "history", "update"] }],
  contributor: [
    { filter: ALL, permissions: ["read"] },
    { filter: '_id in path("drafts.**")', permissions: ["create", "history", "update"] },
  ],
  viewer: [{ filter: ALL, permissions: ["read", "history"] }],
};
const ROLE_TITLES = { administrator: "Administrator", editor: "Editor", contributor: "Contributor", viewer: "Viewer" };

const READER = { token: TOKEN, id: "pRobotReader", name: "hirvello.com preview", role: "viewer", robot: true };
const PEOPLE = [...STUDIO_USERS, READER];

const docs = new Map();
const revisions = new Map(); // id -> [{rev, timestamp, doc}] (doc null once deleted)
const transactions = []; // {id, timestamp, author, documentIDs, mutations, effects}
const events = []; // the document events API's publish/unpublish/create/delete events
const listeners = new Set();
const assets = new Map(); // file name -> {buffer, mimeType}
let failing = false;
let log = [];
let webhooks = [];
let requests = [];

const isDraft = (id) => id.startsWith("drafts.");
const isVersion = (id) => id.startsWith("versions.");
const publishedId = (id) => id.replace(/^drafts\./, "").replace(/^versions\.[^.]+\./, "");
const stripRev = (doc) => {
  if (!doc) return null;
  const { _rev, ...rest } = doc;
  return rest;
};

class ApiError extends Error {
  constructor(status, description, type = "mutationError") {
    super(description);
    this.status = status;
    this.type = type;
  }
}

function userFor(req) {
  const authorization = req.headers.authorization;
  if (!authorization) return null;
  const token = authorization.replace(/^Bearer\s+/i, "");
  const user = PEOPLE.find((person) => person.token === token);
  if (!user) throw new ApiError(401, "Unauthorized - Session not found", "unauthorized");
  return user;
}

function canWrite(user, id) {
  if (!user) return false;
  if (user.role === "administrator" || user.role === "editor") return true;
  return user.role === "contributor" && isDraft(id);
}

function remember(id, doc, timestamp) {
  const list = revisions.get(id) ?? [];
  list.push({ rev: doc?._rev ?? null, timestamp, doc: doc ? structuredClone(doc) : null });
  revisions.set(id, list);
}

/** Stores documents outside any transaction (the journeys' setup), still telling the Studio's listeners. */
function store(doc) {
  if (!doc || typeof doc._id !== "string" || typeof doc._type !== "string") throw new Error("Each document needs _id and _type.");
  commit(null, [{ createOrReplace: doc }], { quiet: true });
  // A journey may date a document (an expired preview secret, say): it keeps that date.
  if (typeof doc._updatedAt === "string") docs.set(doc._id, { ...docs.get(doc._id), _updatedAt: doc._updatedAt });
}

/** The documents a request may see, through its perspective. */
function datasetFor(perspective, authorized) {
  const visible = [...docs.values()].filter((doc) => authorized || !doc._id.includes("."));
  const kinds = String(perspective ?? "published").split(",");
  if (kinds.includes("raw")) return visible;
  const published = visible.filter((doc) => !isDraft(doc._id) && !isVersion(doc._id));
  if (!kinds.includes("drafts") && !kinds.includes("previewDrafts")) return published;
  const overlaid = new Map(published.map((doc) => [doc._id, doc]));
  for (const draft of visible.filter((doc) => isDraft(doc._id))) {
    overlaid.set(publishedId(draft._id), { ...draft, _id: publishedId(draft._id), _originalId: draft._id });
  }
  return [...overlaid.values()];
}

// groq-js has no text::query (Sanity's full-text search, which the Studio's document lists use): a plain match on the
// search words stands in for it, and an empty search ("*") matches everything, as on Sanity.
function withTextSearch(groq, params) {
  return groq.replace(/(\[[^[\]]*\]|[\w.@]+) match text::query\((\$\w+)\)/g, (_, subject, param) => {
    const words = String(params[param.slice(1)] ?? "").replace(/\*/g, "").trim();
    return words ? `${subject} match ${JSON.stringify(words)}` : "true";
  });
}

async function runQuery(groq, params, dataset) {
  const value = await evaluate(parse(withTextSearch(groq, params), { params }), { dataset, params, timestamp: new Date() });
  return value.get();
}

// ---------------------------------------------------------------------------------------------------------------------
// Writes: every change goes through commit(), one transaction: permissions, then the change, then history, listeners
// and webhooks.

function targetOf(mutation) {
  const [kind, body] = Object.entries(mutation)[0];
  return { kind, body, id: body?._id ?? body?.id };
}

async function idsForQuery(query, params) {
  const result = await runQuery(`*[${query.replace(/^\*\[|\]$/g, "")}]._id`, params ?? {}, [...docs.values()]);
  return Array.isArray(result) ? result : [];
}

async function expandQueries(mutations) {
  const out = [];
  for (const mutation of mutations) {
    const { kind, body } = targetOf(mutation);
    if ((kind === "delete" || kind === "patch") && body?.query) {
      for (const id of await idsForQuery(body.query, body.params)) out.push({ [kind]: { ...body, query: undefined, id } });
    } else {
      out.push(mutation);
    }
  }
  return out;
}

function commit(user, mutations, { transactionId = randomUUID().replace(/-/g, "").slice(0, 22), quiet = false, extraEvents = [] } = {}) {
  const timestamp = new Date().toISOString();
  const working = new Map();
  const touched = [];
  const read = (id) => (working.has(id) ? working.get(id) : (docs.get(id) ?? null));

  for (const mutation of mutations) {
    const { kind, body, id } = targetOf(mutation);
    if (!id) throw new ApiError(400, `The ${kind} mutation has no document id.`);
    if (user && !canWrite(user, id)) {
      throw new ApiError(403, `Insufficient permissions; permission "${read(id) ? "update" : "create"}" required for ${id}`, "permissionDenied");
    }
    const before = read(id);
    if (kind === "create" && before) throw new ApiError(409, `Document by ID "${id}" already exists`);
    if (kind === "patch" && !before) throw new ApiError(409, `Document by ID "${id}" does not exist`);
    if (kind === "patch" && body.ifRevisionID && before._rev !== body.ifRevisionID) {
      throw new ApiError(409, `Document "${id}" has unexpected revision ID ("${before._rev}"), expected "${body.ifRevisionID}"`);
    }
    if (kind === "delete" && !before) continue;
    const payload = kind === "patch" ? { patch: { ...body, id } } : kind === "delete" ? { delete: { id } } : { [kind]: structuredClone(body) };
    let after = new Mutation({ mutations: [payload], timestamp }).apply(before ? structuredClone(before) : null);
    if (after) after = { ...after, _id: id, _createdAt: before?._createdAt ?? after._createdAt ?? timestamp };
    working.set(id, after ?? null);
    if (!touched.some((entry) => entry.id === id)) touched.push({ id, before, mutations: [] });
    touched.find((entry) => entry.id === id).mutations.push(payload);
  }

  const changes = [];
  for (const entry of touched) {
    const after = working.get(entry.id);
    const before = entry.before;
    const next = after ? { ...after, _updatedAt: timestamp, _rev: transactionId } : null;
    if (next) docs.set(entry.id, next);
    else docs.delete(entry.id);
    remember(entry.id, next, timestamp);
    changes.push({ id: entry.id, before, after: next, mutations: entry.mutations });
  }
  if (!changes.length) return { transactionId, results: [] };

  transactions.push({
    id: transactionId,
    timestamp,
    author: user?.id ?? "pRobotSetup",
    documentIDs: changes.map((change) => change.id),
    mutations: changes.flatMap((change) => change.mutations),
    effects: Object.fromEntries(changes.map((change) => [change.id, { apply: [0, stripRev(change.after)], revert: [0, stripRev(change.before)] }])),
  });
  for (const event of extraEvents) {
    const revisionId = event.type === "publishDocumentVersion" ? transactionId : undefined;
    events.push({ ...event, revisionId, timestamp, author: user?.id ?? "pRobotSetup", id: `${transactionId}-${events.length}` });
  }
  if (!quiet) {
    for (const change of changes) {
      if (!isDraft(change.id) && change.before === null && change.after && !extraEvents.length) {
        events.push({ type: "createLiveDocument", documentId: change.id, revisionId: transactionId, timestamp, author: user?.id ?? "pRobotSetup", id: `${transactionId}-c` });
      }
      if (isDraft(change.id) && !change.before && change.after && !extraEvents.some((event) => event.type === "createDocumentVersion")) {
        events.push({
          type: "createDocumentVersion",
          documentId: publishedId(change.id),
          versionId: change.id,
          versionRevisionId: transactionId,
          timestamp,
          author: user?.id ?? "pRobotSetup",
          id: `${transactionId}-v`,
        });
      }
    }
  }
  notify(user, transactionId, timestamp, changes);
  if (!quiet) void deliverWebhooks(changes);
  return {
    transactionId,
    results: changes.map((change) => ({ id: change.id, operation: change.before ? (change.after ? "update" : "delete") : "create" })),
  };
}

/** The Actions API (what the Studio uses to edit and publish), as the mutations Sanity performs for each. */
function actionsToMutations(user, actions) {
  const mutations = [];
  const extraEvents = [];
  const pending = new Map();
  const current = (id) => (pending.has(id) ? pending.get(id) : (docs.get(id) ?? null));
  for (const action of actions) {
    const type = action.actionType;
    if (type === "sanity.action.document.edit") {
      const draftId = action.draftId;
      if (!current(draftId)) {
        const published = current(action.publishedId);
        if (!published) throw new ApiError(409, `Cannot edit "${draftId}": the document does not exist`);
        const { _rev, _updatedAt, ...copy } = published;
        mutations.push({ create: { ...copy, _id: draftId } });
        pending.set(draftId, { ...copy, _id: draftId });
      }
      mutations.push({ patch: { ...action.patch, id: draftId } });
    } else if (type === "sanity.action.document.create") {
      const id = action.attributes?._id ?? `drafts.${action.publishedId}`;
      if (current(id)) {
        if (action.ifExists === "ignore") continue;
        throw new ApiError(409, `Document by ID "${id}" already exists`);
      }
      mutations.push({ create: { ...action.attributes, _id: id } });
      pending.set(id, action.attributes);
    } else if (type === "sanity.action.document.publish") {
      const draft = current(action.draftId);
      if (!draft) throw new ApiError(409, `Cannot publish "${action.publishedId}": there is no draft`);
      const published = current(action.publishedId);
      if (action.ifPublishedRevisionId && published && published._rev !== action.ifPublishedRevisionId) {
        throw new ApiError(409, `Cannot publish "${action.publishedId}": it changed since the draft was opened`);
      }
      if (action.ifDraftRevisionId && draft._rev !== action.ifDraftRevisionId) throw new ApiError(409, "The draft changed: publish again");
      if (user && !canWrite(user, action.publishedId)) {
        throw new ApiError(403, `Insufficient permissions; permission "update" required for ${action.publishedId}`, "permissionDenied");
      }
      const { _rev, _updatedAt, _originalId, ...content } = draft;
      mutations.push({ createOrReplace: { ...content, _id: action.publishedId } }, { delete: { id: action.draftId } });
      pending.set(action.publishedId, content);
      pending.set(action.draftId, null);
      extraEvents.push({ type: "publishDocumentVersion", documentId: action.publishedId, versionId: action.draftId, versionRevisionId: draft._rev, publishCause: "document.publish" });
    } else if (type === "sanity.action.document.unpublish") {
      const published = current(action.publishedId);
      if (!published) throw new ApiError(409, `"${action.publishedId}" isn't published`);
      if (!current(action.draftId)) {
        const { _rev, _updatedAt, ...copy } = published;
        mutations.push({ create: { ...copy, _id: action.draftId } });
      }
      mutations.push({ delete: { id: action.publishedId } });
      extraEvents.push({ type: "unpublishDocument", documentId: action.publishedId, versionId: action.draftId, versionRevisionId: published._rev });
    } else if (type === "sanity.action.document.discard") {
      mutations.push({ delete: { id: action.draftId } });
      extraEvents.push({ type: "deleteDocumentVersion", documentId: publishedId(action.draftId), versionId: action.draftId, versionRevisionId: current(action.draftId)?._rev });
    } else if (type === "sanity.action.document.delete") {
      for (const id of [action.publishedId, ...(action.includeDrafts ?? [])]) mutations.push({ delete: { id } });
      extraEvents.push({ type: "deleteDocumentGroup", documentId: action.publishedId });
    } else if (type === "sanity.action.document.replaceDraft") {
      const id = action.attributes?._id ?? `drafts.${action.publishedId}`;
      mutations.push({ createOrReplace: { ...action.attributes, _id: id } });
    } else {
      throw new ApiError(400, `The stand-in doesn't support ${type}.`);
    }
  }
  return { mutations, extraEvents };
}

// ---------------------------------------------------------------------------------------------------------------------
// The listener (server-sent events), the shape Sanity sends with effectFormat=mendoza.

async function matchesListener(listener, doc) {
  if (!doc) return false;
  if (!listener.authorized && doc._id.includes(".")) return false;
  if (!listener.filter) return true;
  try {
    const value = await evaluate(listener.filter, { dataset: [doc], params: listener.params, timestamp: new Date() });
    const result = await value.get();
    return Array.isArray(result) ? result.length > 0 : Boolean(result);
  } catch {
    return true;
  }
}

function notify(user, transactionId, timestamp, changes) {
  for (const listener of listeners) {
    void (async () => {
      const relevant = [];
      for (const change of changes) {
        if ((await matchesListener(listener, change.before)) || (await matchesListener(listener, change.after))) relevant.push(change);
      }
      relevant.forEach((change, index) => {
        const event = {
          type: "mutation",
          eventId: `${transactionId}#${change.id}`,
          documentId: change.id,
          transactionId,
          transition: change.before ? (change.after ? "update" : "disappear") : "appear",
          identity: user?.id ?? "pRobotSetup",
          mutations: listener.includeMutations ? change.mutations : undefined,
          previousRev: change.before?._rev,
          resultRev: transactionId,
          result: listener.includeResult ? (change.after ?? undefined) : undefined,
          timestamp,
          effects: { apply: [0, stripRev(change.after)], revert: [0, stripRev(change.before)] },
          visibility: "query",
          transactionTotalEvents: relevant.length,
          transactionCurrentEvent: index + 1,
        };
        listener.res.write(`event: mutation\nid: ${transactionId}#${change.id}\ndata: ${JSON.stringify(event)}\n\n`);
      });
    })();
  }
}

function listen(req, res, url, user) {
  const params = {};
  for (const [key, value] of url.searchParams) if (key.startsWith("$")) params[key.slice(1)] = JSON.parse(value);
  const query = url.searchParams.get("query") ?? "";
  let filter = null;
  const match = /^\s*\*\s*\[([\s\S]*)\]\s*$/.exec(query);
  if (match) {
    try {
      filter = parse(`*[${match[1]}]`, { params });
    } catch {
      filter = null;
    }
  }
  res.writeHead(200, { ...cors(req), "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  const listener = {
    res,
    filter,
    params,
    authorized: Boolean(user),
    includeResult: url.searchParams.get("includeResult") !== "false",
    includeMutations: url.searchParams.get("includeMutations") !== "false",
  };
  listeners.add(listener);
  res.write(`event: welcome\ndata: ${JSON.stringify({ listenerName: randomUUID() })}\n\n`);
  const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 15000);
  req.on("close", () => {
    clearInterval(keepAlive);
    listeners.delete(listener);
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Webhooks: what Sanity's GROQ-powered webhook sends for a published change (drafts off), signed with the secret.

async function deliverWebhooks(changes) {
  if (!WEBHOOK_URL || !WEBHOOK_SECRET) return;
  for (const change of changes) {
    if (isDraft(change.id) || change.id.includes(".")) continue;
    const type = (change.after ?? change.before)?._type;
    if (WEBHOOK_TYPES.length && !WEBHOOK_TYPES.includes(type)) continue;
    const body = JSON.stringify({ _type: type, _id: change.id });
    const delivery = { id: randomUUID(), at: new Date().toISOString(), documentId: change.id, type, status: 0, response: "" };
    webhooks.push(delivery);
    try {
      const response = await fetch(WEBHOOK_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "sanity-webhook-signature": await encodeSignatureHeader(body, Date.now(), WEBHOOK_SECRET) },
        body,
      });
      delivery.status = response.status;
      delivery.response = (await response.text()).slice(0, 300);
    } catch (error) {
      delivery.response = String(error.message ?? error);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// HTTP

function cors(req) {
  const origin = req.headers.origin;
  return origin
    ? {
        "access-control-allow-origin": origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "authorization, content-type",
        "access-control-max-age": "600",
        vary: "origin",
      }
    : {};
}

function send(req, res, status, body) {
  res.writeHead(status, { ...cors(req), "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readRaw(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function readBody(req) {
  const text = (await readRaw(req)).toString("utf-8");
  return text ? JSON.parse(text) : {};
}

async function query(req, res, url, user) {
  if (failing) return send(req, res, 500, { error: { description: "The content lake is unavailable (e2e)." }, statusCode: 500 });
  let groq = url.searchParams.get("query");
  const params = {};
  for (const [key, value] of url.searchParams) if (key.startsWith("$")) params[key.slice(1)] = JSON.parse(value);
  let perspective = url.searchParams.get("perspective") ?? "published";
  if (req.method === "POST") {
    const body = await readBody(req);
    groq = body.query;
    Object.assign(params, body.params ?? {});
    if (body.perspective) perspective = Array.isArray(body.perspective) ? body.perspective.join(",") : body.perspective;
  }
  if (!groq) return send(req, res, 400, { error: { description: "Missing query" }, statusCode: 400 });
  const authorized = Boolean(user);
  log.push({ perspective, authorized, studio: Boolean(user && !user.robot), query: groq.replace(/\s+/g, " ").slice(0, 80), at: Date.now() });
  const started = Date.now();
  try {
    const result = await runQuery(groq, params, datasetFor(perspective, authorized));
    send(req, res, 200, { query: groq, result: result ?? null, ms: Date.now() - started });
  } catch (error) {
    send(req, res, 400, { error: { description: error.message, type: "queryParseError" }, statusCode: 400 });
  }
}

function me(user) {
  if (!user) return {};
  return {
    id: user.id,
    name: user.name,
    email: `${user.id.toLowerCase()}@example.test`,
    profileImage: null,
    role: user.role,
    roles: [{ name: user.role, title: ROLE_TITLES[user.role] }],
    provider: "sanity",
  };
}

function member(user, current) {
  return { id: user.id, role: user.role, roles: [{ name: user.role, title: ROLE_TITLES[user.role] }], isRobot: Boolean(user.robot), isCurrentUser: user.id === current?.id, createdAt: "2026-12-01T00:00:00Z" };
}

/** Image size from the file's header (PNG, JPEG, WebP), so uploads get real dimensions. */
function imageSize(buffer) {
  if (buffer.subarray(1, 4).toString() === "PNG") return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), ext: "png", mimeType: "image/png" };
  if (buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP") {
    const chunk = buffer.subarray(12, 16).toString();
    if (chunk === "VP8X") return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3), ext: "webp", mimeType: "image/webp" };
    if (chunk === "VP8 ") return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff, ext: "webp", mimeType: "image/webp" };
    return { width: 1 + (buffer.readUInt32LE(21) & 0x3fff), height: 1 + ((buffer.readUInt32LE(21) >> 14) & 0x3fff), ext: "webp", mimeType: "image/webp" };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset < buffer.length) {
      const marker = buffer[offset + 1];
      const length = buffer.readUInt16BE(offset + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5), ext: "jpg", mimeType: "image/jpeg" };
      }
      offset += 2 + length;
    }
  }
  return null;
}

async function uploadImage(req, res, url, user) {
  if (!user || user.role === "viewer") return send(req, res, 403, { error: { description: "Insufficient permissions" }, statusCode: 403 });
  const buffer = await readRaw(req);
  const size = imageSize(buffer);
  if (!size) return send(req, res, 400, { error: { description: "Invalid image, could not read metadata" }, statusCode: 400 });
  const sha1 = createHash("sha1").update(buffer).digest("hex");
  const file = `${sha1}-${size.width}x${size.height}.${size.ext}`;
  assets.set(file, { buffer, mimeType: size.mimeType });
  const id = `image-${sha1}-${size.width}x${size.height}-${size.ext}`;
  const asset = {
    _id: id,
    _type: "sanity.imageAsset",
    assetId: sha1,
    sha1hash: sha1,
    extension: size.ext,
    mimeType: size.mimeType,
    size: buffer.length,
    originalFilename: url.searchParams.get("filename") ?? file,
    path: `images/${PROJECT}/${DATASET}/${file}`,
    url: `http://localhost:${PORT}/images/${PROJECT}/${DATASET}/${file}`,
    metadata: { _type: "sanity.imageMetadata", dimensions: { _type: "sanity.imageDimensions", width: size.width, height: size.height, aspectRatio: size.width / size.height }, hasAlpha: size.ext !== "jpg", isOpaque: size.ext === "jpg", lqip: null },
    uploadId: randomUUID(),
  };
  if (!docs.has(id)) commit(null, [{ createIfNotExists: asset }], { quiet: true });
  send(req, res, 200, { document: docs.get(id) });
}

function documentAt(id, { revision, time, lastRevision }) {
  const list = revisions.get(id) ?? [];
  if (lastRevision) return [...list].reverse().find((entry) => entry.doc)?.doc ?? null;
  if (revision) return list.find((entry) => entry.rev === revision)?.doc ?? null;
  if (time) return [...list].reverse().find((entry) => entry.timestamp <= time)?.doc ?? null;
  return docs.get(id) ?? null;
}

function historyTransactions(req, res, url, ids) {
  const reverse = url.searchParams.get("reverse") === "true";
  const limit = Number(url.searchParams.get("limit") ?? 1000);
  const from = url.searchParams.get("fromTransaction");
  const to = url.searchParams.get("toTransaction");
  const fromTime = url.searchParams.get("fromTime");
  const toTime = url.searchParams.get("toTime");
  const excludeContent = url.searchParams.get("excludeContent") === "true";
  let list = transactions.filter((tx) => tx.documentIDs.some((id) => ids.includes(id)));
  if (from) {
    const at = list.findIndex((tx) => tx.id === from);
    if (at >= 0) list = list.slice(at);
  }
  if (to) {
    const at = list.findIndex((tx) => tx.id === to);
    if (at >= 0) list = list.slice(0, at + 1);
  }
  if (fromTime) list = list.filter((tx) => tx.timestamp >= fromTime);
  if (toTime) list = list.filter((tx) => tx.timestamp <= toTime);
  if (reverse) list = [...list].reverse();
  list = list.slice(0, limit);
  res.writeHead(200, { ...cors(req), "content-type": "application/x-ndjson" });
  for (const tx of list) {
    const documentIDs = url.searchParams.get("includeIdentifiedDocumentsOnly") === "true" ? tx.documentIDs.filter((id) => ids.includes(id)) : tx.documentIDs;
    const line = { id: tx.id, timestamp: tx.timestamp, author: tx.author, documentIDs, effects: Object.fromEntries(documentIDs.map((id) => [id, tx.effects[id]])) };
    if (!excludeContent && url.searchParams.get("excludeMutations") !== "true") line.mutations = tx.mutations;
    res.write(`${JSON.stringify(line)}\n`);
  }
  res.end();
}

function documentEvents(id) {
  const group = publishedId(id);
  const own = events.filter((event) => event.documentId === group);
  return own
    .map((event) => ({ ...event, documentVariantType: event.versionId && isDraft(event.versionId) && event.type !== "publishDocumentVersion" ? "draft" : "published" }))
    .reverse();
}

const ROUTES = [];
const route = (method, pattern, handler) => ROUTES.push({ method, pattern, handler });

route("GET", /^\/users\/me$/, (req, res, _url, user) => send(req, res, 200, me(user)));
route("GET", /^\/users\/([^/]+)$/, (req, res, _url, _user, [ids]) =>
  send(
    req,
    res,
    200,
    ids.split(",").map((id) => {
      const person = PEOPLE.find((candidate) => candidate.id === id);
      return person ? { id, displayName: person.name, givenName: person.name.split(" ")[0], familyName: person.name.split(" ")[1] ?? "", imageUrl: null, email: `${id.toLowerCase()}@example.test` } : { id, displayName: "Unknown user" };
    }),
  ),
);
route("GET", /^\/projects\/([^/]+)$/, (req, res, url, user, [project]) => {
  if (project !== PROJECT) return send(req, res, 404, { error: "Project not found", statusCode: 404 });
  const body = { id: PROJECT, displayName: "Hirvello (e2e stand-in)", studioHost: null, organizationId: "oE2E", isBlocked: false, isDisabled: false, metadata: {}, features: [] };
  if (url.searchParams.get("includeMembers") !== "false") body.members = PEOPLE.map((person) => member(person, user));
  if (url.searchParams.get("includeOrganization") === "true") body.organization = { id: "oE2E", name: "Hirvello (e2e)", slug: "hirvello-e2e" };
  send(req, res, 200, body);
});
route("GET", /^\/projects\/[^/]+\/datasets$/, (req, res) => send(req, res, 200, [{ name: DATASET, aclMode: "private", createdAt: "2026-12-01T00:00:00Z", tags: [] }]));
route("GET", /^\/projects\/[^/]+\/datasets\/([^/]+)\/acl$/, (req, res, _url, user, [dataset]) =>
  dataset === DATASET ? send(req, res, 200, user ? GRANTS[user.role] : []) : send(req, res, 404, { error: "Dataset not found", statusCode: 404 }),
);
route("GET", /^\/projects\/[^/]+\/roles$/, (req, res) =>
  send(req, res, 200, Object.entries(ROLE_TITLES).map(([name, title]) => ({ name, title, description: title, isCustom: false, projectId: PROJECT, appliesToUsers: true, appliesToRobots: true }))),
);
route("GET", /^\/projects\/[^/]+\/grants$/, (req, res) => send(req, res, 200, {}));
route("GET", /^\/(?:projects\/[^/]+\/)?features$/, (req, res) => send(req, res, 200, []));
route("GET", /^\/projects\/[^/]+\/applications$/, (req, res) => send(req, res, 200, { data: [] }));
route("GET", /^\/projects\/[^/]+\/user-applications.*$/, (req, res) => send(req, res, 200, []));
route("GET", /^\/(?:data\/)?ping(?:\/[\w-]+)?$/, (req, res) => send(req, res, 200, { status: "ok" }));
route("GET", /^\/auth\/providers$/, (req, res) => send(req, res, 200, { thirdPartyLogin: false, sso: {}, providers: [] }));
route("POST", /^\/intake\/.*$/, (req, res) => send(req, res, 200, {}));
route("POST", /^\/(?:journey|telemetry)\/.*$/, (req, res) => send(req, res, 200, {}));

route("GET", /^\/data\/query\/([\w-]+)$/, (req, res, url, user) => query(req, res, url, user));
route("POST", /^\/data\/query\/([\w-]+)$/, (req, res, url, user) => query(req, res, url, user));
route("GET", /^\/data\/doc\/[\w-]+\/(.+)$/, (req, res, _url, user, [ids]) => {
  const wanted = decodeURIComponent(ids).split(",");
  const visible = (id) => Boolean(user) || !id.includes(".");
  send(req, res, 200, {
    documents: wanted.map((id) => (visible(id) ? docs.get(id) : undefined)).filter(Boolean),
    omitted: wanted.filter((id) => !docs.has(id) || !visible(id)).map((id) => ({ id, reason: docs.has(id) ? "permission" : "existence" })),
  });
});
route("POST", /^\/data\/mutate\/[\w-]+$/, async (req, res, url, user) => {
  if (!user) return send(req, res, 401, { error: { description: "Unauthorized" }, statusCode: 401 });
  const body = await readBody(req);
  const result = commit(user, await expandQueries(body.mutations ?? []), { transactionId: body.transactionId });
  // returnDocuments=true (the client's default for patch().commit()): each changed document as it now is.
  if (url.searchParams.get("returnDocuments") === "true") {
    result.results = result.results.map((entry) => ({ ...entry, document: docs.get(entry.id) ?? null }));
    result.documents = result.results.map((entry) => entry.document).filter(Boolean);
  }
  send(req, res, 200, result);
});
route("POST", /^\/data\/actions\/[\w-]+$/, async (req, res, _url, user) => {
  if (!user) return send(req, res, 401, { error: { description: "Unauthorized" }, statusCode: 401 });
  const body = await readBody(req);
  const actions = Array.isArray(body.actions) ? body.actions : [body.actions];
  const { mutations, extraEvents } = actionsToMutations(user, actions);
  const result = commit(user, mutations, { transactionId: body.transactionId, extraEvents });
  send(req, res, 200, { transactionId: result.transactionId });
});
route("GET", /^\/data\/listen\/[\w-]+$/, (req, res, url, user) => listen(req, res, url, user));
route("GET", /^\/data\/history\/[\w-]+\/documents\/(.+)$/, (req, res, url, user, [ids]) => {
  if (!user) return send(req, res, 401, { error: { description: "Unauthorized" }, statusCode: 401 });
  const options = { revision: url.searchParams.get("revision"), time: url.searchParams.get("time"), lastRevision: url.searchParams.get("lastRevision") === "true" };
  send(req, res, 200, { documents: decodeURIComponent(ids).split(",").map((id) => documentAt(id, options)).filter(Boolean) });
});
route("GET", /^\/data\/history\/[\w-]+\/transactions\/(.+)$/, (req, res, url, user, [ids]) => {
  if (!user) return send(req, res, 401, { error: { description: "Unauthorized" }, statusCode: 401 });
  historyTransactions(req, res, url, decodeURIComponent(ids).split(","));
});
route("GET", /^\/data\/history\/[\w-]+\/events\/documents\/(.+)$/, (req, res, _url, user, [id]) => {
  if (!user) return send(req, res, 401, { error: { description: "Unauthorized" }, statusCode: 401 });
  const documentId = decodeURIComponent(id);
  send(req, res, 200, { events: { [documentId]: documentEvents(documentId) }, nextCursor: "" });
});
route("GET", /^\/data\/references\/[\w-]+\/(.+)$/, (req, res) => send(req, res, 200, { references: [], totalCount: 0 }));
route("POST", /^\/assets\/images\/[\w-]+$/, (req, res, url, user) => uploadImage(req, res, url, user));

// The project's webhooks and their delivery attempts (what sanity.io/manage shows), for Administrators only.
const HOOK = {
  id: "hook-e2e-publish",
  name: "Website refresh",
  type: "document",
  url: WEBHOOK_URL,
  dataset: DATASET,
  httpMethod: "POST",
  apiVersion: "v2025-02-19",
  includeDrafts: false,
  isDisabled: false,
  rule: { on: ["create", "update", "delete"], filter: WEBHOOK_TYPES.length ? `_type in ${JSON.stringify(WEBHOOK_TYPES)}` : "", projection: "{_type, _id}" },
};
const administrator = (req, res, user) => {
  if (!user) return send(req, res, 401, { error: { description: "Unauthorized" }, statusCode: 401 }), false;
  if (user.role !== "administrator") return send(req, res, 403, { error: { description: "Forbidden" }, statusCode: 403 }), false;
  return true;
};
route("GET", /^\/hooks$/, (req, res, _url, user) => administrator(req, res, user) && send(req, res, 200, WEBHOOK_URL ? [HOOK] : []));
route("GET", /^\/hooks\/([^/]+)\/attempts$/, (req, res, _url, user, [id]) => {
  if (!administrator(req, res, user)) return;
  if (id !== HOOK.id || !WEBHOOK_URL) return send(req, res, 404, { error: { description: "Hook not found" }, statusCode: 404 });
  const attempts = [...webhooks].reverse().map((delivery) => ({
    id: delivery.id,
    hookId: HOOK.id,
    createdAt: delivery.at,
    inProgress: delivery.status === 0 && !delivery.response,
    resultCode: delivery.status || null,
    isFailure: !(delivery.status >= 200 && delivery.status < 300),
    failureReason: delivery.status >= 200 && delivery.status < 300 ? null : delivery.response || "no answer",
  }));
  send(req, res, 200, attempts);
});

// For the journeys.
route("POST", /^\/__docs$/, async (req, res) => {
  const { docs: incoming = [], delete: remove = [] } = await readBody(req);
  if (remove.length) commit(null, remove.map((id) => ({ delete: { id } })), { quiet: true });
  for (const doc of incoming) store(doc);
  send(req, res, 200, { count: docs.size });
});
route("GET", /^\/__docs$/, (req, res) => send(req, res, 200, [...docs.values()]));
route("POST", /^\/__reset$/, (req, res) => {
  docs.clear();
  revisions.clear();
  transactions.length = 0;
  events.length = 0;
  failing = false;
  log = [];
  webhooks = [];
  requests = [];
  send(req, res, 200, { ok: true });
});
route("POST", /^\/__fail$/, async (req, res) => {
  failing = Boolean((await readBody(req)).on);
  send(req, res, 200, { failing });
});
route("GET", /^\/__log$/, (req, res) => send(req, res, 200, log));
route("GET", /^\/__webhooks$/, (req, res) => send(req, res, 200, webhooks));
route("GET", /^\/__requests$/, (req, res) => send(req, res, 200, requests));

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors(req));
      return res.end();
    }
    if (url.pathname === "/health") return send(req, res, 200, { ok: true });
    const image = /^\/images\/[^/]+\/[^/]+\/([\w.-]+)$/.exec(url.pathname);
    if (image && assets.has(image[1])) {
      const { buffer, mimeType } = assets.get(image[1]);
      res.writeHead(200, { ...cors(req), "content-type": mimeType, "cache-control": "public, max-age=31536000" });
      return res.end(buffer);
    }
    const path = url.pathname.replace(/^\/v[\w.-]+(?=\/)/, "");
    const dataset = /^\/data\/\w+\/([\w-]+)/.exec(path)?.[1];
    if (dataset && dataset !== DATASET) return send(req, res, 404, { error: { description: "Dataset not found" }, statusCode: 404 });
    const user = userFor(req);
    for (const entry of ROUTES) {
      const match = entry.pattern.exec(path);
      if (match && entry.method === req.method) {
        if (!path.startsWith("/__")) requests.push({ method: req.method, path, user: user?.id ?? null, at: Date.now() });
        return await entry.handler(req, res, url, user, match.slice(1));
      }
    }
    requests.push({ method: req.method, path, user: user?.id ?? null, at: Date.now(), missing: true });
    send(req, res, 404, { error: { description: `Nothing at ${url.pathname}` }, statusCode: 404 });
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    if (!res.headersSent) send(req, res, status, { error: { description: error.message, type: error.type ?? "serverError" }, statusCode: status });
  }
}).listen(PORT, () => console.log(`fake Sanity project ${PROJECT}/${DATASET} on http://localhost:${PORT}`));
