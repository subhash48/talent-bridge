"use client";

import { FlaskConical, ListChecks, PlugZap, RefreshCw, Route, Server, TriangleAlert, Wallet } from "lucide-react";
import { useCallback, useEffect, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { CATALOG, CATEGORIES, formatNumber, planByCode } from "@/lib/billing/catalog";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getAIStatus, simulateAIRoute, testAIProvider } from "@/services/admin-ai";
import { errorMessage } from "@/services/api";
import type {
  AIAnsweredBy,
  AIBudget,
  AIConnectionTest,
  AIModel,
  AIProvider,
  AIProviderState,
  AIRouteEstimate,
  AISimulation,
  AISimulationInput,
  AIStatus,
} from "@/types/ai-router";

const STATES: Record<AIProviderState, { label: string; tone: string }> = {
  configured: { label: "Configured", tone: "bg-success/[0.08] text-success ring-success/20" },
  missing: { label: "Missing", tone: "bg-ink/[0.05] text-charcoal ring-ink/10" },
  disabled: { label: "Disabled", tone: "bg-caution/[0.1] text-caution ring-caution/20" },
};
const MODEL_STATES: Record<AIModel["state"], string> = {
  enabled: "Enabled",
  disabled: "Disabled",
  pinned_only: "Only when AI_PROVIDER names its provider",
};
const PAYERS: Record<string, string> = { platform: "Hirvello", account: "The account's AI credits" };
const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((item) => [item.value, item.label]));
const NEUTRAL = "bg-ink/[0.05] text-charcoal ring-ink/10";
const CAUTION = "bg-caution/[0.1] text-caution ring-caution/20";
// What answers in place of a provider outside production. Never shown as the provider's own result.
const NOT_LIVE: Record<Exclude<AIAnsweredBy, "live">, { badge: string; answered: string }> = {
  "stand-in": { badge: "Stand-in, not the real provider", answered: "A stand-in answered." },
  fixture: { badge: "Test fixture, not the real provider", answered: "A test fixture answered." },
};

// Below sm a table's columns don't fit a phone: its rows become stacked blocks, the header row goes, and a cell
// that needs it names its own column (data-label).
const TABLE = {
  table: "block w-full text-left text-sm sm:table",
  head: "hidden text-xs text-stone sm:table-header-group",
  body: "block divide-y divide-border/70 align-top sm:table-row-group",
  row: "block py-2 sm:table-row sm:py-0",
  cell: "block sm:table-cell sm:py-2 sm:pr-3",
  figure: "mr-4 inline-block sm:mr-0 sm:table-cell sm:py-2 sm:pr-3",
  label: "before:mr-1.5 before:text-xs before:text-stone before:content-[attr(data-label)] sm:before:content-none",
};

