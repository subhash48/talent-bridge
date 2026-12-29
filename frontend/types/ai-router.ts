// The model router's admin page (backend/app/schemas/ai_router.py), camelCased by lib/case. Nothing here can hold a
// provider's key: a key is only the name of the backend setting that holds it and whether it is set. Amounts are
// provider costs in millionths of a US dollar with a formatted copy, never a customer's price.

export type AIAmount = { micros: number; display: string };

export type AIProviderState = "configured" | "missing" | "disabled";

/**
 * What a request to a provider reaches: the provider itself, or, outside production, a stand-in at an address that
 * replaces it or a test's fixture. Only "live" says anything about the provider.
 */
export type AIAnsweredBy = "live" | "stand-in" | "fixture";

export type AIQuality = {
  task: string;
  score: number;
  /** live, stand-in or fixture: only "live" counts in production. */
  source: string;
  latencyMs: number | null;
  floor: number;
  meetsFloor: boolean;
};

export type AIModel = {
  model: string;
  kind: string;
  tasks: string[];
  modelClass: string;
  state: "enabled" | "disabled" | "pinned_only";
  reason: string;
  structuredOutput: string;
  contextTokens: number | null;
  maxOutputTokens: number | null;
  latencyTargetMs: number;
  candidateData: boolean;
  dataNote: string;
  prices: string[];
  source: string;
  checked: string;
  /** The plans whose own features may use the model. Applicant evidence ignores the plan altogether. */
  allowedPlans: string[];
  quality: AIQuality[];
};

export type AIProvider = {
  provider: string;
  label: string;
  state: AIProviderState;
  detail: string;
  /** The name of the backend's environment variable, never its value. */
  keySetting: string;
  missingSettings: string[];
  capabilities: string[];
  candidateDataApproved: boolean;
  dataHandling: string;
  dataSource: string;
  consoleUrl: string;
  connectionTest: string;
  answersFrom: AIAnsweredBy;
  paused: string | null;
  requestsThisMonth: number;
  costThisMonth: AIAmount;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  lastErrorCode: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestDetail: string | null;
  models: AIModel[];
};

export type AIBudget = {
  scope: string;
  label: string;
  setting: string;
  configured: boolean;
  limit: AIAmount | null;
  held: AIAmount | null;
  spent: AIAmount | null;
  remaining: AIAmount | null;
};

/** What a typical request for the task would do now. */
export type AITaskRoute = {
  task: string;
  feature: string;
  payer: string;
  available: boolean;
  chosen: string | null;
  reason: string;
};

export type AIStatus = {
  registryVersion: string;
  evaluationVersion: string;
  production: boolean;
  aiProvider: string;
  aiProviderMeaning: string;
  fixtureProvider: boolean;
  assumedQuality: number | null;
  ledgerReady: boolean;
  periodStart: string;
  candidateDataProviders: string[];
  budgets: AIBudget[];
  providers: AIProvider[];
  tasks: AITaskRoute[];
  warnings: string[];
};

export type AIConnectionTest = { provider: string; ok: boolean; detail: string; source: AIAnsweredBy; testedAt: string };

/**
 * A made-up request for the dry run: sizes only, no content. There is no provider, model or price to send: the API
 * refuses any field it doesn't know.
 */
export type AISimulationInput = {
  feature: string;
  task?: string;
  inputCharacters?: number;
  maxOutputTokens?: number;
  audioSeconds?: number;
  characters?: number;
  candidateData: boolean;
  /** Simulation only: the plan to assume for a feature an account pays for. */
  asPlan?: string;
};

export type AIRouteEstimate = {
  provider: string;
  model: string;
  modelClass: string;
  expected: AIAmount;
  /** One attempt. */
  worstCase: AIAmount;
  /** The worst case for every attempt the route may make: what is reserved. */
  hold: AIAmount;
  quality: number | null;
  latencyMs: number;
};

export type AIExcluded = { provider: string; model: string; code: string; reason: string };

export type AISimulation = {
  feature: string;
  task: string;
  path: "contract" | "existing";
  payer: string;
  payerNote: string;
  chosen: AIRouteEstimate | null;
  fallbacks: AIRouteEstimate[];
  excluded: AIExcluded[];
  code: string | null;
  reason: string;
  budgets: AIBudget[];
  notes: string[];
};
