import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import jwt from "jsonwebtoken";
import multer from "multer";
import { z } from "zod";
import { config } from "./config.js";
import { pool } from "./db/pool.js";
import { assertFolderInWorkspace, getMembership, getWorkspaceForUser } from "./lib/workspace.js";
import { requireAuth, type AuthenticatedRequest } from "./middleware/auth.js";
import { encryptSecret } from "./services/secrets.js";
import { closeShellSession, createShellSession, executeShellCommand, shellSession } from "./services/virtual-shell.js";
import { deindexSemanticFile, indexSemanticFile, semanticSearch } from "./services/semantic-search.js";
import { chatWithOllama } from "./services/local-ai.js";
import { deindexFullTextFile, fullTextSearch, indexFullTextFile } from "./services/full-text-search.js";
import { canTranscribe, transcribeLocally } from "./services/local-transcription.js";

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });
const idSchema = z.string().uuid();
const folderSchema = z.object({
  name: z.string().trim().min(1, "Folder name is required.").max(255),
  parentId: idSchema.nullable().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});
const shareSchema = z.object({
  fileId: idSchema,
  password: z.string().min(4).max(100).optional(),
  expiresAt: z.string().datetime().optional(),
  maxDownloads: z.number().int().positive().max(1_000_000).optional(),
});
const uploadLinkSchema = z.object({
  name: z.string().trim().min(1).max(255),
  folderId: idSchema.nullable().optional(),
  maxFiles: z.number().int().positive().max(100_000).optional(),
  maxFileSize: z.number().int().positive().max(100 * 1024 * 1024).optional(),
  allowedMimeTypes: z.array(z.string().min(1).max(255)).max(100).optional(),
  password: z.string().min(4).max(100).optional(),
  expiresAt: z.string().datetime().optional(),
});
const trackedLinkSchema = z.object({
  fileId: idSchema,
  name: z.string().trim().min(1).max(255),
  description: z.string().trim().max(1000).optional(),
  access: z.enum(["view", "download"]).default("view"),
  password: z.string().min(4).max(100).optional(),
  requireEmail: z.boolean().default(false),
  expiresAt: z.string().datetime().optional(),
  validFrom: z.string().datetime().optional(),
  validUntil: z.string().datetime().optional(),
  maxViews: z.number().int().positive().max(1_000_000).optional(),
});
const trackedLinkUpdateSchema = trackedLinkSchema.omit({ fileId: true }).partial().extend({ isActive: z.boolean().optional() });
const inviteSchema = z.object({ email: z.string().trim().email().max(255), role: z.enum(["admin", "member"]).default("member") });
const knowledgeBaseSchema = z.object({ name: z.string().trim().min(1).max(200), description: z.string().trim().max(2000).optional(), schemaPrompt: z.string().trim().max(10_000).optional(), tagIds: z.array(idSchema).min(1).max(50) });
const storeSchema = z.object({
  name: z.string().trim().min(1).max(255),
  provider: z.enum(["local", "s3", "r2", "vercel_blob"]),
  credentialSource: z.enum(["workspace", "environment"]).default("workspace"),
  writeMode: z.enum(["primary", "replica", "readonly"]).default("replica"),
  ingestMode: z.enum(["disabled", "scan"]).default("disabled"),
  config: z.record(z.unknown()).default({}),
  credentials: z.record(z.unknown()).optional(),
});
const tagSchema = z.object({
  name: z.string().trim().min(1).max(100),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
});
const fileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  folderId: idSchema.nullable().optional(),
}).refine((input) => input.name !== undefined || input.folderId !== undefined, "Provide a file name or destination folder.");
const folderUpdateSchema = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  parentId: idSchema.nullable().optional(),
}).refine((input) => input.name !== undefined || input.parentId !== undefined, "Provide a folder name or destination folder.");

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({ origin: config.clientUrl, credentials: false }));
app.use(express.json({ limit: "1mb" }));

type AsyncHandler = (req: any, res: Response, next: NextFunction) => Promise<unknown>;
const asyncRoute = (handler: AsyncHandler) => (req: Request, res: Response, next: NextFunction) => {
  void handler(req, res, next).catch(next);
};

function issueUserToken(user: { id: string; email: string }) {
  return jwt.sign({ email: user.email }, config.jwtSecret, { subject: user.id, expiresIn: "7d" });
}

function workspaceResponse(workspace: any) {
  return {
    id: workspace.id,
    name: workspace.name,
    slug: workspace.slug,
    storageUsed: Number(workspace.storage_used),
    storageLimit: Number(workspace.storage_limit),
  };
}

async function currentWorkspace(req: AuthenticatedRequest, res: Response) {
  const workspace = await getWorkspaceForUser(req.userId!);
  if (!workspace) {
    res.status(404).json({ message: "No workspace is available for this user." });
    return null;
  }
  return workspace;
}

async function requireWorkspaceAdmin(req: AuthenticatedRequest, res: Response) {
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return null;
  const membership = await getMembership(workspace.id, req.userId!);
  if (!membership || !["owner", "admin"].includes(membership.role)) {
    res.status(403).json({ message: "Workspace admin access is required." });
    return null;
  }
  return { workspace, membership };
}

function safeFilePath(storageKey: string) {
  return path.join(config.uploadDir, path.basename(storageKey));
}

function fileResponse(file: any) {
  return {
    id: file.id,
    type: "file" as const,
    name: file.name,
    mimeType: file.mime_type,
    size: Number(file.size),
    createdAt: file.created_at,
    updatedAt: file.updated_at,
  };
}

function folderResponse(folder: any) {
  return {
    id: folder.id,
    type: "folder" as const,
    name: folder.name,
    color: folder.color,
    createdAt: folder.created_at,
    updatedAt: folder.updated_at,
  };
}

function linkIsUnavailable(link: any) {
  return !link || !link.is_active || (link.expires_at && new Date(link.expires_at) <= new Date()) ||
    (link.max_downloads !== null && link.download_count >= link.max_downloads);
}

async function getPublicLink(token: string) {
  const result = await pool.query(
    `SELECT s.*, f.name, f.mime_type, f.size, f.storage_key
     FROM share_links s INNER JOIN files f ON f.id = s.file_id
     WHERE s.token = $1`,
    [token],
  );
  return result.rows[0] ?? null;
}

async function getPublicUploadLink(token: string) {
  const result = await pool.query(
    `SELECT u.*, w.storage_used, w.storage_limit
     FROM upload_links u INNER JOIN workspaces w ON w.id = u.workspace_id
     WHERE u.token = $1`,
    [token],
  );
  return result.rows[0] ?? null;
}

function uploadLinkIsUnavailable(link: any) {
  return !link || !link.is_active || (link.expires_at && new Date(link.expires_at) <= new Date()) ||
    (link.max_files !== null && link.files_uploaded >= link.max_files);
}

async function getPublicTrackedLink(token: string) {
  const result = await pool.query(
    `SELECT t.*, f.name AS file_name, f.mime_type, f.size, f.storage_key
     FROM tracked_links t INNER JOIN files f ON f.id = t.file_id
     WHERE t.token = $1`, [token],
  );
  return result.rows[0] ?? null;
}

function trackedLinkIsUnavailable(link: any) {
  const now = new Date();
  return !link || !link.is_active || (link.expires_at && new Date(link.expires_at) <= now) ||
    (link.valid_from && new Date(link.valid_from) > now) || (link.valid_until && new Date(link.valid_until) <= now) ||
    (link.max_views !== null && link.view_count >= link.max_views);
}

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.post("/api/auth/register", asyncRoute(async (req, res) => {
  const input = z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(255),
    password: z.string().min(8).max(100),
  }).parse(req.body);

  const email = input.email.toLowerCase();
  const passwordHash = await bcrypt.hash(input.password, 12);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const userResult = await client.query(
      "INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email",
      [input.name, email, passwordHash],
    );
    const user = userResult.rows[0];
    const baseSlug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "workspace";
    const workspaceResult = await client.query(
      `INSERT INTO workspaces (name, slug, owner_id)
       VALUES ($1, $2, $3) RETURNING *`,
      [`${input.name}'s Locker`, `${baseSlug}-${crypto.randomBytes(3).toString("hex")}`, user.id],
    );
    const workspace = workspaceResult.rows[0];
    await client.query(
      "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')",
      [workspace.id, user.id],
    );
    await client.query("COMMIT");

    res.status(201).json({ token: issueUserToken(user), user, workspace: workspaceResponse(workspace) });
  } catch (error: any) {
    await client.query("ROLLBACK");
    if (error.code === "23505") return res.status(409).json({ message: "An account with that email already exists." });
    throw error;
  } finally {
    client.release();
  }
}));

app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const input = z.object({ email: z.string().trim().email(), password: z.string().min(1) }).parse(req.body);
  const result = await pool.query(
    "SELECT id, name, email, password_hash FROM users WHERE email = $1",
    [input.email.toLowerCase()],
  );
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(input.password, user.password_hash))) {
    return res.status(401).json({ message: "Email or password is incorrect." });
  }
  const workspace = await getWorkspaceForUser(user.id);
  res.json({
    token: issueUserToken(user),
    user: { id: user.id, name: user.name, email: user.email },
    workspace: workspace ? workspaceResponse(workspace) : null,
  });
}));

app.get("/api/auth/me", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const result = await pool.query("SELECT id, name, email FROM users WHERE id = $1", [req.userId]);
  const user = result.rows[0];
  if (!user) return res.status(404).json({ message: "User not found." });
  const workspace = await getWorkspaceForUser(user.id);
  res.json({ user, workspace: workspace ? workspaceResponse(workspace) : null });
}));

app.patch("/api/users/me", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = z.object({
    name: z.string().trim().min(1).max(255).optional(),
    email: z.string().trim().email().optional(),
  }).parse(req.body);
  if (input.email) {
    const existing = await pool.query("SELECT id FROM users WHERE email = $1 AND id != $2", [input.email.toLowerCase(), req.userId]);
    if (existing.rowCount) return res.status(409).json({ message: "That email is already in use by another account." });
  }
  const sets: string[] = ["updated_at = now()"]; const values: unknown[] = [];
  if (input.name !== undefined) { values.push(input.name); sets.push(`name = $${values.length}`); }
  if (input.email !== undefined) { values.push(input.email.toLowerCase()); sets.push(`email = $${values.length}`); }
  values.push(req.userId);
  const updated = await pool.query(`UPDATE users SET ${sets.join(", ")} WHERE id = $${values.length} RETURNING id, name, email`, values);
  res.json({ user: updated.rows[0] });
}));

