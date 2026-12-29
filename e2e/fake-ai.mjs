// A stand-in for the AI providers the model router talks to (docs/ai-router.md), for end-to-end tests only (run.sh
// starts it on :8500). It answers each provider's documented endpoint in that provider's own wire format, so the
// backend's adapters run against it unchanged: OpenAI and xAI (Responses), Groq (chat completions and Whisper),
// Anthropic (Messages), Google Gemini (Interactions), Deepgram (pre-recorded speech to text) and ElevenLabs (text to
// speech). It runs no model. An answer is what the first rule that fits the request says (POST /__rules), else a
// plain default: a fixed synthetic transcript, the smallest object with the shape of the schema it was sent, a
// quarter of a second of silence. Every request is kept for the journeys to read (GET /__requests), never with a
// key: only whether the right one came with it. e2e/README.md has the control API with examples.
//
// Its error bodies carry each provider's documented machine-readable codes, because those are all the router reads.
// They are not copies of anyone's error messages, and nothing here says anything about a real provider.
import { createServer } from "node:http";

const PORT = Number(process.env.FAKE_AI_PORT ?? process.env.E2E_AI_PORT ?? 8500);
const BASE = `http://localhost:${PORT}`;
const WORD_MS = 320; // a spoken word, and the pause between sentences, in a transcript made from plain text
const GAP_MS = 400;
const KEPT = 1000; // requests remembered

const scheme = (name) => (headers) => {
  const [kind, value] = String(headers.authorization ?? "").split(/\s+/, 2);
  return kind?.toLowerCase() === name ? value : undefined;
};
// Where each provider's key travels, the made-up key run.sh gave the backend for it (unset: any key will do), and
// the code it answers with when the key is refused (401, 403), the account can't pay (402), it is asked too often
// (429) or it fails (5xx).
const PROVIDERS = {
  openai: { key: process.env.OPENAI_API_KEY, sent: scheme("bearer"), auth: "invalid_api_key", pay: "insufficient_quota", rate: "rate_limit_exceeded", down: "server_is_overloaded" },
  xai: { key: process.env.XAI_API_KEY, sent: scheme("bearer"), auth: "invalid_api_key", pay: "insufficient_quota", rate: "rate_limit_exceeded", down: "server_error" },
  groq: { key: process.env.GROQ_API_KEY, sent: scheme("bearer"), auth: "invalid_api_key", pay: "payment_required", rate: "rate_limit_exceeded", down: "service_unavailable" },
  anthropic: { key: process.env.ANTHROPIC_API_KEY, sent: (headers) => headers["x-api-key"], auth: "authentication_error", pay: "billing_error", rate: "rate_limit_error", down: "api_error" },
  gemini: { key: process.env.GEMINI_API_KEY, sent: (headers) => headers["x-goog-api-key"], auth: "unauthenticated", pay: "payment_required", rate: "rate_limit_exceeded", down: "service_unavailable" },
  deepgram: { key: process.env.DEEPGRAM_API_KEY, sent: scheme("token"), auth: "INVALID_AUTH", pay: "ASR_PAYMENT_REQUIRED", rate: "TOO_MANY_REQUESTS", down: "INTERNAL_SERVER_ERROR" },
  elevenlabs: { key: process.env.ELEVENLABS_API_KEY, sent: (headers) => headers["xi-api-key"], auth: "invalid_api_key", pay: "payment_required", rate: "rate_limit_exceeded", down: "service_unavailable" },
};
const KINDS = ["text", "transcription", "speech", "connection"];
// What a rule may say. provider, kind, match and times choose the requests it answers; the rest is the answer.
const RULE_FIELDS = ["provider", "kind", "match", "times", "status", "code", "retryAfter", "delayMs", "transcript", "json", "text", "raw", "contentType", "truncated", "refusal", "audioBase64"];
const DEFAULT_TRANSCRIPT =
  "This is the stand-in transcript, not a real recording. I managed the evening shift for three years. We cut the closing time by twenty minutes.";

