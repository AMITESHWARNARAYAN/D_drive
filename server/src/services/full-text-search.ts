import { isSemanticIndexable } from "./semantic-search.js";
import { config } from "../config.js";

function headers() {
  return { "Content-Type": "application/json", ...(config.ftsApiSecret ? { Authorization: `Bearer ${config.ftsApiSecret}` } : {}) };
}

export async function indexFullTextFile(params: { workspaceId: string; fileId: string; fileName: string; mimeType: string; content: Buffer | string }) {
  if (!config.ftsServiceUrl || !isSemanticIndexable(params.mimeType)) return;
  const content = typeof params.content === "string" ? params.content : params.content.toString("utf8");
  if (!content.trim() || Buffer.byteLength(content) > 10 * 1024 * 1024) return;
  const response = await fetch(`${config.ftsServiceUrl}/index`, { method: "POST", headers: headers(), body: JSON.stringify({ ...params, content }), signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`FTS indexing failed (${response.status})`);
}

export async function deindexFullTextFile(workspaceId: string, fileId: string) {
  if (!config.ftsServiceUrl) return;
  await fetch(`${config.ftsServiceUrl}/deindex`, { method: "POST", headers: headers(), body: JSON.stringify({ workspaceId, fileId }), signal: AbortSignal.timeout(10_000) });
}

export async function fullTextSearch(workspaceId: string, query: string, limit = 20) {
  if (!config.ftsServiceUrl) return [] as Array<{ fileId: string; score: number; snippet?: string }>;
  const response = await fetch(`${config.ftsServiceUrl}/search`, { method: "POST", headers: headers(), body: JSON.stringify({ workspaceId, query, limit }), signal: AbortSignal.timeout(15_000) });
  if (!response.ok) return [];
  const data = await response.json() as { results?: Array<{ fileId: string; score: number; snippet?: string }> };
  return data.results ?? [];
}