app.post("/api/users/change-password", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8, "New password must be at least 8 characters long."),
  }).parse(req.body);
  const userRes = await pool.query("SELECT password_hash FROM users WHERE id = $1", [req.userId]);
  const user = userRes.rows[0];
  if (!user || !(await bcrypt.compare(input.currentPassword, user.password_hash))) {
    return res.status(400).json({ message: "Current password is incorrect." });
  }
  const newHash = await bcrypt.hash(input.newPassword, 10);
  await pool.query("UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2", [newHash, req.userId]);
  res.status(204).end();
}));

app.delete("/api/users/me", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const workspaces = await client.query("SELECT id FROM workspaces WHERE owner_id = $1", [req.userId]);
    const workspaceIds = workspaces.rows.map((w) => w.id);
    if (workspaceIds.length > 0) {
      const files = await client.query("SELECT storage_key FROM files WHERE workspace_id = ANY($1::uuid[])", [workspaceIds]);
      for (const file of files.rows) {
        try { await fs.unlink(safeFilePath(file.storage_key)); } catch {}
      }
    }
    await client.query("DELETE FROM users WHERE id = $1", [req.userId]);
    await client.query("COMMIT");
    res.status(204).end();
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

app.get("/api/workspaces/current", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res);
  if (workspace) res.json({ workspace: workspaceResponse(workspace) });
}));

app.get("/api/workspaces", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const result = await pool.query(
    `SELECT w.*, m.role FROM workspaces w INNER JOIN workspace_members m ON m.workspace_id = w.id
     WHERE m.user_id = $1 ORDER BY w.created_at ASC`, [req.userId],
  );
  res.json({ workspaces: result.rows.map((workspace) => ({ ...workspaceResponse(workspace), role: workspace.role })) });
}));

app.post("/api/workspaces", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = z.object({ name: z.string().trim().min(1).max(100) }).parse(req.body);
  const baseSlug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "workspace";
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("INSERT INTO workspaces (name, slug, owner_id) VALUES ($1, $2, $3) RETURNING *", [input.name, `${baseSlug}-${crypto.randomBytes(3).toString("hex")}`, req.userId]);
    const workspace = result.rows[0];
    await client.query("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", [workspace.id, req.userId]);
    await client.query("COMMIT");
    res.status(201).json({ workspace: { ...workspaceResponse(workspace), role: "owner" } });
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}));

app.get("/api/members", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query(
    `SELECT m.user_id, m.role, m.created_at, u.name, u.email, u.image
     FROM workspace_members m INNER JOIN users u ON u.id = m.user_id
     WHERE m.workspace_id = $1 ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.name`, [workspace.id],
  );
  res.json({ members: result.rows.map((member) => ({ userId: member.user_id, role: member.role, joinedAt: member.created_at, name: member.name, email: member.email, image: member.image })) });
}));

app.get("/api/members/invites", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const allowed = await requireWorkspaceAdmin(req, res); if (!allowed) return;
  const result = await pool.query("SELECT id, email, role, token, status, expires_at, created_at FROM workspace_invites WHERE workspace_id = $1 ORDER BY created_at DESC", [allowed.workspace.id]);
  res.json({ invites: result.rows.map((invite) => ({ ...invite, url: `${config.clientUrl}/invite/${invite.token}` })) });
}));

app.post("/api/members/invites", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = inviteSchema.parse(req.body); const allowed = await requireWorkspaceAdmin(req, res); if (!allowed) return;
  const email = input.email.toLowerCase();
  const existing = await pool.query(`SELECT 1 FROM workspace_members m INNER JOIN users u ON u.id = m.user_id WHERE m.workspace_id = $1 AND u.email = $2`, [allowed.workspace.id, email]);
  if (existing.rowCount) return res.status(409).json({ message: "This person is already a workspace member." });
  const token = crypto.randomBytes(18).toString("base64url"); const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const result = await pool.query(`INSERT INTO workspace_invites (workspace_id, email, role, token, invited_by_id, expires_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, email, role, token, status, expires_at, created_at`, [allowed.workspace.id, email, input.role, token, req.userId, expiresAt]);
  const recipient = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
  if (recipient.rowCount) await pool.query("INSERT INTO notifications (user_id, type, title, body, data) VALUES ($1, 'workspace_invite', $2, $3, $4::jsonb)", [recipient.rows[0].id, "Workspace invitation", `You have been invited to ${allowed.workspace.name}.`, JSON.stringify({ workspaceId: allowed.workspace.id, token })]);
  const invite = result.rows[0]; res.status(201).json({ invite: { ...invite, url: `${config.clientUrl}/invite/${token}` } });
}));

app.post("/api/members/invites/:id/revoke", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const inviteId = idSchema.parse(req.params.id); const allowed = await requireWorkspaceAdmin(req, res); if (!allowed) return;
  const result = await pool.query("UPDATE workspace_invites SET status = 'revoked' WHERE id = $1 AND workspace_id = $2 AND status = 'pending' RETURNING id", [inviteId, allowed.workspace.id]);
  if (!result.rowCount) return res.status(404).json({ message: "Pending invite not found." }); res.status(204).end();
}));

app.get("/api/invites/:token", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const result = await pool.query(`SELECT i.email, i.role, i.status, i.expires_at, w.name AS workspace_name FROM workspace_invites i INNER JOIN workspaces w ON w.id = i.workspace_id WHERE i.token = $1`, [req.params.token]);
  const invite = result.rows[0];
  if (!invite || invite.status !== "pending" || new Date(invite.expires_at) <= new Date()) return res.status(404).json({ message: "This invite is unavailable." });
  const user = await pool.query("SELECT email FROM users WHERE id = $1", [req.userId]);
  if (user.rows[0]?.email.toLowerCase() !== invite.email.toLowerCase()) return res.status(403).json({ message: "Sign in with the invited email address to accept this invite." });
  res.json({ invite: { email: invite.email, role: invite.role, workspaceName: invite.workspace_name, expiresAt: invite.expires_at } });
}));

app.post("/api/invites/:token/accept", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("SELECT * FROM workspace_invites WHERE token = $1 FOR UPDATE", [req.params.token]); const invite = result.rows[0];
    const user = await client.query("SELECT email FROM users WHERE id = $1", [req.userId]);
    if (!invite || invite.status !== "pending" || new Date(invite.expires_at) <= new Date() || user.rows[0]?.email.toLowerCase() !== invite.email.toLowerCase()) { await client.query("ROLLBACK"); return res.status(400).json({ message: "This invite cannot be accepted." }); }
    await client.query("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (workspace_id, user_id) DO NOTHING", [invite.workspace_id, req.userId, invite.role]);
    await client.query("UPDATE workspace_invites SET status = 'accepted' WHERE id = $1", [invite.id]); await client.query("COMMIT");
    res.status(204).end();
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}));

app.patch("/api/members/:userId", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const userId = idSchema.parse(req.params.userId); const input = z.object({ role: z.enum(["admin", "member"]) }).parse(req.body); const allowed = await requireWorkspaceAdmin(req, res); if (!allowed) return;
  const result = await pool.query("UPDATE workspace_members SET role = $1 WHERE workspace_id = $2 AND user_id = $3 AND role <> 'owner' RETURNING user_id, role", [input.role, allowed.workspace.id, userId]);
  if (!result.rowCount) return res.status(404).json({ message: "Non-owner member not found." }); res.json({ member: result.rows[0] });
}));

app.delete("/api/members/:userId", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const userId = idSchema.parse(req.params.userId); const allowed = await requireWorkspaceAdmin(req, res); if (!allowed) return;
  if (userId === allowed.workspace.owner_id) return res.status(400).json({ message: "The workspace owner cannot be removed." });
  const result = await pool.query("DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2 RETURNING user_id", [allowed.workspace.id, userId]);
  if (!result.rowCount) return res.status(404).json({ message: "Member not found." }); res.status(204).end();
}));

app.get("/api/notifications", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit ?? 50), 1), 100);
  const result = await pool.query("SELECT id, type, title, body, data, read, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2", [req.userId, limit]);
  res.json({ notifications: result.rows.map((notification) => ({ id: notification.id, type: notification.type, title: notification.title, body: notification.body, data: notification.data, read: notification.read, createdAt: notification.created_at })) });
}));

app.get("/api/notifications/unread-count", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const result = await pool.query("SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND read = false", [req.userId]);
  res.json({ count: result.rows[0].count });
}));

app.post("/api/notifications/:id/read", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id);
  const result = await pool.query("UPDATE notifications SET read = true WHERE id = $1 AND user_id = $2 RETURNING id", [id, req.userId]);
  if (!result.rowCount) return res.status(404).json({ message: "Notification not found." }); res.status(204).end();
}));

app.post("/api/notifications/read-all", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  await pool.query("UPDATE notifications SET read = true WHERE user_id = $1 AND read = false", [req.userId]);
  res.status(204).end();
}));

app.get("/api/stores", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query(
    `SELECT s.id, s.name, s.provider, s.credential_source, s.write_mode, s.ingest_mode, s.config, s.status, s.created_at, s.updated_at,
            (sec.store_id IS NOT NULL) AS has_credentials, settings.primary_store_id
     FROM stores s LEFT JOIN store_secrets sec ON sec.store_id = s.id
     LEFT JOIN workspace_storage_settings settings ON settings.workspace_id = s.workspace_id
     WHERE s.workspace_id = $1 ORDER BY s.created_at ASC`, [workspace.id],
  );
  res.json({ stores: result.rows.map((store) => ({ id: store.id, name: store.name, provider: store.provider, credentialSource: store.credential_source, writeMode: store.write_mode, ingestMode: store.ingest_mode, config: store.config, status: store.status, hasCredentials: store.has_credentials, isPrimary: store.id === store.primary_store_id, createdAt: store.created_at, updatedAt: store.updated_at })) });
}));