let rules = []; // as posted, in order; `left` counts a rule's remaining uses (null: it always applies)
let log = []; // every request, oldest first
let serial = 0;

const flat = (content) => (typeof content === "string" ? content : content == null ? "" : JSON.stringify(content));
const tokens = (text) => Math.max(Math.ceil(Buffer.byteLength(String(text)) / 4), 1);
const bare = (word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "") || word;
const seconds = (ms) => Math.round(ms) / 1000;

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

async function bytes(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function parsed(buffer) {
  try {
    return buffer.length ? JSON.parse(buffer.toString("utf-8")) : {};
  } catch {
    return null;
  }
}

/** The fields and the file of a multipart form (Groq's Whisper request): field values as lists, the file's size only. */
function multipart(buffer, contentType) {
  const fields = {};
  let file = null;
  const boundary = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType ?? "");
  if (!boundary) return { fields, file };
  const marker = Buffer.from(`--${boundary[1] ?? boundary[2]}`);
  let at = buffer.indexOf(marker);
  while (at !== -1) {
    const next = buffer.indexOf(marker, at + marker.length);
    if (next === -1) break;
    const part = buffer.subarray(at + marker.length + 2, next - 2); // without the line breaks around it
    const split = part.indexOf("\r\n\r\n");
    if (split !== -1) {
      const head = part.subarray(0, split).toString("utf-8");
      const data = part.subarray(split + 4);
      const name = /\bname="([^"]*)"/i.exec(head)?.[1];
      const filename = /\bfilename="([^"]*)"/i.exec(head)?.[1];
      if (filename !== undefined) file = { filename, contentType: /content-type:\s*([^\r\n]+)/i.exec(head)?.[1] ?? null, bytes: data.length };
      else if (name) (fields[name] ??= []).push(data.toString("utf-8"));
    }
    at = next;
  }
  return { fields, file };
}

// ----- what was asked ----------------------------------------------------------------------------------------------

function kindOf(provider, method, tail) {
  if (method === "GET") return tail.endsWith("/models") || (provider === "deepgram" && tail.endsWith("/projects")) ? "connection" : null;
  if (method !== "POST") return null;
  if (tail.endsWith("/responses") && (provider === "openai" || provider === "xai")) return "text";
  if (tail.endsWith("/chat/completions") && provider === "groq") return "text";
  if (tail.endsWith("/messages") && provider === "anthropic") return "text";
  if (tail.endsWith("/interactions") && provider === "gemini") return "text";
  if (tail.endsWith("/audio/transcriptions") && provider === "groq") return "transcription";
  if (tail.endsWith("/listen") && provider === "deepgram") return "transcription";
  if (tail.includes("/text-to-speech/") && provider === "elevenlabs") return "speech";
  return null;
}

/** A text request in one shape, whichever provider's it is: the instructions, the prompt, the schema and the cap. */
function textRequest(provider, body) {
  const said = (messages, role) => (Array.isArray(messages) ? messages : []).filter((message) => message?.role === role).map((message) => flat(message.content)).join("\n");
  if (provider === "openai" || provider === "xai") {
    const format = body.text?.format ?? {};
    return { model: body.model ?? null, system: said(body.input, "system"), prompt: said(body.input, "user"), schema: format.schema ?? null, schemaName: format.name ?? null, maxOutputTokens: body.max_output_tokens ?? null, store: body.store ?? null };
  }
  if (provider === "groq") {
    const format = body.response_format?.json_schema ?? {};
    return { model: body.model ?? null, system: said(body.messages, "system"), prompt: said(body.messages, "user"), schema: format.schema ?? null, schemaName: format.name ?? null, maxOutputTokens: body.max_completion_tokens ?? body.max_tokens ?? null, store: null };
  }
  if (provider === "anthropic") {
    return { model: body.model ?? null, system: flat(body.system), prompt: said(body.messages, "user"), schema: body.output_config?.format?.schema ?? null, schemaName: null, maxOutputTokens: body.max_tokens ?? null, store: null };
  }
  return { model: body.model ?? null, system: flat(body.system_instruction), prompt: flat(body.input), schema: body.response_format?.schema ?? null, schemaName: null, maxOutputTokens: body.generation_config?.max_output_tokens ?? null, store: body.store ?? null };
}