/** "structured_extraction" as "Structured extraction". */
function words(value: string): string {
  const text = value.replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function planName(code: string): string {
  const plan = planByCode(code);
  return plan ? `${CATEGORY_LABEL[plan.category] ?? plan.category} ${plan.name}` : code;
}

function plansLine(codes: string[]): string {
  if (codes.length === 0) return "No plan";
  if (codes.length === CATALOG.plans.length) return "Every plan";
  return codes.map(planName).join(", ");
}

/** What a task needs sizing by: a recording's length, the characters to speak, or text in and out. */
function sizing(task: string): "audio" | "speech" | "text" {
  if (task === "transcription") return "audio";
  return task === "speech_output" ? "speech" : "text";
}

function Badge({ tone, className, ...props }: { tone: string } & ComponentProps<"span">) {
  return <span className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium ring-1 ring-inset", tone, className)} {...props} />;
}

function Section({ title, icon, children, action, ...props }: { title: string; icon: ReactNode; action?: ReactNode } & ComponentProps<"div">) {
  return (
    <Card className="flex flex-col gap-4" {...props}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          {icon}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-mist/60 px-4 py-3">
      <dt className="text-xs text-stone">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums text-ink">{value}</dd>
      {hint && <dd className="text-xs text-stone">{hint}</dd>}
    </div>
  );
}

function Setting({ children }: { children: ReactNode }) {
  return <code className="rounded-md bg-ink/[0.05] px-1.5 py-0.5 font-mono text-xs break-all text-ink">{children}</code>;
}

/**
 * The model router's status and its dry run (backend/app/api/admin_ai.py). Everything shown is what the backend
 * reports about its own settings: a key appears only as the name of the setting that holds it and "set" or "not
 * set". Loading the page sends nothing to any provider; "Test connection" sends one request that costs nothing, and
 * only when it is pressed; the simulator sends nothing at all.
 */
export function AdminAI() {
  const [status, setStatus] = useState<AIStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const reload = useCallback(() => {
    setLoading(true);
    setRefresh((count) => count + 1);
  }, []);

  useEffect(() => {
    let live = true;
    getAIStatus()
      .then((data) => {
        if (!live) return;
        setStatus(data);
        setError(null);
      })
      .catch((cause: unknown) => live && setError(errorMessage(cause)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [refresh]);

  const labels: Record<string, string> = { fixture: "Local fixture provider" };
  for (const provider of status?.providers ?? []) labels[provider.provider] = provider.label;

  return (
    <div className="flex flex-col gap-6" data-testid="admin-ai">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] leading-tight font-normal tracking-[-0.03em] text-ink">AI providers</h1>
          <p className="mt-1 max-w-[72ch] text-sm text-stone">
            Which providers are set up, what each AI task would do right now, and a dry run of the routing decision. Keys live only in the
            backend&apos;s environment: this page shows the name of each setting and whether it is set, never a value.
          </p>
        </div>
        <Button size="sm" variant="secondary" loading={loading} onClick={reload}>
          {!loading && <RefreshCw aria-hidden />} Refresh
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {!status ? (
        <Card className="p-6 text-sm text-stone">{error ? "The status couldn't be loaded." : "Loading…"}</Card>
      ) : (
        <>
          <Warnings warnings={status.warnings} />
          <Routing status={status} labels={labels} />
          <Budgets budgets={status.budgets} periodStart={status.periodStart} ledgerReady={status.ledgerReady} />
          <section aria-labelledby="ai-providers-title" className="flex flex-col gap-3">
            <h2 id="ai-providers-title" className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Server aria-hidden className="size-4" />
              Providers
            </h2>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" data-testid="ai-providers">
              {status.providers.map((provider) => (
                <ProviderCard key={provider.provider} provider={provider} onTested={reload} />
              ))}
            </div>
          </section>
          <Tasks status={status} labels={labels} />
          <Simulator status={status} labels={labels} />
        </>
      )}
    </div>
  );
}

function Warnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="rounded-[14px] bg-caution/[0.08] p-4 text-sm text-ink ring-1 ring-caution/20" data-testid="ai-warnings">
      <h2 className="flex items-center gap-2 font-medium">
        <TriangleAlert aria-hidden className="size-4 text-caution" /> Worth knowing
      </h2>
      <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-charcoal">
        {warnings.map((warning) => (
          <li key={warning}>{warning}</li>
        ))}
      </ul>
    </div>
  );
}

function Routing({ status, labels }: { status: AIStatus; labels: Record<string, string> }) {
  const approved = status.candidateDataProviders.map((name) => labels[name] ?? name);
  return (
    <Section title="How requests are routed" icon={<Route aria-hidden className="size-4" />} data-testid="ai-routing">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Setting>AI_PROVIDER={status.aiProvider}</Setting>
        <Badge tone={NEUTRAL} data-testid="ai-environment">
          {status.production ? "Production" : "Not production"}
        </Badge>
        {status.fixtureProvider && <Badge tone={CAUTION}>Local fixture provider on</Badge>}
        {status.assumedQuality !== null && <Badge tone={CAUTION}>Test setting: quality assumed {status.assumedQuality}</Badge>}
      </div>
      <p className="text-sm text-charcoal" data-testid="ai-provider-meaning">
        {status.aiProviderMeaning}
      </p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        <dt className="text-stone">Approved for candidate data</dt>
        <dd className="text-ink" data-testid="ai-approved">
          {approved.length ? approved.join(", ") : "No provider"}
        </dd>
        <dt className="text-stone">Model registry</dt>
        <dd className="text-ink">
          Version {status.registryVersion} · quality fixtures {status.evaluationVersion}
        </dd>
        <dt className="text-stone">Usage ledger</dt>
        <dd className="text-ink">{status.ledgerReady ? "Ready" : "Not in this database (migration 031)"}</dd>
      </dl>
      <p className="text-xs text-stone">
        A request never chooses its own provider, model, plan or price: the backend works them out from the signed-in account, and
        applicant evidence is routed the same way whatever plan the employer is on.
      </p>
    </Section>
  );
}

function Budgets({ budgets, periodStart, ledgerReady }: { budgets: AIBudget[]; periodStart: string; ledgerReady: boolean }) {
  return (
    <Section title={`Budgets for the month from ${formatDate(`${periodStart}T12:00:00Z`)}`} icon={<Wallet aria-hidden className="size-4" />} data-testid="ai-budgets">
      <p className="text-xs text-stone">
        What Hirvello pays providers, in US dollars. Not a customer&apos;s price, and nothing here charges anyone. A request is held at its
        worst-case cost before it is sent and settled at what it used.
      </p>
      <div className="flex flex-col gap-4">
        {budgets.map((budget) => (
          <div key={budget.scope} data-testid={`ai-budget-${budget.scope}`}>
            <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
              {budget.label} <Setting>{budget.setting}</Setting>
            </h3>
            {budget.configured && budget.limit && budget.spent && budget.held && budget.remaining ? (
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Metric label="Limit" value={budget.limit.display} />
                <Metric label="Spent" value={budget.spent.display} />
                <Metric label="Held for requests in flight" value={budget.held.display} />
                <Metric label="Left" value={budget.remaining.display} />
              </dl>
            ) : (
              <p className="text-sm text-charcoal">
                {budget.scope === "platform"
                  ? "Not set. Until it is, nothing Hirvello pays for is sent to a provider."
                  : "Not set. Requests that an account's credits pay for are not capped in dollars."}
              </p>
            )}
          </div>
        ))}
      </div>
      {!ledgerReady && <p className="text-sm text-danger">The usage ledger isn&apos;t in this database, so these figures can&apos;t be read.</p>}
    </Section>
  );
}

function ProviderCard({ provider, onTested }: { provider: AIProvider; onTested: () => void }) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<AIConnectionTest | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  async function test() {
    setTesting(true);
    setFailure(null);
    try {
      setResult(await testAIProvider(provider.provider));
      onTested();
    } catch (cause) {
      setFailure(errorMessage(cause));
    } finally {
      setTesting(false);
    }
  }

  const state = STATES[provider.state];
  const keySet = !provider.missingSettings.includes(provider.keySetting);
  const alsoMissing = provider.missingSettings.filter((name) => name !== provider.keySetting);
  const last =
    result ??
    (provider.lastTestAt
      ? { ok: provider.lastTestOk === true, detail: provider.lastTestDetail ?? "", source: provider.answersFrom, testedAt: provider.lastTestAt }
      : null);
  const standIn = provider.answersFrom === "live" ? null : NOT_LIVE[provider.answersFrom];
  // A test that something else answered is never "Works.": it says nothing about the provider.
  const answeredBy = last && last.source !== "live" ? NOT_LIVE[last.source] : null;

  return (
    <Card className="flex flex-col gap-4" data-testid={`ai-provider-${provider.provider}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-ink">{provider.label}</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {standIn && (
            <Badge tone={CAUTION} data-testid="provider-source">
              {standIn.badge}
            </Badge>
          )}
          <Badge tone={state.tone} data-testid="provider-state">
            {state.label}
          </Badge>
        </div>
      </div>
      <p className="text-sm text-charcoal" data-testid="provider-detail">
        {provider.detail}
      </p>
      <ul className="flex flex-wrap gap-1.5" aria-label="What it does">
        {provider.capabilities.map((capability) => (
          <li key={capability}>
            <Badge tone={NEUTRAL}>{capability}</Badge>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)]">
        <dt className="text-stone">Key</dt>
        <dd className="text-ink" data-testid="provider-key">
          <Setting>{provider.keySetting}</Setting> {keySet ? "is set" : "is not set"}
          {alsoMissing.length > 0 && <span className="block text-stone">Also needed: {alsoMissing.join(", ")}</span>}
        </dd>
        <dt className="text-stone">Candidate data</dt>
        <dd className="text-ink">{provider.candidateDataApproved ? "Approved" : "Not approved: it receives none"}</dd>
        <dt className="text-stone">This month</dt>
        <dd className="tabular-nums text-ink" data-testid="provider-usage">
          {formatNumber(provider.requestsThisMonth)} request{provider.requestsThisMonth === 1 ? "" : "s"} · {provider.costThisMonth.display}
        </dd>
        <dt className="text-stone">Last answer</dt>
        <dd className="text-ink">{provider.lastOkAt ? formatDateTime(provider.lastOkAt) : "None recorded"}</dd>
        <dt className="text-stone">Last error</dt>
        <dd className="text-ink" data-testid="provider-error">
          {provider.lastErrorAt ? (
            <>
              {provider.lastError ?? provider.lastErrorCode ?? "An error"}
              <span className="block text-stone">
                {formatDateTime(provider.lastErrorAt)}
                {provider.consecutiveFailures > 1 && ` · ${provider.consecutiveFailures} in a row`}
              </span>
            </>
          ) : (
            "None recorded"
          )}
        </dd>
        {provider.paused && (
          <>
            <dt className="text-stone">Paused</dt>
            <dd className="text-caution">{provider.paused}</dd>
          </>
        )}
      </dl>
      <p className="text-xs text-stone">
        {provider.dataHandling}{" "}
        <a href={provider.dataSource} target="_blank" rel="noreferrer" className="font-medium text-brand-ink underline underline-offset-2 hover:text-ink">
          {provider.label}&apos;s data policy
        </a>
      </p>
      <div className="flex flex-col gap-2 border-t border-border/70 pt-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="secondary" loading={testing} onClick={() => void test()} data-testid="test-connection">
            {!testing && <PlugZap aria-hidden />} Test connection
          </Button>
          <span className="text-xs text-stone">
            One request that costs nothing ({provider.connectionTest}), with the backend&apos;s key. Keys are made in{" "}
            <a href={provider.consoleUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-ink underline underline-offset-2 hover:text-ink">
              {provider.label}&apos;s console
            </a>
            .
          </span>
        </div>
        <p role="status" className="text-sm" data-testid="test-result">
          {failure ? (
            <span className="text-danger">{failure}</span>
          ) : last ? (
            <>
              <span className={cn("font-medium", !last.ok ? "text-danger" : answeredBy ? "text-caution" : "text-success")} data-testid="test-verdict">
                {!last.ok ? "Failed." : answeredBy ? answeredBy.answered : "Works."}
              </span>{" "}
              <span className="text-charcoal">{last.detail}</span> <span className="text-stone">({formatDateTime(last.testedAt)})</span>
            </>
          ) : (
            <span className="text-stone">Not tested yet.</span>
          )}
        </p>
      </div>
      <details className="rounded-[12px] bg-mist/60 ring-1 ring-border/70">
        <summary className="cursor-pointer rounded-[12px] px-3.5 py-2.5 text-sm font-medium text-ink">
          Models ({provider.models.length})
        </summary>
        <div className="px-3.5 pb-1">
          <Models models={provider.models} />
        </div>
      </details>
    </Card>
  );
}

/** A provider's models, one under the other: each reads in full at any width, a phone's included. */
function Models({ models }: { models: AIModel[] }) {
  return (
    <ul className="flex flex-col divide-y divide-border/70 text-sm" data-testid="provider-models">
      {models.map((model) => (
        <li key={model.model} data-model={model.model} className="flex flex-col gap-2 py-3">
          <div>
            <span className="font-mono text-xs break-all text-ink">{model.model}</span>
            <span className="block text-xs text-stone">
              {words(model.modelClass)} · {model.tasks.map(words).join(", ")}
            </span>
            {!model.candidateData && <span className="block text-xs text-caution">Never candidate data. {model.dataNote}</span>}
          </div>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)]">
            <dt className="text-stone">List price (USD)</dt>
            <dd className="text-charcoal">
              {model.prices.map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
              <span className="block text-xs text-stone">
                <a href={model.source} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
                  Source
                </a>
                , read {model.checked}
              </span>
            </dd>
            <dt className="text-stone">Plans allowed</dt>
            <dd className="text-charcoal">
              {plansLine(model.allowedPlans)}
              {model.modelClass === "advanced" && model.candidateData && (
                <span className="block text-xs text-stone">Applicant evidence can fall back to it, whatever the plan.</span>
              )}
            </dd>
            <dt className="text-stone">Measured quality</dt>
            <dd className="text-charcoal">
              {model.quality.length === 0
                ? "Not measured"
                : model.quality.map((quality) => (
                    <span key={quality.task} className="block">
                      {words(quality.task)}: {quality.score.toFixed(2)} ({quality.source}
                      {quality.meetsFloor ? "" : `, below the ${quality.floor.toFixed(2)} it needs`})
                    </span>
                  ))}
            </dd>
            <dt className="text-stone">In the router</dt>
            <dd className="text-charcoal">
              {MODEL_STATES[model.state]}
              {model.reason && <span className="block text-xs text-stone">{model.reason}</span>}
            </dd>
          </dl>
        </li>
      ))}
    </ul>
  );
}

/** "openai:gpt-6-luna" as "OpenAI: gpt-6-luna". */
function routeName(chosen: string, labels: Record<string, string>): string {
  const at = chosen.indexOf(":");
  if (at < 0) return chosen;
  const provider = chosen.slice(0, at);
  return `${labels[provider] ?? provider}: ${chosen.slice(at + 1)}`;
}

function Tasks({ status, labels }: { status: AIStatus; labels: Record<string, string> }) {
  return (
    <Section title="What each task would do now" icon={<ListChecks aria-hidden className="size-4" />}>
      <p className="text-xs text-stone">
        A typical request for each task, decided as a real one would be. When nothing can be sent, people carry on by hand: an applicant
        types their answers, a recruiter reviews without suggestions.
      </p>
      <div className="overflow-x-auto">
        <table className={TABLE.table} data-testid="ai-tasks">
          <thead className={TABLE.head}>
            <tr>
              <th className="py-2 pr-3 font-medium">Feature</th>
              <th className="py-2 pr-3 font-medium">Task</th>
              <th className="py-2 pr-3 font-medium">Paid by</th>
              <th className="py-2 font-medium">Right now</th>
            </tr>
          </thead>
          <tbody className={TABLE.body}>
            {status.tasks.map((row) => (
              <tr
                key={`${row.feature}-${row.task}`}
                data-feature={row.feature}
                data-available={row.available}
                className={TABLE.row}
              >
                <td className={cn(TABLE.cell, "font-mono text-xs text-ink")}>{row.feature}</td>
                <td data-label="Task" className={cn(TABLE.cell, TABLE.label, "text-charcoal")}>
                  {words(row.task)}
                </td>
                <td data-label="Paid by" className={cn(TABLE.cell, TABLE.label, "text-charcoal")}>
                  {PAYERS[row.payer] ?? row.payer}
                </td>
                <td data-label="Right now" className={cn(TABLE.cell, TABLE.label, "text-charcoal")}>
                  {row.available && row.chosen ? (
                    <span className="text-ink">{routeName(row.chosen, labels)}</span>
                  ) : (
                    <>
                      <span className="font-medium text-ink">Nothing is sent.</span> {row.reason}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function Simulator({ status, labels }: { status: AIStatus; labels: Record<string, string> }) {
  const features = [...new Set(status.tasks.map((row) => row.feature))];
  const [feature, setFeature] = useState(features[0] ?? "");
  const [task, setTask] = useState("");
  const [inputCharacters, setInputCharacters] = useState("4000");
  const [maxOutputTokens, setMaxOutputTokens] = useState("");
  const [audioSeconds, setAudioSeconds] = useState("60");
  const [characters, setCharacters] = useState("200");
  const [candidateData, setCandidateData] = useState(true);
  const [asPlan, setAsPlan] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AISimulation | null>(null);

  const rows = status.tasks.filter((row) => row.feature === feature);
  const current = rows.some((row) => row.task === task) ? task : (rows[0]?.task ?? "");
  const kind = sizing(current);
  const accountPays = rows[0]?.payer === "account";

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input: AISimulationInput = { feature, task: current, candidateData };
    if (accountPays && asPlan) input.asPlan = asPlan;
    if (kind === "audio") input.audioSeconds = Number(audioSeconds);
    else if (kind === "speech") input.characters = Number(characters);
    else {
      input.inputCharacters = Number(inputCharacters);
      if (maxOutputTokens) input.maxOutputTokens = Number(maxOutputTokens);
    }
    setRunning(true);
    setError(null);
    try {
      setResult(await simulateAIRoute(input));
    } catch (cause) {
      setResult(null);
      setError(errorMessage(cause));
    } finally {
      setRunning(false);
    }
  }

  return (
    <Section title="Route simulator" icon={<FlaskConical aria-hidden className="size-4" />} data-testid="ai-simulator">
      <p className="text-xs text-stone">
        A dry run with a made-up request: sizes only, no content. Nothing is sent to a provider, held in a budget or recorded.
      </p>
      <form onSubmit={run} className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Feature" htmlFor="sim-feature">
          <Select
            id="sim-feature"
            value={feature}
            onChange={(event) => {
              setFeature(event.target.value);
              setTask("");
            }}
          >
            {features.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Task" htmlFor="sim-task">
          <Select id="sim-task" value={current} onChange={(event) => setTask(event.target.value)} disabled={rows.length < 2}>
            {rows.map((row) => (
              <option key={row.task} value={row.task}>
                {words(row.task)}
              </option>
            ))}
          </Select>
        </Field>
        {kind === "text" && (
          <>
            <Field label="Input size (characters)" htmlFor="sim-input">
              <Input id="sim-input" type="number" inputMode="numeric" min={0} max={2000000} step={1} required value={inputCharacters} onChange={(event) => setInputCharacters(event.target.value)} />
            </Field>
            <Field label="Output cap (tokens, optional)" htmlFor="sim-output">
              <Input id="sim-output" type="number" inputMode="numeric" min={1} max={8000} step={1} placeholder="The task's own cap" value={maxOutputTokens} onChange={(event) => setMaxOutputTokens(event.target.value)} />
            </Field>
          </>
        )}
        {kind === "audio" && (
          <Field label="Recording length (seconds)" htmlFor="sim-audio">
            <Input id="sim-audio" type="number" inputMode="decimal" min={1} max={14400} step="any" required value={audioSeconds} onChange={(event) => setAudioSeconds(event.target.value)} />
          </Field>
        )}
        {kind === "speech" && (
          <Field label="Characters to speak" htmlFor="sim-characters">
            <Input id="sim-characters" type="number" inputMode="numeric" min={1} max={10000} step={1} required value={characters} onChange={(event) => setCharacters(event.target.value)} />
          </Field>
        )}
        {accountPays && (
          <Field label="Plan to assume" htmlFor="sim-plan">
            <Select id="sim-plan" value={asPlan} onChange={(event) => setAsPlan(event.target.value)}>
              <option value="">No plan</option>
              {CATALOG.plans.map((plan) => (
                <option key={plan.code} value={plan.code}>
                  {planName(plan.code)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <label htmlFor="sim-candidate-data" className="flex min-h-10 items-center gap-2 text-sm text-ink">
          <input
            id="sim-candidate-data"
            type="checkbox"
            checked={candidateData}
            onChange={(event) => setCandidateData(event.target.checked)}
            className="size-4 shrink-0 accent-[var(--color-brand)]"
          />
          Carries candidate data
        </label>
        <div>
          <Button type="submit" loading={running} data-testid="run-simulation">
            Run dry run
          </Button>
        </div>
      </form>
      <div aria-live="polite" className="flex flex-col gap-4">
        {error && (
          <p className="text-sm text-danger" data-testid="simulation-error">
            {error}
          </p>
        )}
        {result && <SimulationResult result={result} labels={labels} />}
      </div>
    </Section>
  );
}

function Routes({ routes, labels }: { routes: AIRouteEstimate[]; labels: Record<string, string> }) {
  return (
    <div className="overflow-x-auto">
      <table className={TABLE.table}>
        <thead className={TABLE.head}>
          <tr>
            <th className="py-2 pr-3 font-medium">Provider</th>
            <th className="py-2 pr-3 font-medium">Model</th>
            <th className="py-2 pr-3 font-medium">Expected</th>
            <th className="py-2 pr-3 font-medium">Worst case</th>
            <th className="py-2 pr-3 font-medium">Held</th>
            <th className="py-2 font-medium">Quality</th>
          </tr>
        </thead>
        <tbody className={cn(TABLE.body, "tabular-nums")}>
          {routes.map((route) => (
            <tr key={`${route.provider}:${route.model}`} className={TABLE.row}>
              <td className={cn(TABLE.cell, "text-ink")}>{labels[route.provider] ?? route.provider}</td>
              <td className={cn(TABLE.cell, "font-mono text-xs break-all text-ink")}>{route.model}</td>
              <td data-label="Expected" className={cn(TABLE.figure, TABLE.label, "text-charcoal")}>
                {route.expected.display}
              </td>
              <td data-label="Worst case" className={cn(TABLE.figure, TABLE.label, "text-charcoal")}>
                {route.worstCase.display}
              </td>
              <td data-label="Held" className={cn(TABLE.figure, TABLE.label, "text-charcoal")}>
                {route.hold.display}
              </td>
              <td data-label="Quality" className={cn(TABLE.figure, TABLE.label, "text-charcoal")}>
                {route.quality === null ? "Not gated" : route.quality.toFixed(2)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SimulationResult({ result, labels }: { result: AISimulation; labels: Record<string, string> }) {
  const chosen = result.chosen;
  return (
    <div className="flex flex-col gap-4 border-t border-border/70 pt-4" data-testid="simulation-result" data-chosen={chosen ? `${chosen.provider}:${chosen.model}` : ""}>
      <div>
        <h3 className="text-base font-semibold text-ink" data-testid="simulation-outcome">
          {chosen ? `${labels[chosen.provider] ?? chosen.provider}: ${chosen.model}` : "Nothing would be sent"}
        </h3>
        <p className="mt-1 text-sm text-charcoal">
          {chosen
            ? `${words(result.task)} for ${result.feature}. A ${chosen.modelClass} model, expected to answer within ${formatNumber(chosen.latencyMs)} ms.`
            : result.reason}
        </p>
      </div>
      {chosen && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="simulation-cost">
          <Metric label="Expected cost" value={chosen.expected.display} />
          <Metric label="Worst case" value={chosen.worstCase.display} hint="One attempt" />
          <Metric label="Held before sending" value={chosen.hold.display} hint="Every attempt it may make" />
          <Metric label="Measured quality" value={chosen.quality === null ? "Not gated" : chosen.quality.toFixed(2)} />
        </dl>
      )}
      <p className="text-sm text-charcoal" data-testid="simulation-payer">
        {result.payerNote}
      </p>
      {result.fallbacks.length > 0 && (
        <div data-testid="simulation-fallbacks">
          <h4 className="mb-1 text-xs font-medium text-stone">{chosen ? "Then, in this order, if it fails" : "Would qualify"}</h4>
          <Routes routes={result.fallbacks} labels={labels} />
        </div>
      )}
      {result.excluded.length > 0 && (
        <div>
          <h4 className="mb-1 text-xs font-medium text-stone">Left out, and why</h4>
          <div className="overflow-x-auto">
            <table className={TABLE.table} data-testid="simulation-excluded">
              <thead className={TABLE.head}>
                <tr>
                  <th className="py-2 pr-3 font-medium">Provider</th>
                  <th className="py-2 pr-3 font-medium">Model</th>
                  <th className="py-2 font-medium">Why</th>
                </tr>
              </thead>
              <tbody className={TABLE.body}>
                {result.excluded.map((item) => (
                  <tr key={`${item.provider}:${item.model}`} data-code={item.code} className={TABLE.row}>
                    <td className={cn(TABLE.cell, "text-ink")}>{labels[item.provider] ?? item.provider}</td>
                    <td className={cn(TABLE.cell, "font-mono text-xs break-all text-ink")}>{item.model}</td>
                    <td className={cn(TABLE.cell, "text-charcoal")}>{item.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {result.budgets.some((budget) => budget.configured) && (
        <p className="text-sm text-charcoal">
          {result.budgets
            .filter((budget) => budget.configured && budget.remaining)
            .map((budget) => `${budget.setting}: ${budget.remaining?.display} left this month`)
            .join(" · ")}
        </p>
      )}
      <ul className="flex list-disc flex-col gap-1 pl-5 text-xs text-stone" data-testid="simulation-notes">
        {result.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </div>
  );
}