app.post("/api/stores", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = storeSchema.parse(req.body); const allowed = await requireWorkspaceAdmin(req, res); if (!allowed) return;
  if (input.credentialSource === "workspace" && input.provider !== "local" && !input.credentials) return res.status(400).json({ message: "Credentials are required for this workspace-managed cloud store." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existingPrimary = await client.query("SELECT primary_store_id FROM workspace_storage_settings WHERE workspace_id = $1", [allowed.workspace.id]);
    const isFirstStore = !existingPrimary.rowCount;
    const writeMode = isFirstStore ? "primary" : input.writeMode;
    const inserted = await client.query(`INSERT INTO stores (workspace_id, name, provider, credential_source, write_mode, ingest_mode, config) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING id, name, provider, credential_source, write_mode, ingest_mode, config, status, created_at, updated_at`, [allowed.workspace.id, input.name, input.provider, input.credentialSource, writeMode, input.ingestMode, JSON.stringify(input.config)]);
    const store = inserted.rows[0];
    if (input.credentials) await client.query("INSERT INTO store_secrets (store_id, encrypted_value) VALUES ($1, $2)", [store.id, encryptSecret(input.credentials)]);
    if (isFirstStore || writeMode === "primary") {
      if (!isFirstStore) await client.query("UPDATE stores SET write_mode = 'replica' WHERE workspace_id = $1 AND id <> $2 AND write_mode = 'primary'", [allowed.workspace.id, store.id]);
      await client.query("INSERT INTO workspace_storage_settings (workspace_id, primary_store_id) VALUES ($1, $2) ON CONFLICT (workspace_id) DO UPDATE SET primary_store_id = EXCLUDED.primary_store_id, updated_at = now()", [allowed.workspace.id, store.id]);
    }
    await client.query("COMMIT"); res.status(201).json({ store: { ...store, hasCredentials: Boolean(input.credentials), isPrimary: isFirstStore || writeMode === "primary" } });
  } catch (error: any) { await client.query("ROLLBACK"); if (error.code === "23505") return res.status(409).json({ message: "A store with that name already exists." }); throw error; } finally { client.release(); }
}));

app.patch("/api/stores/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const input = storeSchema.partial().parse(req.body); const allowed = await requireWorkspaceAdmin(req, res); if (!allowed) return;
  const fields: [string, unknown][] = [["name", input.name], ["credential_source", input.credentialSource], ["write_mode", input.writeMode], ["ingest_mode", input.ingestMode], ["config", input.config ? JSON.stringify(input.config) : undefined]];
  const supplied = fields.filter(([, value]) => value !== undefined); if (!supplied.length && !input.credentials) return res.status(400).json({ message: "Provide at least one store field to update." });
  const client = await pool.connect();
  try { await client.query("BEGIN"); if (supplied.length) { const values = supplied.map(([, value]) => value); const sets = supplied.map(([field], index) => field === "config" ? `${field} = $${index + 1}::jsonb` : `${field} = $${index + 1}`); values.push(id, allowed.workspace.id); const result = await client.query(`UPDATE stores SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length - 1} AND workspace_id = $${values.length} RETURNING id`, values); if (!result.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Store not found." }); } } if (input.credentials) await client.query("INSERT INTO store_secrets (store_id, encrypted_value) VALUES ($1, $2) ON CONFLICT (store_id) DO UPDATE SET encrypted_value = EXCLUDED.encrypted_value, updated_at = now()", [id, encryptSecret(input.credentials)]); await client.query("COMMIT"); res.status(204).end(); } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}));

app.post("/api/stores/:id/primary", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const allowed = await requireWorkspaceAdmin(req, res); if (!allowed) return;
  const client = await pool.connect();
  try { await client.query("BEGIN"); const target = await client.query("SELECT id FROM stores WHERE id = $1 AND workspace_id = $2 AND status = 'active'", [id, allowed.workspace.id]); if (!target.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Active store not found." }); } await client.query("UPDATE stores SET write_mode = 'replica', updated_at = now() WHERE workspace_id = $1 AND write_mode = 'primary'", [allowed.workspace.id]); await client.query("UPDATE stores SET write_mode = 'primary', updated_at = now() WHERE id = $1", [id]); await client.query("INSERT INTO workspace_storage_settings (workspace_id, primary_store_id) VALUES ($1, $2) ON CONFLICT (workspace_id) DO UPDATE SET primary_store_id = EXCLUDED.primary_store_id, updated_at = now()", [allowed.workspace.id, id]); await client.query("COMMIT"); res.status(204).end(); } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}));

app.post("/api/stores/:id/archive", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const allowed = await requireWorkspaceAdmin(req, res); if (!allowed) return;
  const primary = await pool.query("SELECT primary_store_id FROM workspace_storage_settings WHERE workspace_id = $1", [allowed.workspace.id]);
  if (primary.rows[0]?.primary_store_id === id) return res.status(400).json({ message: "Choose another primary store before archiving this one." });
  const result = await pool.query("UPDATE stores SET status = 'archived', updated_at = now() WHERE id = $1 AND workspace_id = $2 RETURNING id", [id, allowed.workspace.id]);
  if (!result.rowCount) return res.status(404).json({ message: "Store not found." }); res.status(204).end();
}));

app.post("/api/terminal/sessions", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const input = z.object({ cwd: z.string().min(1).max(512).optional() }).parse(req.body);
  res.status(201).json(await createShellSession(workspace.id, req.userId!, input.cwd));
}));

app.get("/api/terminal/sessions/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const sessionId = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const session = await shellSession(sessionId, workspace.id, req.userId!); res.json({ sessionId: session.id, cwd: session.cwdId, expiresAt: new Date(session.expiresAt).toISOString() });
}));

app.post("/api/terminal/sessions/:id/exec", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const sessionId = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const input = z.object({ command: z.string().trim().min(1).max(20_000) }).parse(req.body);
  res.json(await executeShellCommand(sessionId, workspace.id, req.userId!, input.command));
}));

app.delete("/api/terminal/sessions/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const sessionId = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  await closeShellSession(sessionId, workspace.id, req.userId!); res.status(204).end();
}));

app.get("/api/items", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;

  const parentId = req.query.parentId ? idSchema.parse(req.query.parentId) : null;
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
  if (parentId && !(await assertFolderInWorkspace(parentId, workspace.id))) {
    return res.status(404).json({ message: "Folder not found." });
  }

  const values = [workspace.id, parentId, `%${search}%`];
  const folders = await pool.query(
    `SELECT id, name, color, created_at, updated_at FROM folders
     WHERE workspace_id = $1 AND parent_id IS NOT DISTINCT FROM $2::uuid
       AND ($3 = '%%' OR name ILIKE $3)
     ORDER BY name ASC`,
    values,
  );
  const files = await pool.query(
    `SELECT id, name, mime_type, size, created_at, updated_at FROM files
     WHERE workspace_id = $1 AND folder_id IS NOT DISTINCT FROM $2::uuid
       AND ($3 = '%%' OR name ILIKE $3)
     ORDER BY created_at DESC`,
    values,
  );
  const breadcrumbs = [] as { id: string; name: string }[];
  let cursor = parentId;
  while (cursor) {
    const result = await pool.query("SELECT id, name, parent_id FROM folders WHERE id = $1 AND workspace_id = $2", [cursor, workspace.id]);
    const folder = result.rows[0];
    if (!folder) break;
    breadcrumbs.unshift({ id: folder.id, name: folder.name });
    cursor = folder.parent_id;
  }
  res.json({ folders: folders.rows.map(folderResponse), files: files.rows.map(fileResponse), breadcrumbs });
}));

app.get("/api/search", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const query = z.string().trim().min(1).max(200).parse(req.query.query);
  const [semantic, fullText] = await Promise.all([semanticSearch(workspace.id, query).catch(() => []), fullTextSearch(workspace.id, query).catch(() => [])]);
  const combined = new Map<string, { score: number; snippet?: string; type: "semantic" | "fulltext" }>();
  for (const result of fullText) combined.set(result.fileId, { score: result.score, snippet: result.snippet, type: "fulltext" });
  for (const result of semantic) { const prior = combined.get(result.fileId); if (!prior || result.score >= prior.score) combined.set(result.fileId, { score: result.score, snippet: result.snippet, type: "semantic" }); }
  const ids = [...combined.keys()];
  const files = await pool.query(
    `SELECT id, name, mime_type, size, created_at, updated_at FROM files
     WHERE workspace_id = $1 AND (name ILIKE $2 OR id = ANY($3::uuid[])) ORDER BY updated_at DESC LIMIT 50`,
    [workspace.id, `%${query}%`, ids],
  );
  res.json({ results: files.rows.map((file) => ({ ...fileResponse(file), searchScore: combined.get(file.id)?.score ?? null, searchType: combined.get(file.id)?.type ?? "filename", snippet: combined.get(file.id)?.snippet ?? null })) });
}));

app.get("/api/assistant/conversations", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query("SELECT id, title, created_at, updated_at FROM assistant_conversations WHERE workspace_id = $1 AND user_id = $2 ORDER BY updated_at DESC", [workspace.id, req.userId]);
  res.json({ conversations: result.rows.map((conversation) => ({ id: conversation.id, title: conversation.title, createdAt: conversation.created_at, updatedAt: conversation.updated_at })) });
}));

app.post("/api/assistant/conversations", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const input = z.object({ title: z.string().trim().min(1).max(255).optional() }).parse(req.body);
  const result = await pool.query("INSERT INTO assistant_conversations (workspace_id, user_id, title) VALUES ($1, $2, $3) RETURNING id, title, created_at, updated_at", [workspace.id, req.userId, input.title ?? "New conversation"]);
  const conversation = result.rows[0]; res.status(201).json({ conversation: { id: conversation.id, title: conversation.title, createdAt: conversation.created_at, updatedAt: conversation.updated_at } });
}));

app.get("/api/assistant/conversations/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const conversation = await pool.query("SELECT id, title, created_at, updated_at FROM assistant_conversations WHERE id = $1 AND workspace_id = $2 AND user_id = $3", [id, workspace.id, req.userId]);
  if (!conversation.rowCount) return res.status(404).json({ message: "Conversation not found." });
  const messages = await pool.query("SELECT id, role, content, tool_calls, created_at FROM assistant_messages WHERE conversation_id = $1 ORDER BY created_at ASC", [id]);
  res.json({ conversation: { id: conversation.rows[0].id, title: conversation.rows[0].title, createdAt: conversation.rows[0].created_at, updatedAt: conversation.rows[0].updated_at }, messages: messages.rows.map((message) => ({ id: message.id, role: message.role, content: message.content, toolCalls: message.tool_calls, createdAt: message.created_at })) });
}));

app.patch("/api/assistant/conversations/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const input = z.object({ title: z.string().trim().min(1).max(255) }).parse(req.body); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query("UPDATE assistant_conversations SET title = $1, updated_at = now() WHERE id = $2 AND workspace_id = $3 AND user_id = $4 RETURNING id, title", [input.title, id, workspace.id, req.userId]);
  if (!result.rowCount) return res.status(404).json({ message: "Conversation not found." }); res.json({ conversation: result.rows[0] });
}));

app.delete("/api/assistant/conversations/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query("DELETE FROM assistant_conversations WHERE id = $1 AND workspace_id = $2 AND user_id = $3 RETURNING id", [id, workspace.id, req.userId]);
  if (!result.rowCount) return res.status(404).json({ message: "Conversation not found." }); res.status(204).end();
}));