/** The smallest value with a JSON schema's shape: the default answer to a structured request no rule answers. */
function minimal(node, depth = 0) {
  if (!node || typeof node !== "object" || depth > 12) return null;
  if ("const" in node) return node.const;
  if (Array.isArray(node.enum) && node.enum.length) return node.enum[0];
  const options = node.anyOf ?? node.oneOf;
  if (Array.isArray(options)) {
    const real = options.filter((option) => option?.type !== "null");
    return real.length ? minimal(real[0], depth + 1) : null;
  }
  const type = Array.isArray(node.type) ? node.type.find((name) => name !== "null") : node.type;
  if (type === "object" || node.properties) return Object.fromEntries(Object.entries(node.properties ?? {}).map(([name, child]) => [name, minimal(child, depth + 1)]));
  if (type === "array") return [];
  if (type === "string") return "stand-in";
  if (type === "integer" || type === "number") return 0;
  if (type === "boolean") return false;
  return null;
}

// ----- transcripts -------------------------------------------------------------------------------------------------

/** Plain text as a transcript: a segment a sentence, WORD_MS a word, GAP_MS between sentences. */
function spoken(text, language = "en") {
  const sentences = (String(text).match(/[^.!?]+[.!?]*/g) ?? []).map((sentence) => sentence.trim()).filter(Boolean);
  let clock = 0;
  const segments = sentences.map((sentence) => {
    const words = sentence.split(/\s+/).map((word) => {
      const timed = { text: word, startMs: clock, endMs: clock + WORD_MS };
      clock += WORD_MS;
      return timed;
    });
    clock += GAP_MS;
    return { text: sentence, startMs: words[0].startMs, endMs: words.at(-1).endMs, words };
  });
  return { segments, durationMs: Math.max(clock - GAP_MS, 0), language };
}

/** A rule's transcript in one shape. Plain text gets even word timings; { segments | words, durationMs?, language? }
 *  gives its own, in milliseconds. */
function transcriptOf(given) {
  if (typeof given === "string") return spoken(given);
  const language = given?.language ?? "en";
  const word = (item) => ({ text: String(item.text ?? item.word ?? ""), startMs: Number(item.startMs), endMs: Number(item.endMs) });
  let segments;
  if (Array.isArray(given?.segments)) {
    segments = given.segments.map((segment) => ({ text: String(segment.text ?? ""), startMs: Number(segment.startMs), endMs: Number(segment.endMs), words: (segment.words ?? []).map(word) }));
  } else if (Array.isArray(given?.words) && given.words.length) {
    const words = given.words.map(word);
    segments = [{ text: given.text ?? words.map((item) => item.text).join(" "), startMs: words[0].startMs, endMs: words.at(-1).endMs, words }];
  } else {
    const made = spoken(given?.text ?? "", language);
    return given?.durationMs == null ? made : { ...made, durationMs: Number(given.durationMs) };
  }
  const end = Math.max(0, ...segments.map((segment) => segment.endMs));
  return { segments, durationMs: Number(given.durationMs ?? end), language };
}

function whisper(transcript, language) {
  return {
    task: "transcribe",
    language: language ?? transcript.language,
    duration: seconds(transcript.durationMs),
    text: transcript.segments.map((segment) => segment.text).join(" "),
    words: transcript.segments.flatMap((segment) => segment.words.map((word) => ({ word: bare(word.text), start: seconds(word.startMs), end: seconds(word.endMs) }))),
    segments: transcript.segments.map((segment, id) => ({ id, seek: 0, start: seconds(segment.startMs), end: seconds(segment.endMs), text: segment.text })),
  };
}

