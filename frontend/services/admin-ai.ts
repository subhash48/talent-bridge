import { camelize, snakeize } from "@/lib/case";
import { apiFetch } from "@/services/api";
import type { AIConnectionTest, AISimulation, AISimulationInput, AIStatus } from "@/types/ai-router";

/*
 * The model router's administration (backend/app/api/admin_ai.py, platform admins only). A provider's key never
 * leaves the backend: these calls carry the name of the setting that holds it and whether it is set, nothing more.
 * Which provider and model answer a request, and what it may cost, is decided on the server; nothing sent from a
 * browser can choose a provider, a model, a plan or a price for a real request.
 */

/** Every provider's state, the budgets, and what each task would do now. Sends nothing to any provider. */
export async function getAIStatus(): Promise<AIStatus> {
  return camelize(await apiFetch("/admin/ai/status"));
}

/** One request that costs nothing ("list models") with the backend's key: whether the key works, never the key. */
export async function testAIProvider(provider: string): Promise<AIConnectionTest> {
  return camelize(await apiFetch(`/admin/ai/providers/${encodeURIComponent(provider)}/test`, { method: "POST" }));
}

/** A dry run of the routing decision for a made-up request of this size: nothing is sent, held or recorded. */
export async function simulateAIRoute(input: AISimulationInput): Promise<AISimulation> {
  return camelize(await apiFetch("/admin/ai/simulate", { method: "POST", body: JSON.stringify(snakeize(input)) }));
}
