import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pool } from "../db/pool.js";
import { config } from "../config.js";

type ShellSession = { id: string; workspaceId: string; userId: string; cwdId: string | null; expiresAt: number };
const sessions = new Map<string, ShellSession>();
const SESSION_TTL = 30 * 60 * 1000;

function storagePath(key: string) { return path.join(config.uploadDir, path.basename(key)); }

async function folderById(workspaceId: string, id: string | null) {
  if (!id) return null;
  const result = await pool.query("SELECT id, name, parent_id FROM folders WHERE id = $1 AND workspace_id = $2", [id, workspaceId]);
  return result.rows[0] ?? null;
}

async function pathForFolder(workspaceId: string, id: string | null) {
  if (!id) return "/";
  const names: string[] = []; let cursor = id;
  while (cursor) { const folder = await folderById(workspaceId, cursor); if (!folder) break; names.unshift(folder.name); cursor = folder.parent_id; }
  return `/${names.join("/")}`;
}

async function resolveFolder(workspaceId: string, cwdId: string | null, raw = ".") {
  if (!raw || raw === ".") return cwdId;
  let cursor: string | null = raw.startsWith("/") ? null : cwdId;
  for (const segment of raw.split("/").filter(Boolean)) {
    if (segment === ".") continue;
    if (segment === "..") { const folder = await folderById(workspaceId, cursor); cursor = folder?.parent_id ?? null; continue; }
    const result = await pool.query("SELECT id FROM folders WHERE workspace_id = $1 AND parent_id IS NOT DISTINCT FROM $2::uuid AND name = $3", [workspaceId, cursor, segment]);
    if (!result.rowCount) throw new Error(`cd: ${raw}: No such directory`);
    cursor = result.rows[0].id;
  }
  return cursor;
}

async function resolveFile(workspaceId: string, cwdId: string | null, raw: string) {
  const parts = raw.split("/").filter(Boolean); const name = parts.pop();
  if (!name) throw new Error("cat: missing file operand");
  const folderId = await resolveFolder(workspaceId, cwdId, parts.length ? (raw.startsWith("/") ? `/${parts.join("/")}` : parts.join("/")) : ".");
  const result = await pool.query("SELECT name, mime_type, size, storage_key FROM files WHERE workspace_id = $1 AND folder_id IS NOT DISTINCT FROM $2::uuid AND name = $3", [workspaceId, folderId, name]);
  if (!result.rowCount) throw new Error(`cat: ${raw}: No such file`);
  return result.rows[0];
}

function tokenize(command: string) { return command.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((part) => part.replace(/^"|"$/g, "")) ?? []; }

export async function createShellSession(workspaceId: string, userId: string, cwd = "/") {
  const cwdId = await resolveFolder(workspaceId, null, cwd);
  const session = { id: crypto.randomUUID(), workspaceId, userId, cwdId, expiresAt: Date.now() + SESSION_TTL };
  sessions.set(session.id, session); return { sessionId: session.id, cwd: await pathForFolder(workspaceId, cwdId), expiresAt: new Date(session.expiresAt).toISOString() };
}

export async function shellSession(sessionId: string, workspaceId: string, userId: string) {
  const session = sessions.get(sessionId);
  if (!session || session.workspaceId !== workspaceId || session.userId !== userId || session.expiresAt < Date.now()) { sessions.delete(sessionId); throw new Error("Shell session not found or expired"); }
  return session;
}

export async function executeShellCommand(sessionId: string, workspaceId: string, userId: string, command: string) {
  const session = await shellSession(sessionId, workspaceId, userId); const [binary, ...args] = tokenize(command.trim());
  if (!binary) return { cwd: await pathForFolder(workspaceId, session.cwdId), output: "", exitCode: 0 };
  try {
    let output = "";
    if (binary === "pwd") output = await pathForFolder(workspaceId, session.cwdId);
    else if (binary === "cd") { session.cwdId = await resolveFolder(workspaceId, session.cwdId, args[0] ?? "/"); }
    else if (binary === "ls") {
      const folderId = await resolveFolder(workspaceId, session.cwdId, args.find((arg) => !arg.startsWith("-")) ?? ".");
      const [folders, files] = await Promise.all([
        pool.query("SELECT name FROM folders WHERE workspace_id = $1 AND parent_id IS NOT DISTINCT FROM $2::uuid ORDER BY name", [workspaceId, folderId]),
        pool.query("SELECT name FROM files WHERE workspace_id = $1 AND folder_id IS NOT DISTINCT FROM $2::uuid ORDER BY name", [workspaceId, folderId]),
      ]);
      output = [...folders.rows.map((row) => `${row.name}/`), ...files.rows.map((row) => row.name)].join("\n");
    } else if (binary === "find") {
      const term = args.filter((arg) => !arg.startsWith("-")).at(-1) ?? ""; const rootId = session.cwdId; const result = await pool.query(
        `WITH RECURSIVE tree AS (SELECT id, name, parent_id, name::text AS full_path FROM folders WHERE workspace_id = $1 AND parent_id IS NOT DISTINCT FROM $2::uuid UNION ALL SELECT f.id, f.name, f.parent_id, (t.full_path || '/' || f.name)::text FROM folders f INNER JOIN tree t ON f.parent_id = t.id)
         SELECT ('/' || full_path) AS path FROM tree WHERE $3 = '' OR name ILIKE '%' || $3 || '%' UNION ALL
         SELECT ('/' || COALESCE(t.full_path || '/', '') || f.name) AS path FROM files f LEFT JOIN tree t ON t.id = f.folder_id WHERE f.workspace_id = $1 AND ($3 = '' OR f.name ILIKE '%' || $3 || '%') ORDER BY path`, [workspaceId, rootId, term],
      ); output = result.rows.map((row) => row.path).join("\n");
    } else if (binary === "cat" || binary === "grep") {
      if (binary === "grep" && args.length < 2) throw new Error("grep: usage: grep <pattern> <file>");
      const file = await resolveFile(workspaceId, session.cwdId, binary === "cat" ? args[0] : args[1]);
      if (!file.mime_type.startsWith("text/") && !/(json|markdown|xml|javascript)/.test(file.mime_type)) throw new Error(`${binary}: ${file.name}: Binary file not supported`);
      const content = (await fs.readFile(storagePath(file.storage_key), "utf8")).slice(0, 1_000_000);
      output = binary === "cat" ? content : content.split("\n").filter((line) => line.toLowerCase().includes(args[0].toLowerCase())).join("\n");
    } else if (binary === "help") output = "Read-only commands: pwd, ls [path], cd [path], find [term], cat <file>, grep <pattern> <file>";
    else throw new Error(`${binary}: command not found (Locker shell is read-only)`);
    return { cwd: await pathForFolder(workspaceId, session.cwdId), output, exitCode: 0 };
  } catch (error) { return { cwd: await pathForFolder(workspaceId, session.cwdId), output: error instanceof Error ? error.message : "Command failed", exitCode: 1 }; }
}

export async function closeShellSession(sessionId: string, workspaceId: string, userId: string) { await shellSession(sessionId, workspaceId, userId); sessions.delete(sessionId); }