function deepgram(transcript, model, id) {
  const words = (segment) =>
    segment.words.map((word) => ({ word: bare(word.text).toLowerCase(), start: seconds(word.startMs), end: seconds(word.endMs), confidence: 0.99, punctuated_word: word.text }));
  return {
    metadata: { request_id: id, duration: seconds(transcript.durationMs), channels: 1, models: [model ?? "stand-in"] },
    results: {
      channels: [{ alternatives: [{ transcript: transcript.segments.map((segment) => segment.text).join(" "), confidence: 0.99, words: transcript.segments.flatMap(words) }] }],
      utterances: transcript.segments.map((segment, index) => ({ id: `${id}-${index}`, channel: 0, start: seconds(segment.startMs), end: seconds(segment.endMs), confidence: 0.99, transcript: segment.text, words: words(segment) })),
    },
  };
}

/** A quarter of a second of silence as MP3: ten MPEG-1 Layer III frames (128 kbps, 44.1 kHz, mono) with nothing in them. */
function silence() {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0xc0]);
  return Buffer.concat(Array.from({ length: 10 }, () => frame));
}

// ----- answers in each provider's shape ----------------------------------------------------------------------------

function textAnswer(provider, id, asked, text, { truncated = false, refusal = false } = {}) {
  const input = tokens(asked.system + asked.prompt);
  const output = tokens(text);
  if (provider === "openai" || provider === "xai") {
    return {
      id,
      object: "response",
      model: asked.model,
      status: truncated ? "incomplete" : "completed",
      incomplete_details: truncated ? { reason: "max_output_tokens" } : null,
      output: [{ type: "message", role: "assistant", content: [refusal ? { type: "refusal", refusal: "I can't help with that." } : { type: "output_text", text }] }],
      usage: { input_tokens: input, output_tokens: output, total_tokens: input + output },
    };
  }
  if (provider === "groq") {
    return {
      id,
      object: "chat.completion",
      model: asked.model,
      choices: [{ index: 0, message: { role: "assistant", content: refusal ? "I can't help with that." : text }, finish_reason: truncated ? "length" : "stop" }],
      usage: { prompt_tokens: input, completion_tokens: output, total_tokens: input + output },
    };
  }
  if (provider === "anthropic") {
    return {
      id,
      type: "message",
      role: "assistant",
      model: asked.model,
      content: refusal ? [] : [{ type: "text", text }],
      stop_reason: refusal ? "refusal" : truncated ? "max_tokens" : "end_turn",
      stop_details: refusal ? { type: "refusal", category: "other" } : null,
      usage: { input_tokens: input, output_tokens: output },
    };
  }
  return {
    id,
    model: asked.model,
    status: truncated ? "incomplete" : "completed",
    steps: [{ type: "model_output", content: [{ type: "text", text: refusal ? "" : text }] }],
    usage: { total_input_tokens: input, total_output_tokens: output, total_thought_tokens: 0, total_tokens: input + output },
  };
}

/** An error in the provider's envelope: its code, and a message the router never reads. */
function problem(provider, code) {
  const message = "A stand-in error. The router reads the status and the code, never this.";
  if (provider === "anthropic") {
    const spend = code === "enforced_spend_limit_reached"; // Anthropic's spend cap: a 429 whose details name it
    return { type: "error", error: { type: spend ? "rate_limit_error" : code, message, ...(spend ? { details: { error_code: code } } : {}) } };
  }
  if (provider === "deepgram") return { err_code: code, err_msg: message };
  if (provider === "elevenlabs") return { detail: { status: code, message } };
  if (provider === "gemini") return { error: { status: code, message } };
  return { error: { message, type: code, code } };
}

function codeFor(provider, status) {
  const known = PROVIDERS[provider];
  if (status === 401 || status === 403) return known.auth;
  if (status === 402) return known.pay;
  if (status === 429) return known.rate;
  return status >= 500 ? known.down : "invalid_request_error";
}

// ----- rules -------------------------------------------------------------------------------------------------------

/** The kind of request a rule answers when it doesn't say: its content does. A status, a delay or a raw body fits
 *  whatever comes, a connection test included. */
