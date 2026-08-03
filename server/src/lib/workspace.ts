import { pool } from "../db/pool.js";

export async function getWorkspaceForUser(userId: string) {
  const result = await pool.query(
    `SELECT w.*
     FROM workspaces w
     INNER JOIN workspace_members m ON m.workspace_id = w.id
     WHERE m.user_id = $1
     ORDER BY w.created_at ASC
     LIMIT 1`,
    [userId],
  );
  return result.rows[0] ?? null;
}

export async function getMembership(workspaceId: string, userId: string) {
  const result = await pool.query(
    "SELECT workspace_id, user_id, role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2",
    [workspaceId, userId],
  );
  return result.rows[0] ?? null;
}

export async function assertFolderInWorkspace(folderId: string, workspaceId: string) {
  const result = await pool.query(
    "SELECT id FROM folders WHERE id = $1 AND workspace_id = $2",
    [folderId, workspaceId],
  );
  return Boolean(result.rowCount);
}