app.post("/api/assistant/conversations/:id/messages", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id);
  const input = z.object({
    content: z.string().trim().min(1).max(20_000),
    fileIds: z.array(idSchema).optional(),
  }).parse(req.body);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const ownership = await pool.query("SELECT id FROM assistant_conversations WHERE id = $1 AND workspace_id = $2 AND user_id = $3", [id, workspace.id, req.userId]);
  if (!ownership.rowCount) return res.status(404).json({ message: "Conversation not found." });
  await pool.query("INSERT INTO assistant_messages (conversation_id, role, content) VALUES ($1, 'user', $2)", [id, input.content]);
  const [history, semantic] = await Promise.all([
    pool.query("SELECT role, content FROM assistant_messages WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 12", [id]),
    semanticSearch(workspace.id, input.content, 5).catch(() => []),
  ]);
  const semanticIds = semantic.map((result) => result.fileId);
  const explicitIds = input.fileIds || [];
  const ids = Array.from(new Set([...explicitIds, ...semanticIds]));

  const contextFiles = ids.length ? await pool.query("SELECT id, name, mime_type, storage_key FROM files WHERE workspace_id = $1 AND id = ANY($2::uuid[])", [workspace.id, ids]) : { rows: [] as any[] };
  const context = await Promise.all(contextFiles.rows.map(async (file) => {
    try {
      const transRes = await pool.query("SELECT content FROM file_transcriptions WHERE file_id = $1 AND status = 'ready'", [file.id]);
      if (transRes.rowCount && transRes.rows[0].content) {
        return `FILE: ${file.name}\n${transRes.rows[0].content.slice(0, 12_000)}`;
      }
      if (canTranscribe(file.mime_type)) {
        const text = await transcribeLocally(safeFilePath(file.storage_key), file.mime_type);
        if (text) {
          await pool.query("INSERT INTO file_transcriptions (workspace_id, file_id, status, content, provider) VALUES ($1,$2,'ready',$3,'local') ON CONFLICT (file_id) DO UPDATE SET status = 'ready', content = $3, updated_at = now()", [workspace.id, file.id, text]);
          return `FILE: ${file.name}\n${text.slice(0, 12_000)}`;
        }
      }
      const raw = await fs.readFile(safeFilePath(file.storage_key), "utf8");
      return `FILE: ${file.name}\n${raw.slice(0, 12_000)}`;
    } catch {
      return "";
    }
  }));
  const system = `You are D_Drive's workspace assistant. Answer accurately and concisely. Use the supplied workspace file context when relevant. If the context is insufficient, say so. Never claim you changed a file or performed an action.\n\n${context.filter(Boolean).join("\n\n---\n\n") || "No matching workspace file context was found."}`;
  const messages = history.rows.reverse().map((message) => ({ role: message.role === "assistant" ? "assistant" : "user", content: message.content })) as Array<{ role: "user" | "assistant"; content: string }>;
  const answer = await chatWithOllama([{ role: "system", content: system }, ...messages]);
  const inserted = await pool.query("INSERT INTO assistant_messages (conversation_id, role, content) VALUES ($1, 'assistant', $2) RETURNING id, role, content, created_at", [id, answer]);
  await pool.query("UPDATE assistant_conversations SET updated_at = now() WHERE id = $1", [id]);
  const message = inserted.rows[0]; res.status(201).json({ message: { id: message.id, role: message.role, content: message.content, createdAt: message.created_at } });
}));

app.get("/api/knowledge-bases", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query(
    `SELECT kb.id, kb.name, kb.description, kb.model, kb.created_at, kb.updated_at,
       count(DISTINCT kt.tag_id)::int AS tag_count,
       count(DISTINCT ft.file_id)::int AS ingested_file_count
     FROM knowledge_bases kb
     LEFT JOIN kb_tags kt ON kt.knowledge_base_id = kb.id
     LEFT JOIN file_tags ft ON ft.tag_id = kt.tag_id
     LEFT JOIN files f ON f.id = ft.file_id AND f.workspace_id = kb.workspace_id
     WHERE kb.workspace_id = $1
     GROUP BY kb.id
     ORDER BY kb.updated_at DESC`, [workspace.id],
  );
  res.json({ knowledgeBases: result.rows.map((kb) => ({ id: kb.id, name: kb.name, description: kb.description, model: kb.model, tagCount: kb.tag_count, ingestedFileCount: kb.ingested_file_count, createdAt: kb.created_at, updatedAt: kb.updated_at })) });
}));

app.post("/api/knowledge-bases", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = knowledgeBaseSchema.parse(req.body); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const tags = await pool.query("SELECT id FROM tags WHERE workspace_id = $1 AND id = ANY($2::uuid[])", [workspace.id, input.tagIds]);
  if (tags.rowCount !== input.tagIds.length) return res.status(400).json({ message: "One or more selected tags do not belong to this workspace." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const created = await client.query("INSERT INTO knowledge_bases (workspace_id, created_by_id, name, description, schema_prompt, model) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, name, description, schema_prompt, model, created_at, updated_at", [workspace.id, req.userId, input.name, input.description ?? null, input.schemaPrompt ?? null, config.ollamaModel]);
    const kbId = created.rows[0].id;
    for (const tagId of input.tagIds) await client.query("INSERT INTO kb_tags (knowledge_base_id, tag_id) VALUES ($1, $2)", [kbId, tagId]);
    await client.query(
      `INSERT INTO kb_file_ingestions (knowledge_base_id, file_id, status, updated_at)
       SELECT DISTINCT $1, ft.file_id, 'ready', now()
       FROM file_tags ft
       INNER JOIN files f ON f.id = ft.file_id
       WHERE ft.tag_id = ANY($2::uuid[]) AND f.workspace_id = $3
       ON CONFLICT (knowledge_base_id, file_id) DO NOTHING`,
      [kbId, input.tagIds, workspace.id],
    );
    await client.query("COMMIT");
    const kb = created.rows[0];
    res.status(201).json({ knowledgeBase: { id: kb.id, name: kb.name, description: kb.description, schemaPrompt: kb.schema_prompt, model: kb.model, tagIds: input.tagIds, createdAt: kb.created_at, updatedAt: kb.updated_at } });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

app.get("/api/knowledge-bases/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const kb = await pool.query("SELECT id, name, description, schema_prompt, model, created_at, updated_at FROM knowledge_bases WHERE id = $1 AND workspace_id = $2", [id, workspace.id]);
  if (!kb.rowCount) return res.status(404).json({ message: "Knowledge base not found." });

  // Auto-sync files matching the KB's tags into kb_file_ingestions
  await pool.query(
    `INSERT INTO kb_file_ingestions (knowledge_base_id, file_id, status, updated_at)
     SELECT DISTINCT kt.knowledge_base_id, ft.file_id, 'ready', now()
     FROM kb_tags kt
     INNER JOIN file_tags ft ON ft.tag_id = kt.tag_id
     INNER JOIN files f ON f.id = ft.file_id
     WHERE kt.knowledge_base_id = $1 AND f.workspace_id = $2
     ON CONFLICT (knowledge_base_id, file_id) DO NOTHING`,
    [id, workspace.id],
  );

  const [tags, sources] = await Promise.all([
    pool.query("SELECT t.id, t.name, t.slug, t.color FROM kb_tags kt INNER JOIN tags t ON t.id = kt.tag_id WHERE kt.knowledge_base_id = $1 ORDER BY t.name", [id]),
    pool.query(
      `SELECT DISTINCT f.id AS file_id, COALESCE(i.status, 'ready') AS status, i.error_message, COALESCE(i.updated_at, f.updated_at) AS updated_at, f.name, f.mime_type, f.size
       FROM kb_tags kt
       INNER JOIN file_tags ft ON ft.tag_id = kt.tag_id
       INNER JOIN files f ON f.id = ft.file_id
       LEFT JOIN kb_file_ingestions i ON i.knowledge_base_id = kt.knowledge_base_id AND i.file_id = f.id
       WHERE kt.knowledge_base_id = $1 AND f.workspace_id = $2
       ORDER BY f.name`,
      [id, workspace.id],
    ),
  ]);
  const row = kb.rows[0];
  res.json({
    knowledgeBase: { id: row.id, name: row.name, description: row.description, schemaPrompt: row.schema_prompt, model: row.model, createdAt: row.created_at, updatedAt: row.updated_at },
    tags: tags.rows,
    sources: sources.rows.map((source) => ({ fileId: source.file_id, name: source.name, mimeType: source.mime_type, size: Number(source.size), status: source.status, errorMessage: source.error_message, updatedAt: source.updated_at })),
  });
}));

app.get("/api/transcriptions/:fileId", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const fileId = idSchema.parse(req.params.fileId); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query("SELECT id, status, content, provider, error_message, created_at, updated_at FROM file_transcriptions WHERE file_id = $1 AND workspace_id = $2", [fileId, workspace.id]);
  const row = result.rows[0]; res.json({ transcription: row ? { id: row.id, status: row.status, content: row.content, provider: row.provider, errorMessage: row.error_message, createdAt: row.created_at, updatedAt: row.updated_at } : null });
}));

app.post("/api/transcriptions/:fileId", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const fileId = idSchema.parse(req.params.fileId); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const fileResult = await pool.query("SELECT id, name, mime_type, storage_key FROM files WHERE id = $1 AND workspace_id = $2", [fileId, workspace.id]);
  const file = fileResult.rows[0]; if (!file) return res.status(404).json({ message: "File not found." });
  if (!canTranscribe(file.mime_type)) return res.status(400).json({ message: "Only images and PDFs need local transcription. Text files are indexed directly." });
  await pool.query("INSERT INTO file_transcriptions (workspace_id, file_id, status, provider) VALUES ($1,$2,'processing','local') ON CONFLICT (file_id) DO UPDATE SET status = 'processing', provider = 'local', error_message = null, updated_at = now()", [workspace.id, fileId]);
  try {
    const content = await transcribeLocally(safeFilePath(file.storage_key), file.mime_type);
    await pool.query("UPDATE file_transcriptions SET status = 'ready', content = $1, updated_at = now() WHERE file_id = $2", [content, fileId]);
    void indexSemanticFile({ workspaceId: workspace.id, fileId, fileName: file.name, mimeType: "text/plain", content }).catch(() => undefined);
    void indexFullTextFile({ workspaceId: workspace.id, fileId, fileName: file.name, mimeType: "text/plain", content }).catch(() => undefined);
    res.json({ transcription: { status: "ready", content } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Local transcription failed.";
    await pool.query("UPDATE file_transcriptions SET status = 'failed', error_message = $1, updated_at = now() WHERE file_id = $2", [message, fileId]);
    res.status(422).json({ message });
  }
}));