function kindFor(rule) {
  if (rule.kind) return rule.kind;
  if ("transcript" in rule) return "transcription";
  if ("audioBase64" in rule) return "speech";
  return ["json", "text", "truncated", "refusal"].some((name) => name in rule) ? "text" : null;
}

function fits(rule, request) {
  if (rule.left === 0) return false;
  if (rule.provider && rule.provider !== request.provider) return false;
  const kind = kindFor(rule);
  if (kind && kind !== request.kind) return false;
  return !rule.match || request.haystack.includes(rule.match);
}

/** The first rule that fits, with its place in the list, or nothing. Using a rule with `times` uses one of them. */
function pick(request) {
  const index = rules.findIndex((rule) => fits(rule, request));
  if (index === -1) return { rule: {}, index: null };
  if (rules[index].left !== null) rules[index].left -= 1;
  return { rule: rules[index], index };
}

function wrongRule(rule) {
  if (!rule || typeof rule !== "object" || Array.isArray(rule)) return "A rule is an object.";
  const unknown = Object.keys(rule).filter((name) => !RULE_FIELDS.includes(name));
  if (unknown.length) return `A rule has no ${unknown.join(", ")}. It may have: ${RULE_FIELDS.join(", ")}.`;
  if (rule.provider != null && !Object.hasOwn(PROVIDERS, rule.provider)) return `provider is one of: ${Object.keys(PROVIDERS).join(", ")}.`;
  if (rule.kind != null && !KINDS.includes(rule.kind)) return `kind is one of: ${KINDS.join(", ")}.`;
  if (rule.match != null && typeof rule.match !== "string") return "match is text.";
  if (rule.times != null && !(Number.isInteger(rule.times) && rule.times >= 1)) return "times is a whole number, 1 or more.";
  if (rule.status != null && !(Number.isInteger(rule.status) && rule.status >= 200 && rule.status <= 599)) return "status is an HTTP status from 200 to 599.";
  if (rule.delayMs != null && !(typeof rule.delayMs === "number" && rule.delayMs >= 0)) return "delayMs is a number of milliseconds.";
  return null;
}

// ----- the server --------------------------------------------------------------------------------------------------

