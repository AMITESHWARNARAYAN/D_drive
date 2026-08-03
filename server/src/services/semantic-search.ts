import { config } from "../config.js";

const INDEXABLE_TYPES = new Set(["application/json", "application/xml", "application/javascript", "application/typescript"]);
const MAX_CONTENT_BYTES = 10 * 1024 * 1024;

function headers() {
  return {
    "Content-Type": "application/json",
    ...(config.qmdApiSecret ? { Authorization: `Bearer ${config.qmdApiSecret}` } : {}),
  };
}

export function isSemanticIndexable(mimeType: string) {
  return mimeType.startsWith("text/") || INDEXABLE_TYPES.has(mimeType);
}

export async function indexSemanticFile(params: { workspaceId: string; fileId: string; fileName: string; mimeType: string; content: Buffer | string }) {
  if (!config.qmdServiceUrl || !isSemanticIndexable(params.mimeType)) return;
  const content = typeof params.content === "string" ? params.content : params.content.toString("utf8");
  if (!content.trim() || Buffer.byteLength(content) > MAX_CONTENT_BYTES) return;
  const response = await fetch(`${config.qmdServiceUrl}/index`, { method: "POST", headers: headers(), body: JSON.stringify({ ...params, content }), signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`QMD indexing failed (${response.status})`);
}

export async function deindexSemanticFile(workspaceId: string, fileId: string) {
  if (!config.qmdServiceUrl) return;
  await fetch(`${config.qmdServiceUrl}/deindex`, { method: "POST", headers: headers(), body: JSON.stringify({ workspaceId, fileId }), signal: AbortSignal.timeout(10_000) });
}

export async function semanticSearch(workspaceId: string, query: string, limit = 20) {
  if (!config.qmdServiceUrl) return [] as Array<{ fileId: string; score: number; snippet?: string }>;
  const response = await fetch(`${config.qmdServiceUrl}/search`, { method: "POST", headers: headers(), body: JSON.stringify({ workspaceId, query, limit }), signal: AbortSignal.timeout(15_000) });
  if (!response.ok) return [];
  const data = await response.json() as { results?: Array<{ fileId: string; score: number; snippet?: string }> };
  return data.results ?? [];
}