app.delete("/api/transcriptions/:fileId", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const fileId = idSchema.parse(req.params.fileId); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query("DELETE FROM file_transcriptions WHERE file_id = $1 AND workspace_id = $2 RETURNING id", [fileId, workspace.id]);
  if (!result.rowCount) return res.status(404).json({ message: "Transcription not found." });
  void deindexSemanticFile(workspace.id, fileId).catch(() => undefined); void deindexFullTextFile(workspace.id, fileId).catch(() => undefined);
  res.status(204).end();
}));

app.patch("/api/knowledge-bases/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const input = knowledgeBaseSchema.partial().parse(req.body); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  if (input.tagIds) { const tags = await pool.query("SELECT id FROM tags WHERE workspace_id = $1 AND id = ANY($2::uuid[])", [workspace.id, input.tagIds]); if (tags.rowCount !== input.tagIds.length) return res.status(400).json({ message: "One or more selected tags do not belong to this workspace." }); }
  const client = await pool.connect();
  try { await client.query("BEGIN"); const fields: [string, unknown][] = [["name", input.name], ["description", input.description], ["schema_prompt", input.schemaPrompt]]; const supplied = fields.filter(([, value]) => value !== undefined); if (supplied.length) { const values = supplied.map(([, value]) => value); const sets = supplied.map(([field], index) => `${field} = $${index + 1}`); values.push(id, workspace.id); const updated = await client.query(`UPDATE knowledge_bases SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length - 1} AND workspace_id = $${values.length} RETURNING id`, values); if (!updated.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ message: "Knowledge base not found." }); } } if (input.tagIds) { await client.query("DELETE FROM kb_tags WHERE knowledge_base_id = $1", [id]); for (const tagId of input.tagIds) await client.query("INSERT INTO kb_tags (knowledge_base_id, tag_id) VALUES ($1,$2)", [id, tagId]); } await client.query("COMMIT"); res.status(204).end(); } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}));

app.delete("/api/knowledge-bases/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query("DELETE FROM knowledge_bases WHERE id = $1 AND workspace_id = $2 RETURNING id", [id, workspace.id]); if (!result.rowCount) return res.status(404).json({ message: "Knowledge base not found." }); res.status(204).end();
}));

app.post("/api/knowledge-bases/:id/ingest", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const input = z.object({ fileIds: z.array(idSchema).min(1).max(200) }).parse(req.body); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const kb = await pool.query("SELECT id FROM knowledge_bases WHERE id = $1 AND workspace_id = $2", [id, workspace.id]); if (!kb.rowCount) return res.status(404).json({ message: "Knowledge base not found." });
  const files = await pool.query("SELECT id FROM files WHERE workspace_id = $1 AND id = ANY($2::uuid[])", [workspace.id, input.fileIds]); if (files.rowCount !== input.fileIds.length) return res.status(400).json({ message: "One or more source files do not belong to this workspace." });
  for (const fileId of input.fileIds) await pool.query("INSERT INTO kb_file_ingestions (knowledge_base_id, file_id, status, updated_at) VALUES ($1,$2,'ready',now()) ON CONFLICT (knowledge_base_id, file_id) DO UPDATE SET status = 'ready', error_message = null, updated_at = now()", [id, fileId]);
  res.status(202).json({ status: "ready", message: "Sources are available to the local semantic index." });
}));

app.post("/api/folders", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = folderSchema.parse(req.body);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  if (input.parentId && !(await assertFolderInWorkspace(input.parentId, workspace.id))) {
    return res.status(404).json({ message: "Parent folder not found." });
  }
  try {
    const result = await pool.query(
      `INSERT INTO folders (workspace_id, parent_id, created_by, name, color)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, name, color, created_at, updated_at`,
      [workspace.id, input.parentId ?? null, req.userId, input.name, input.color ?? null],
    );
    res.status(201).json({ folder: folderResponse(result.rows[0]) });
  } catch (error: any) {
    if (error.code === "23505") return res.status(409).json({ message: "A folder with that name already exists here." });
    throw error;
  }
}));

app.patch("/api/folders/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const folderId = idSchema.parse(req.params.id);
  const input = folderUpdateSchema.parse(req.body);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  if (!(await assertFolderInWorkspace(folderId, workspace.id))) return res.status(404).json({ message: "Folder not found." });
  if (input.parentId) {
    if (input.parentId === folderId) return res.status(400).json({ message: "A folder cannot contain itself." });
    const descendant = await pool.query(
      `WITH RECURSIVE descendants AS (
         SELECT id FROM folders WHERE parent_id = $1
         UNION ALL
         SELECT f.id FROM folders f INNER JOIN descendants d ON f.parent_id = d.id
       ) SELECT 1 FROM descendants WHERE id = $2`,
      [folderId, input.parentId],
    );
    if (descendant.rowCount) return res.status(400).json({ message: "A folder cannot be moved into one of its children." });
    if (!(await assertFolderInWorkspace(input.parentId, workspace.id))) return res.status(404).json({ message: "Destination folder not found." });
  }
  const sets: string[] = ["updated_at = now()"]; const values: unknown[] = [];
  if (input.name !== undefined) { values.push(input.name); sets.push(`name = $${values.length}`); }
  if (input.parentId !== undefined) { values.push(input.parentId); sets.push(`parent_id = $${values.length}`); }
  values.push(folderId, workspace.id);
  try {
    const result = await pool.query(`UPDATE folders SET ${sets.join(", ")} WHERE id = $${values.length - 1} AND workspace_id = $${values.length} RETURNING id, name, color, created_at, updated_at`, values);
    res.json({ folder: folderResponse(result.rows[0]) });
  } catch (error: any) {
    if (error.code === "23505") return res.status(409).json({ message: "A folder with that name already exists at the destination." });
    throw error;
  }
}));

app.delete("/api/folders/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const folderId = idSchema.parse(req.params.id);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;

  if (!(await assertFolderInWorkspace(folderId, workspace.id))) {
    return res.status(404).json({ message: "Folder not found." });
  }

  const allFolders = await pool.query(
    `WITH RECURSIVE descendant_folders AS (
       SELECT id FROM folders WHERE id = $1 AND workspace_id = $2
       UNION ALL
       SELECT f.id FROM folders f
       INNER JOIN descendant_folders d ON f.parent_id = d.id
       WHERE f.workspace_id = $2
     ) SELECT id FROM descendant_folders`,
    [folderId, workspace.id],
  );
  const folderIds: string[] = allFolders.rows.map((r) => r.id);

  const filesResult = await pool.query(
    `SELECT id, storage_key, size FROM files WHERE workspace_id = $1 AND folder_id = ANY($2::uuid[])`,
    [workspace.id, folderIds],
  );
  const filesToDelete = filesResult.rows;

  let totalSizeFreed = 0;
  for (const file of filesToDelete) {
    totalSizeFreed += Number(file.size);
    void deindexSemanticFile(workspace.id, file.id).catch(() => undefined);
    void deindexFullTextFile(workspace.id, file.id).catch(() => undefined);
    await fs.unlink(safeFilePath(file.storage_key)).catch(() => undefined);
  }

  if (filesToDelete.length > 0) {
    const fileIds = filesToDelete.map((f) => f.id);
    await pool.query(`DELETE FROM files WHERE id = ANY($1::uuid[])`, [fileIds]);
  }

  if (totalSizeFreed > 0) {
    await pool.query(
      `UPDATE workspaces SET storage_used = GREATEST(storage_used - $1, 0), updated_at = now() WHERE id = $2`,
      [totalSizeFreed, workspace.id],
    );
  }

  await pool.query(`DELETE FROM folders WHERE id = ANY($1::uuid[]) AND workspace_id = $2`, [folderIds, workspace.id]);

  res.status(204).end();
}));

app.patch("/api/files/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const fileId = idSchema.parse(req.params.id);
  const input = fileUpdateSchema.parse(req.body);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  if (input.folderId && !(await assertFolderInWorkspace(input.folderId, workspace.id))) return res.status(404).json({ message: "Destination folder not found." });
  const sets: string[] = ["updated_at = now()"]; const values: unknown[] = [];
  if (input.name !== undefined) { values.push(input.name); sets.push(`name = $${values.length}`); }
  if (input.folderId !== undefined) { values.push(input.folderId); sets.push(`folder_id = $${values.length}`); }
  values.push(fileId, workspace.id);
  try {
    const result = await pool.query(`UPDATE files SET ${sets.join(", ")} WHERE id = $${values.length - 1} AND workspace_id = $${values.length} RETURNING id, name, mime_type, size, created_at, updated_at`, values);
    if (!result.rowCount) return res.status(404).json({ message: "File not found." });
    res.json({ file: fileResponse(result.rows[0]) });
  } catch (error: any) {
    if (error.code === "23505") return res.status(409).json({ message: "A file with that name already exists at the destination." });
    throw error;
  }
}));

app.get("/api/tags", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const result = await pool.query("SELECT id, name, slug, color, created_at, updated_at FROM tags WHERE workspace_id = $1 ORDER BY name", [workspace.id]);
  res.json({ tags: result.rows.map((tag) => ({ id: tag.id, name: tag.name, slug: tag.slug, color: tag.color, createdAt: tag.created_at, updatedAt: tag.updated_at })) });
}));

app.post("/api/tags", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = tagSchema.parse(req.body);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const base = input.name.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-").replace(/-+/g, "-") || "tag";
  const slug = `${base.slice(0, 88)}-${crypto.randomBytes(3).toString("hex")}`;
  const result = await pool.query("INSERT INTO tags (workspace_id, user_id, name, slug, color) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, slug, color, created_at, updated_at", [workspace.id, req.userId, input.name, slug, input.color ?? null]);
  const tag = result.rows[0];
  res.status(201).json({ tag: { id: tag.id, name: tag.name, slug: tag.slug, color: tag.color, createdAt: tag.created_at, updatedAt: tag.updated_at } });
}));

app.patch("/api/tags/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const tagId = idSchema.parse(req.params.id); const input = tagSchema.partial().parse(req.body);
  if (input.name === undefined && input.color === undefined) return res.status(400).json({ message: "Provide a tag name or color." });
  const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const values: unknown[] = []; const sets: string[] = ["updated_at = now()"]; 
  if (input.name !== undefined) { values.push(input.name); sets.push(`name = $${values.length}`); }
  if (input.color !== undefined) { values.push(input.color); sets.push(`color = $${values.length}`); }
  values.push(tagId, workspace.id);
  const result = await pool.query(`UPDATE tags SET ${sets.join(", ")} WHERE id = $${values.length - 1} AND workspace_id = $${values.length} RETURNING id, name, slug, color, created_at, updated_at`, values);
  if (!result.rowCount) return res.status(404).json({ message: "Tag not found." });
  const tag = result.rows[0]; res.json({ tag: { id: tag.id, name: tag.name, slug: tag.slug, color: tag.color, createdAt: tag.created_at, updatedAt: tag.updated_at } });
}));