async function provide(req, res, provider, kind, url) {
  const known = PROVIDERS[provider];
  const body = req.method === "POST" ? await bytes(req) : Buffer.alloc(0);
  const key = known.sent(req.headers);
  const id = `standin-${++serial}`;
  const entry = {
    n: serial,
    at: new Date().toISOString(),
    provider,
    kind,
    method: req.method,
    path: url.pathname + url.search,
    model: null,
    authorized: Boolean(key) && (!known.key || key === known.key),
    bytes: body.length,
    status: null, // what was answered; still null while a delayed answer is on its way
    rule: null, // the place in the list of the rule that answered, or null for the default
    closed: false, // the backend hung up before the answer (its timeout)
  };
  let haystack = url.pathname + url.search;
  let asked = null;
  if (kind === "text") {
    asked = textRequest(provider, parsed(body) ?? {});
    Object.assign(entry, asked);
    haystack += `\n${body.toString("utf-8")}\n${asked.system}\n${asked.prompt}`;
  } else if (kind === "transcription" && provider === "groq") {
    const form = multipart(body, req.headers["content-type"]);
    Object.assign(entry, { model: form.fields.model?.[0] ?? null, language: form.fields.language?.[0] ?? null, audioBytes: form.file?.bytes ?? 0, contentType: form.file?.contentType ?? null, options: form.fields });
    haystack += `\n${JSON.stringify(form.fields)}`;
  } else if (kind === "transcription") {
    const options = Object.fromEntries(url.searchParams);
    Object.assign(entry, { model: options.model ?? null, language: options.language ?? null, audioBytes: body.length, contentType: req.headers["content-type"] ?? null, options });
  } else if (kind === "speech") {
    const sent = parsed(body) ?? {};
    Object.assign(entry, { model: sent.model_id ?? null, text: flat(sent.text), voice: decodeURIComponent(url.pathname.split("/").at(-1)), outputFormat: url.searchParams.get("output_format") });
    haystack += `\n${body.toString("utf-8")}\n${entry.text}`;
  }
  log.push(entry);
  if (log.length > KEPT) log = log.slice(-KEPT);
  res.on("close", () => {
    if (!res.writableFinished) entry.closed = true;
  });

  // A request without the right key is refused before any rule sees it.
  if (!entry.authorized) {
    entry.status = 401;
    return send(res, 401, problem(provider, known.auth));
  }
  const { rule, index } = pick({ provider, kind, haystack });
  entry.rule = index;
  if (rule.delayMs) await new Promise((resolve) => setTimeout(resolve, rule.delayMs));
  if (entry.closed) return undefined;
  const status = rule.status ?? 200;
  entry.status = status;
  if ("raw" in rule) {
    res.writeHead(status, { "content-type": rule.contentType ?? "application/json" });
    return res.end(typeof rule.raw === "string" ? rule.raw : JSON.stringify(rule.raw));
  }
  if (status >= 400) {
    const headers = rule.retryAfter == null ? {} : { "retry-after": String(rule.retryAfter) };
    return send(res, status, problem(provider, rule.code ?? codeFor(provider, status)), headers);
  }
  if (kind === "connection") return send(res, status, provider === "deepgram" ? { projects: [] } : { object: "list", data: [] });
  if (kind === "text") {
    const text = "text" in rule ? String(rule.text) : JSON.stringify("json" in rule ? rule.json : asked.schema ? minimal(asked.schema) : {});
    return send(res, status, textAnswer(provider, id, asked, rule.truncated ? text.slice(0, Math.ceil(text.length / 2)) : text, rule));
  }
  if (kind === "transcription") {
    const transcript = transcriptOf(rule.transcript ?? DEFAULT_TRANSCRIPT);
    return send(res, status, provider === "groq" ? whisper(transcript, entry.language) : deepgram(transcript, entry.model, id));
  }
  const audio = rule.audioBase64 ? Buffer.from(rule.audioBase64, "base64") : silence();
  res.writeHead(status, { "content-type": rule.contentType ?? "audio/mpeg", "content-length": audio.length });
  return res.end(audio);
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, BASE);
    const path = url.pathname;
    if (path === "/health") return send(res, 200, { status: "ok" });

    // The control API, for journeys.
    if (path === "/__reset" && req.method === "POST") {
      [rules, log] = [[], []];
      return send(res, 200, { ok: true });
    }
    if (path === "/__rules" && req.method === "POST") {
      const body = parsed(await bytes(req));
      const given = Array.isArray(body) ? body : body?.rules;
      if (!Array.isArray(given)) return send(res, 400, { error: 'Send { "rules": [ ... ] }.' });
      for (const [index, rule] of given.entries()) {
        const wrong = wrongRule(rule);
        if (wrong) return send(res, 400, { error: `Rule ${index}: ${wrong}` });
      }
      rules = given.map((rule) => ({ ...rule, left: rule.times ?? null }));
      return send(res, 200, { rules: rules.length });
    }
    if (path === "/__rules" && req.method === "GET") return send(res, 200, rules);
    if (path === "/__requests" && req.method === "GET") {
      const wanted = (entry) => ["provider", "kind"].every((name) => !url.searchParams.get(name) || entry[name] === url.searchParams.get(name));
      return send(res, 200, log.filter(wanted));
    }

    const [, provider, ...rest] = path.split("/");
    const kind = Object.hasOwn(PROVIDERS, provider) ? kindOf(provider, req.method, `/${rest.join("/")}`) : null;
    if (!kind) return send(res, 404, { error: { type: "not_found", code: "not_found", message: `${req.method} ${path}` } });
    return await provide(req, res, provider, kind, url);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) send(res, 500, { error: { type: "stand_in_failure", code: "stand_in_failure", message: String(error) } });
    return undefined;
  }
}).listen(PORT, () => console.log(`fake AI providers on ${BASE}`));