app.delete("/api/tags/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const tagId = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query("DELETE FROM tags WHERE id = $1 AND workspace_id = $2 RETURNING id", [tagId, workspace.id]);
  if (!result.rowCount) return res.status(404).json({ message: "Tag not found." });
  res.status(204).end();
}));

app.get("/api/files/:id/tags", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const fileId = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const file = await pool.query("SELECT id FROM files WHERE id = $1 AND workspace_id = $2", [fileId, workspace.id]);
  if (!file.rowCount) return res.status(404).json({ message: "File not found." });
  const tags = await pool.query(
    "SELECT t.id, t.name, t.slug, t.color, t.created_at, t.updated_at FROM file_tags ft INNER JOIN tags t ON t.id = ft.tag_id WHERE ft.file_id = $1 ORDER BY t.name",
    [fileId],
  );
  res.json({ tags: tags.rows.map((tag) => ({ id: tag.id, name: tag.name, slug: tag.slug, color: tag.color, createdAt: tag.created_at, updatedAt: tag.updated_at })) });
}));

app.put("/api/files/:id/tags", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const fileId = idSchema.parse(req.params.id); const input = z.object({ tagIds: z.array(idSchema).max(50) }).parse(req.body);
  const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const file = await pool.query("SELECT id FROM files WHERE id = $1 AND workspace_id = $2", [fileId, workspace.id]);
  if (!file.rowCount) return res.status(404).json({ message: "File not found." });
  if (input.tagIds.length) {
    const tags = await pool.query("SELECT id FROM tags WHERE workspace_id = $1 AND id = ANY($2::uuid[])", [workspace.id, input.tagIds]);
    if (tags.rowCount !== input.tagIds.length) return res.status(400).json({ message: "One or more tags do not belong to this workspace." });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM file_tags WHERE file_id = $1", [fileId]);
    for (const tagId of input.tagIds) {
      await client.query("INSERT INTO file_tags (file_id, tag_id) VALUES ($1, $2)", [fileId, tagId]);
    }
    if (input.tagIds.length) {
      await client.query(
        `INSERT INTO kb_file_ingestions (knowledge_base_id, file_id, status, updated_at)
         SELECT DISTINCT kt.knowledge_base_id, $1, 'ready', now()
         FROM kb_tags kt
         WHERE kt.tag_id = ANY($2::uuid[])
         ON CONFLICT (knowledge_base_id, file_id) DO NOTHING`,
        [fileId, input.tagIds],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  res.status(204).end();
}));

const multipartInitiateSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  size: z.number().int().positive(),
  mimeType: z.string().max(255).optional(),
  folderId: idSchema.nullable().optional(),
  checksum: z.string().trim().min(32).max(128).optional(),
});

app.post("/api/files/multipart/initiate", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = multipartInitiateSchema.parse(req.body);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  if (input.folderId && !(await assertFolderInWorkspace(input.folderId, workspace.id))) {
    return res.status(404).json({ message: "Destination folder not found." });
  }
  if (Number(workspace.storage_used) + input.size > Number(workspace.storage_limit)) {
    return res.status(413).json({ message: "This upload would exceed your workspace storage limit." });
  }

  // Content-Addressable Storage (CAS) Deduplication check
  if (input.checksum) {
    const existingBlob = await pool.query(
      `SELECT b.*, f.storage_key FROM file_blobs b
       INNER JOIN files f ON f.blob_id = b.id
       WHERE b.workspace_id = $1 AND b.checksum = $2 AND b.byte_size = $3 AND b.state = 'ready'
       LIMIT 1`,
      [workspace.id, input.checksum, input.size],
    );
    if (existingBlob.rowCount) {
      const blob = existingBlob.rows[0];
      const result = await pool.query(
        `INSERT INTO files (workspace_id, folder_id, uploaded_by, name, mime_type, size, storage_key, blob_id, checksum, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ready')
         RETURNING id, name, mime_type, size, created_at, updated_at`,
        [workspace.id, input.folderId ?? null, req.userId, input.fileName, input.mimeType || "application/octet-stream", input.size, blob.storage_key, blob.id, input.checksum],
      );
      await pool.query("UPDATE workspaces SET storage_used = storage_used + $1, updated_at = now() WHERE id = $2", [input.size, workspace.id]);
      return res.status(201).json({ deduplicated: true, file: fileResponse(result.rows[0]) });
    }
  }

  const uploadId = crypto.randomUUID();
  const objectKey = `${crypto.randomUUID()}-${path.extname(input.fileName).slice(0, 20)}`;
  await pool.query(
    `INSERT INTO s3_multipart_uploads (workspace_id, upload_id, object_key, initiated_by)
     VALUES ($1, $2, $3, $4)`,
    [workspace.id, uploadId, objectKey, req.userId],
  );

  const chunkDir = path.join(config.uploadDir, "chunks", uploadId);
  await fs.mkdir(chunkDir, { recursive: true });

  res.status(201).json({ uploadId, objectKey, deduplicated: false, chunkSize: 5 * 1024 * 1024 });
}));

app.post("/api/files/multipart/:uploadId/parts", requireAuth, upload.single("chunk"), asyncRoute(async (req: AuthenticatedRequest, res) => {
  if (!req.file) return res.status(400).json({ message: "Chunk payload is missing." });
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const uploadId = String(req.params.uploadId);
  const partNumber = Number(req.body.partNumber);
  if (isNaN(partNumber) || partNumber < 1 || partNumber > 10000) return res.status(400).json({ message: "Invalid part number." });

  const uploadRecord = await pool.query(
    "SELECT id, object_key FROM s3_multipart_uploads WHERE upload_id = $1 AND workspace_id = $2",
    [uploadId, workspace.id],
  );
  if (!uploadRecord.rowCount) return res.status(404).json({ message: "Multipart upload session not found." });

  const chunkDir = path.join(config.uploadDir, "chunks", uploadId);
  await fs.mkdir(chunkDir, { recursive: true });
  const partPath = path.join(chunkDir, `part-${partNumber}`);
  await fs.writeFile(partPath, req.file.buffer);

  const etag = crypto.createHash("md5").update(req.file.buffer).digest("hex");
  await pool.query(
    `INSERT INTO s3_multipart_parts (multipart_upload_id, part_number, etag, size)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (multipart_upload_id, part_number) DO UPDATE SET etag = EXCLUDED.etag, size = EXCLUDED.size`,
    [uploadRecord.rows[0].id, partNumber, etag, req.file.size],
  );

  res.json({ partNumber, etag, size: req.file.size });
}));

app.post("/api/files/multipart/:uploadId/complete", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const uploadId = String(req.params.uploadId);
  const input = z.object({
    fileName: z.string().trim().min(1).max(255),
    folderId: idSchema.nullable().optional(),
    mimeType: z.string().max(255).optional(),
    checksum: z.string().trim().optional(),
  }).parse(req.body);

  const uploadRecord = await pool.query(
    "SELECT id, object_key FROM s3_multipart_uploads WHERE upload_id = $1 AND workspace_id = $2",
    [uploadId, workspace.id],
  );
  if (!uploadRecord.rowCount) return res.status(404).json({ message: "Multipart upload session not found." });

  const parts = await pool.query(
    "SELECT part_number FROM s3_multipart_parts WHERE multipart_upload_id = $1 ORDER BY part_number ASC",
    [uploadRecord.rows[0].id],
  );
  if (!parts.rowCount) return res.status(400).json({ message: "No uploaded parts found to complete." });

  const objectKey = uploadRecord.rows[0].object_key;
  const finalDiskPath = safeFilePath(objectKey);
  const chunkDir = path.join(config.uploadDir, "chunks", uploadId);

  let totalSize = 0;
  const hasher = crypto.createHash("sha256");
  const writeHandle = await fs.open(finalDiskPath, "w");

  try {
    for (const row of parts.rows) {
      const partPath = path.join(chunkDir, `part-${row.part_number}`);
      const partBuffer = await fs.readFile(partPath);
      await writeHandle.write(partBuffer);
      hasher.update(partBuffer);
      totalSize += partBuffer.length;
    }
  } finally {
    await writeHandle.close();
  }

  const finalChecksum = hasher.digest("hex");

  // Create CAS file blob
  const blob = await pool.query(
    `INSERT INTO file_blobs (workspace_id, created_by_id, object_key, byte_size, mime_type, checksum, state)
     VALUES ($1, $2, $3, $4, $5, $6, 'ready')
     ON CONFLICT (workspace_id, object_key) DO UPDATE SET state = 'ready'
     RETURNING id`,
    [workspace.id, req.userId, objectKey, totalSize, input.mimeType || "application/octet-stream", finalChecksum],
  );

  const fileInsert = await pool.query(
    `INSERT INTO files (workspace_id, folder_id, uploaded_by, name, mime_type, size, storage_key, blob_id, checksum, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ready')
     RETURNING id, name, mime_type, size, created_at, updated_at`,
    [workspace.id, input.folderId ?? null, req.userId, input.fileName, input.mimeType || "application/octet-stream", totalSize, objectKey, blob.rows[0].id, finalChecksum],
  );

  await pool.query("UPDATE workspaces SET storage_used = storage_used + $1, updated_at = now() WHERE id = $2", [totalSize, workspace.id]);
  await pool.query("DELETE FROM s3_multipart_uploads WHERE id = $1", [uploadRecord.rows[0].id]);
  await fs.rm(chunkDir, { recursive: true, force: true }).catch(() => undefined);

  res.status(201).json({ deduplicated: false, file: fileResponse(fileInsert.rows[0]) });
}));

app.delete("/api/files/multipart/:uploadId", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const uploadId = String(req.params.uploadId);
  await pool.query("DELETE FROM s3_multipart_uploads WHERE upload_id = $1 AND workspace_id = $2", [uploadId, workspace.id]);
  const chunkDir = path.join(config.uploadDir, "chunks", uploadId);
  await fs.rm(chunkDir, { recursive: true, force: true }).catch(() => undefined);
  res.status(204).end();
}));

app.post("/api/files", requireAuth, upload.single("file"), asyncRoute(async (req: AuthenticatedRequest, res) => {
  if (!req.file) return res.status(400).json({ message: "Choose a file to upload." });
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const folderId = req.body.folderId ? idSchema.parse(req.body.folderId) : null;
  if (folderId && !(await assertFolderInWorkspace(folderId, workspace.id))) {
    return res.status(404).json({ message: "Destination folder not found." });
  }
  if (Number(workspace.storage_used) + req.file.size > Number(workspace.storage_limit)) {
    return res.status(413).json({ message: "This upload would exceed your workspace storage limit." });
  }

  await fs.mkdir(config.uploadDir, { recursive: true });
  const storageKey = `${crypto.randomUUID()}-${path.extname(req.file.originalname).slice(0, 20)}`;
  const diskPath = safeFilePath(storageKey);
  await fs.writeFile(diskPath, req.file.buffer, { flag: "wx" });
  try {
    const result = await pool.query(
      `INSERT INTO files (workspace_id, folder_id, uploaded_by, name, mime_type, size, storage_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, mime_type, size, created_at, updated_at`,
      [workspace.id, folderId, req.userId, req.file.originalname.slice(0, 255), req.file.mimetype || "application/octet-stream", req.file.size, storageKey],
    );
    await pool.query("UPDATE workspaces SET storage_used = storage_used + $1, updated_at = now() WHERE id = $2", [req.file.size, workspace.id]);
    void indexSemanticFile({ workspaceId: workspace.id, fileId: result.rows[0].id, fileName: req.file.originalname, mimeType: req.file.mimetype || "application/octet-stream", content: req.file.buffer }).catch((error) => console.warn("Semantic indexing skipped:", error.message));
    void indexFullTextFile({ workspaceId: workspace.id, fileId: result.rows[0].id, fileName: req.file.originalname, mimeType: req.file.mimetype || "application/octet-stream", content: req.file.buffer }).catch((error) => console.warn("Full-text indexing skipped:", error.message));
    res.status(201).json({ file: fileResponse(result.rows[0]) });
  } catch (error: any) {
    await fs.unlink(diskPath).catch(() => undefined);
    if (error.code === "23505") return res.status(409).json({ message: "A file with that name already exists here." });
    throw error;
  }
}));

app.get("/api/files/:id/download", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const fileId = idSchema.parse(req.params.id);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const result = await pool.query(
    "SELECT name, storage_key FROM files WHERE id = $1 AND workspace_id = $2",
    [fileId, workspace.id],
  );
  const file = result.rows[0];
  if (!file) return res.status(404).json({ message: "File not found." });
  res.download(safeFilePath(file.storage_key), file.name);
}));

app.get("/api/files/:id/content", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const fileId = idSchema.parse(req.params.id);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const result = await pool.query(
    "SELECT name, mime_type, storage_key FROM files WHERE id = $1 AND workspace_id = $2",
    [fileId, workspace.id],
  );
  const file = result.rows[0];
  if (!file) return res.status(404).json({ message: "File not found." });
  res.setHeader("Content-Type", file.mime_type || "application/octet-stream");
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`);
  res.sendFile(safeFilePath(file.storage_key));
}));

app.delete("/api/files/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const fileId = idSchema.parse(req.params.id);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const result = await pool.query(
    "DELETE FROM files WHERE id = $1 AND workspace_id = $2 RETURNING storage_key, size",
    [fileId, workspace.id],
  );
  const file = result.rows[0];
  if (!file) return res.status(404).json({ message: "File not found." });
  void deindexSemanticFile(workspace.id, fileId).catch(() => undefined);
  void deindexFullTextFile(workspace.id, fileId).catch(() => undefined);
  await pool.query("UPDATE workspaces SET storage_used = GREATEST(storage_used - $1, 0), updated_at = now() WHERE id = $2", [file.size, workspace.id]);
  await fs.unlink(safeFilePath(file.storage_key)).catch(() => undefined);
  res.status(204).end();
}));

app.post("/api/shares", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = shareSchema.parse(req.body);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const file = await pool.query("SELECT id, name FROM files WHERE id = $1 AND workspace_id = $2", [input.fileId, workspace.id]);
  if (!file.rowCount) return res.status(404).json({ message: "File not found." });
  const passwordHash = input.password ? await bcrypt.hash(input.password, 12) : null;
  const token = crypto.randomBytes(12).toString("base64url");
  const result = await pool.query(
    `INSERT INTO share_links (workspace_id, file_id, created_by, token, password_hash, expires_at, max_downloads)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, token, expires_at, max_downloads, created_at`,
    [workspace.id, input.fileId, req.userId, token, passwordHash, input.expiresAt ?? null, input.maxDownloads ?? null],
  );
  res.status(201).json({ share: { ...result.rows[0], url: `${config.clientUrl}/shared/${token}`, fileName: file.rows[0].name } });
}));

app.get("/api/upload-links", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  const result = await pool.query(
    `SELECT u.id, u.name, u.token, u.folder_id, f.name AS folder_name, u.max_files, u.max_file_size,
            u.allowed_mime_types, u.files_uploaded, (u.password_hash IS NOT NULL) AS requires_password,
            u.expires_at, u.is_active, u.created_at
     FROM upload_links u LEFT JOIN folders f ON f.id = u.folder_id
     WHERE u.workspace_id = $1 ORDER BY u.created_at DESC`, [workspace.id],
  );
  res.json({ uploadLinks: result.rows.map((link) => ({ ...link, url: `${config.clientUrl}/upload/${link.token}` })) });
}));

app.post("/api/upload-links", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = uploadLinkSchema.parse(req.body);
  const workspace = await currentWorkspace(req, res);
  if (!workspace) return;
  if (input.folderId && !(await assertFolderInWorkspace(input.folderId, workspace.id))) return res.status(404).json({ message: "Destination folder not found." });
  const token = crypto.randomBytes(12).toString("base64url");
  const passwordHash = input.password ? await bcrypt.hash(input.password, 12) : null;
  const result = await pool.query(
    `INSERT INTO upload_links (workspace_id, user_id, folder_id, token, name, max_files, max_file_size, allowed_mime_types, password_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
     RETURNING id, token, name, max_files, max_file_size, allowed_mime_types, files_uploaded, expires_at, is_active, created_at`,
    [workspace.id, req.userId, input.folderId ?? null, token, input.name, input.maxFiles ?? null, input.maxFileSize ?? null, JSON.stringify(input.allowedMimeTypes ?? null), passwordHash, input.expiresAt ?? null],
  );
  res.status(201).json({ uploadLink: { ...result.rows[0], url: `${config.clientUrl}/upload/${token}` } });
}));

app.post("/api/upload-links/:id/revoke", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query("UPDATE upload_links SET is_active = false, updated_at = now() WHERE id = $1 AND workspace_id = $2 RETURNING id", [id, workspace.id]);
  if (!result.rowCount) return res.status(404).json({ message: "Upload link not found." });
  res.status(204).end();
}));

app.get("/api/tracked-links", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query(
    `SELECT t.id, t.token, t.name, t.description, t.access, t.require_email, t.expires_at, t.valid_from, t.valid_until, t.max_views, t.view_count, t.download_count, t.is_active, t.created_at,
            f.name AS file_name
     FROM tracked_links t INNER JOIN files f ON f.id = t.file_id
     WHERE t.workspace_id = $1 ORDER BY t.created_at DESC`, [workspace.id],
  );
  res.json({ trackedLinks: result.rows.map((link) => ({ ...link, url: `${config.clientUrl}/t/${link.token}` })) });
}));

app.post("/api/tracked-links", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const input = trackedLinkSchema.parse(req.body); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  if (input.validFrom && input.validUntil && new Date(input.validFrom) >= new Date(input.validUntil)) return res.status(400).json({ message: "The end of the access window must be after its start." });
  const file = await pool.query("SELECT id FROM files WHERE id = $1 AND workspace_id = $2", [input.fileId, workspace.id]);
  if (!file.rowCount) return res.status(404).json({ message: "File not found." });
  const token = crypto.randomBytes(12).toString("base64url"); const passwordHash = input.password ? await bcrypt.hash(input.password, 12) : null;
  const result = await pool.query(
    `INSERT INTO tracked_links (workspace_id, user_id, file_id, token, name, description, access, password_hash, require_email, expires_at, valid_from, valid_until, max_views)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING id, token, name, description, access, require_email, expires_at, valid_from, valid_until, max_views, view_count, download_count, is_active, created_at`,
    [workspace.id, req.userId, input.fileId, token, input.name, input.description ?? null, input.access, passwordHash, input.requireEmail, input.expiresAt ?? null, input.validFrom ?? null, input.validUntil ?? null, input.maxViews ?? null],
  );
  res.status(201).json({ trackedLink: { ...result.rows[0], url: `${config.clientUrl}/t/${token}` } });
}));

app.patch("/api/tracked-links/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const input = trackedLinkUpdateSchema.parse(req.body); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const fields: [string, unknown][] = [["name", input.name], ["description", input.description], ["access", input.access], ["require_email", input.requireEmail], ["expires_at", input.expiresAt], ["valid_from", input.validFrom], ["valid_until", input.validUntil], ["max_views", input.maxViews], ["is_active", input.isActive]];
  if (input.password !== undefined) fields.push(["password_hash", input.password ? await bcrypt.hash(input.password, 12) : null]);
  const supplied = fields.filter(([, value]) => value !== undefined);
  if (!supplied.length) return res.status(400).json({ message: "Provide one or more fields to update." });
  const values = supplied.map(([, value]) => value); const sets = supplied.map(([field], index) => `${field} = $${index + 1}`);
  values.push(id, workspace.id);
  const result = await pool.query(`UPDATE tracked_links SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length - 1} AND workspace_id = $${values.length} RETURNING id`, values);
  if (!result.rowCount) return res.status(404).json({ message: "Tracked link not found." }); res.status(204).end();
}));

app.delete("/api/tracked-links/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query("DELETE FROM tracked_links WHERE id = $1 AND workspace_id = $2 RETURNING id", [id, workspace.id]);
  if (!result.rowCount) return res.status(404).json({ message: "Tracked link not found." }); res.status(204).end();
}));

app.get("/api/tracked-links/:id/analytics", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const ownership = await pool.query("SELECT id FROM tracked_links WHERE id = $1 AND workspace_id = $2", [id, workspace.id]);
  if (!ownership.rowCount) return res.status(404).json({ message: "Tracked link not found." });
  const [summary, events] = await Promise.all([
    pool.query(`SELECT count(*) FILTER (WHERE event_type = 'view')::int AS views, count(*) FILTER (WHERE event_type = 'download')::int AS downloads, count(DISTINCT visitor_id)::int AS visitors FROM tracked_link_events WHERE tracked_link_id = $1`, [id]),
    pool.query(`SELECT event_type, timestamp, email, country, city, browser, os, device_type, referrer FROM tracked_link_events WHERE tracked_link_id = $1 ORDER BY timestamp DESC LIMIT 100`, [id]),
  ]);
  res.json({ summary: summary.rows[0], events: events.rows });
}));

app.get("/api/public/tracked-links/:token", asyncRoute(async (req, res) => {
  const link = await getPublicTrackedLink(req.params.token); if (trackedLinkIsUnavailable(link)) return res.status(404).json({ message: "This tracked link is unavailable." });
  res.json({ trackedLink: { name: link.name, description: link.description, fileName: link.file_name, mimeType: link.mime_type, size: Number(link.size), access: link.access, requiresPassword: Boolean(link.password_hash), requiresEmail: link.require_email, expiresAt: link.expires_at } });
}));

app.post("/api/public/tracked-links/:token/access", asyncRoute(async (req, res) => {
  const link = await getPublicTrackedLink(req.params.token); if (trackedLinkIsUnavailable(link)) return res.status(404).json({ message: "This tracked link is unavailable." });
  const input = z.object({ password: z.string().max(100).optional(), email: z.string().email().optional() }).parse(req.body);
  if (link.require_email && !input.email) return res.status(400).json({ message: "Email is required to access this link." });
  if (link.password_hash && !(input.password && await bcrypt.compare(input.password, link.password_hash))) return res.status(401).json({ message: "The tracked-link password is incorrect." });
  const visitorId = crypto.randomBytes(12).toString("base64url");
  await pool.query("INSERT INTO tracked_link_events (tracked_link_id, event_type, visitor_id, email, user_agent, referrer) VALUES ($1, 'view', $2, $3, $4, $5)", [link.id, visitorId, input.email ?? null, req.header("user-agent") ?? null, req.header("referer") ?? null]);
  await pool.query("UPDATE tracked_links SET view_count = view_count + 1, last_accessed_at = now() WHERE id = $1", [link.id]);
  const accessToken = jwt.sign({ scope: "tracked-download", token: link.token, visitorId }, config.jwtSecret, { subject: link.id, expiresIn: "30m" });
  res.json({ downloadUrl: `/api/public/tracked-links/${link.token}/download?access=${encodeURIComponent(accessToken)}` });
}));

app.get("/api/public/tracked-links/:token/download", asyncRoute(async (req, res) => {
  const link = await getPublicTrackedLink(req.params.token); if (trackedLinkIsUnavailable(link)) return res.status(404).json({ message: "This tracked link is unavailable." });
  try { const payload = jwt.verify(String(req.query.access ?? ""), config.jwtSecret) as jwt.JwtPayload; if (payload.scope !== "tracked-download" || payload.sub !== link.id || payload.token !== link.token) throw new Error("Invalid access"); await pool.query("INSERT INTO tracked_link_events (tracked_link_id, event_type, visitor_id, user_agent, referrer) VALUES ($1, 'download', $2, $3, $4)", [link.id, payload.visitorId ?? null, req.header("user-agent") ?? null, req.header("referer") ?? null]); } catch { return res.status(401).json({ message: "Access this tracked link before downloading." }); }
  await pool.query("UPDATE tracked_links SET download_count = download_count + 1, last_accessed_at = now() WHERE id = $1", [link.id]);
  res.download(safeFilePath(link.storage_key), link.file_name);
}));

app.delete("/api/upload-links/:id", requireAuth, asyncRoute(async (req: AuthenticatedRequest, res) => {
  const id = idSchema.parse(req.params.id); const workspace = await currentWorkspace(req, res); if (!workspace) return;
  const result = await pool.query("DELETE FROM upload_links WHERE id = $1 AND workspace_id = $2 RETURNING id", [id, workspace.id]);
  if (!result.rowCount) return res.status(404).json({ message: "Upload link not found." });
  res.status(204).end();
}));

app.get("/api/public/upload-links/:token", asyncRoute(async (req, res) => {
  const link = await getPublicUploadLink(req.params.token);
  if (uploadLinkIsUnavailable(link)) return res.status(404).json({ message: "This upload link is unavailable." });
  res.json({ uploadLink: { name: link.name, requiresPassword: Boolean(link.password_hash), maxFiles: link.max_files, filesUploaded: link.files_uploaded, maxFileSize: link.max_file_size, allowedMimeTypes: link.allowed_mime_types, expiresAt: link.expires_at } });
}));

app.post("/api/public/upload-links/:token/access", asyncRoute(async (req, res) => {
  const link = await getPublicUploadLink(req.params.token);
  if (uploadLinkIsUnavailable(link)) return res.status(404).json({ message: "This upload link is unavailable." });
  const input = z.object({ password: z.string().max(100).optional() }).parse(req.body);
  if (link.password_hash && !(input.password && await bcrypt.compare(input.password, link.password_hash))) return res.status(401).json({ message: "The upload password is incorrect." });
  const accessToken = jwt.sign({ scope: "upload-link", token: link.token }, config.jwtSecret, { subject: link.id, expiresIn: "30m" });
  res.json({ accessToken });
}));

app.post("/api/public/upload-links/:token/files", upload.single("file"), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ message: "Choose a file to upload." });
  const link = await getPublicUploadLink(req.params.token);
  if (uploadLinkIsUnavailable(link)) return res.status(404).json({ message: "This upload link is unavailable." });
  try {
    const payload = jwt.verify(req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "", config.jwtSecret) as jwt.JwtPayload;
    if (payload.scope !== "upload-link" || payload.sub !== link.id || payload.token !== link.token) throw new Error("Invalid upload access");
  } catch { return res.status(401).json({ message: "Enter the upload-link password before uploading." }); }
  if (link.max_file_size !== null && req.file.size > Number(link.max_file_size)) return res.status(413).json({ message: "This file exceeds the upload link's size limit." });
  const allowed = Array.isArray(link.allowed_mime_types) ? link.allowed_mime_types : [];
  if (allowed.length && !allowed.includes(req.file.mimetype)) return res.status(415).json({ message: "This file type is not accepted by the upload link." });
  if (Number(link.storage_used) + req.file.size > Number(link.storage_limit)) return res.status(413).json({ message: "This upload would exceed the workspace storage limit." });
  await fs.mkdir(config.uploadDir, { recursive: true });
  const storageKey = `${crypto.randomUUID()}-${path.extname(req.file.originalname).slice(0, 20)}`; const diskPath = safeFilePath(storageKey);
  await fs.writeFile(diskPath, req.file.buffer, { flag: "wx" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const fresh = await client.query("SELECT files_uploaded, max_files FROM upload_links WHERE id = $1 FOR UPDATE", [link.id]);
    if (!fresh.rowCount || (fresh.rows[0].max_files !== null && fresh.rows[0].files_uploaded >= fresh.rows[0].max_files)) throw new Error("UPLOAD_LIMIT_REACHED");
    const inserted = await client.query(`INSERT INTO files (workspace_id, folder_id, uploaded_by, name, mime_type, size, storage_key) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, name, mime_type, size, created_at, updated_at`, [link.workspace_id, link.folder_id, link.user_id, req.file.originalname.slice(0, 255), req.file.mimetype || "application/octet-stream", req.file.size, storageKey]);
    await client.query("UPDATE upload_links SET files_uploaded = files_uploaded + 1, updated_at = now() WHERE id = $1", [link.id]);
    await client.query("UPDATE workspaces SET storage_used = storage_used + $1, updated_at = now() WHERE id = $2", [req.file.size, link.workspace_id]);
    await client.query("COMMIT");
    void indexSemanticFile({ workspaceId: link.workspace_id, fileId: inserted.rows[0].id, fileName: req.file.originalname, mimeType: req.file.mimetype || "application/octet-stream", content: req.file.buffer }).catch((error) => console.warn("Semantic indexing skipped:", error.message));
    void indexFullTextFile({ workspaceId: link.workspace_id, fileId: inserted.rows[0].id, fileName: req.file.originalname, mimeType: req.file.mimetype || "application/octet-stream", content: req.file.buffer }).catch((error) => console.warn("Full-text indexing skipped:", error.message));
    res.status(201).json({ file: fileResponse(inserted.rows[0]) });
  } catch (error: any) {
    await client.query("ROLLBACK"); await fs.unlink(diskPath).catch(() => undefined);
    if (error.message === "UPLOAD_LIMIT_REACHED") return res.status(409).json({ message: "This upload link has reached its file limit." });
    if (error.code === "23505") return res.status(409).json({ message: "A file with that name already exists in the destination." });
    throw error;
  } finally { client.release(); }
}));

app.get("/api/shares/:token", asyncRoute(async (req, res) => {
  const link = await getPublicLink(req.params.token);
  if (linkIsUnavailable(link)) return res.status(404).json({ message: "This share link is unavailable." });
  res.json({
    share: {
      token: link.token,
      fileName: link.name,
      mimeType: link.mime_type,
      size: Number(link.size),
      requiresPassword: Boolean(link.password_hash),
      expiresAt: link.expires_at,
      downloadsRemaining: link.max_downloads === null ? null : link.max_downloads - link.download_count,
    },
  });
}));

app.post("/api/shares/:token/access", asyncRoute(async (req, res) => {
  const link = await getPublicLink(req.params.token);
  if (linkIsUnavailable(link)) return res.status(404).json({ message: "This share link is unavailable." });
  const input = z.object({ password: z.string().max(100).optional() }).parse(req.body);
  if (link.password_hash && !(input.password && await bcrypt.compare(input.password, link.password_hash))) {
    return res.status(401).json({ message: "The share password is incorrect." });
  }
  const accessToken = jwt.sign({ scope: "share-download", token: link.token }, config.jwtSecret, { subject: link.file_id, expiresIn: "10m" });
  res.json({ downloadUrl: `/api/shares/${link.token}/download?access=${encodeURIComponent(accessToken)}` });
}));

app.get("/api/shares/:token/download", asyncRoute(async (req, res) => {
  const link = await getPublicLink(req.params.token);
  if (linkIsUnavailable(link)) return res.status(404).json({ message: "This share link is unavailable." });
  if (link.password_hash) {
    try {
      const payload = jwt.verify(String(req.query.access ?? ""), config.jwtSecret) as jwt.JwtPayload;
      if (payload.scope !== "share-download" || payload.sub !== link.file_id || payload.token !== link.token) throw new Error("Invalid share access");
    } catch {
      return res.status(401).json({ message: "Enter the share password before downloading." });
    }
  }
  await pool.query("UPDATE share_links SET download_count = download_count + 1 WHERE id = $1", [link.id]);
  res.download(safeFilePath(link.storage_key), link.name);
}));

app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof z.ZodError) return res.status(400).json({ message: error.issues[0]?.message ?? "Invalid request." });
  if (error instanceof multer.MulterError) return res.status(400).json({ message: error.code === "LIMIT_FILE_SIZE" ? "Files must be 100 MB or smaller." : error.message });
  console.error(error);
  res.status(500).json({ message: "Something went wrong. Please try again." });
});

await fs.mkdir(config.uploadDir, { recursive: true });
app.listen(config.port, () => console.log(`Locker API listening on http://localhost:${config.port}`));
