/* ────────────────────────────────────────────────────────────
   Locker API client – complete surface for the PERN backend
   ──────────────────────────────────────────────────────────── */

// ── Types ────────────────────────────────────────────────────

export type User = { id: string; name: string; email: string; image?: string };

export type Workspace = {
  id: string;
  name: string;
  slug: string;
  storageUsed: number;
  storageLimit: number;
  role?: string;
};

export type Folder = {
  id: string;
  type: "folder";
  name: string;
  color: string | null;
  createdAt: string;
  updatedAt: string;
};

export type LockerFile = {
  id: string;
  type: "file";
  name: string;
  mimeType: string;
  size: number;
  createdAt: string;
  updatedAt: string;
};

export type SearchResult = LockerFile & {
  searchScore: number | null;
  searchType: "semantic" | "fulltext" | "filename";
  snippet: string | null;
};

export type LockerTag = {
  id: string;
  name: string;
  slug: string;
  color: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Session = { token: string; user: User; workspace: Workspace | null };
export type BrowserData = { folders: Folder[]; files: LockerFile[]; breadcrumbs: { id: string; name: string }[] };

export type AssistantConversation = { id: string; title: string; createdAt: string; updatedAt: string };
export type AssistantMessage = {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  createdAt: string;
};

export type TerminalSession = { sessionId: string; cwd: string; expiresAt: string };
export type TerminalResult = { cwd: string; output: string; exitCode: number };

export type Member = {
  userId: string;
  role: string;
  joinedAt: string;
  name: string;
  email: string;
  image: string | null;
};

export type Invite = {
  id: string;
  email: string;
  role: string;
  token: string;
  status: string;
  expires_at: string;
  created_at: string;
  url: string;
};

export type InviteInfo = {
  email: string;
  role: string;
  workspaceName: string;
  expiresAt: string;
};

export type LockerNotification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  data: Record<string, unknown> | null;
  read: boolean;
  createdAt: string;
};

export type UploadLink = {
  id: string;
  name: string;
  token: string;
  folder_id: string | null;
  folder_name: string | null;
  max_files: number | null;
  max_file_size: number | null;
  allowed_mime_types: string[] | null;
  files_uploaded: number;
  requires_password: boolean;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
  url: string;
};

export type TrackedLink = {
  id: string;
  token: string;
  name: string;
  description: string | null;
  access: "view" | "download";
  require_email: boolean;
  expires_at: string | null;
  valid_from: string | null;
  valid_until: string | null;
  max_views: number | null;
  view_count: number;
  download_count: number;
  is_active: boolean;
  created_at: string;
  file_name: string;
  url: string;
};

export type TrackedLinkEvent = {
  event_type: "view" | "download";
  timestamp: string;
  email: string | null;
  country: string | null;
  city: string | null;
  browser: string | null;
  os: string | null;
  device_type: string | null;
  referrer: string | null;
};

export type TrackedLinkAnalytics = {
  summary: { views: number; downloads: number; visitors: number };
  events: TrackedLinkEvent[];
};

export type Store = {
  id: string;
  name: string;
  provider: "local" | "s3" | "r2" | "vercel_blob";
  credentialSource: string;
  writeMode: string;
  ingestMode: string;
  config: Record<string, unknown>;
  status: string;
  hasCredentials: boolean;
  isPrimary: boolean;
  createdAt: string;
  updatedAt: string;
};

export type KnowledgeBase = {
  id: string;
  name: string;
  description: string | null;
  model: string | null;
  tagCount?: number;
  ingestedFileCount?: number;
  createdAt: string;
  updatedAt: string;
};

export type KnowledgeBaseDetail = KnowledgeBase & {
  schemaPrompt: string | null;
};

export type KnowledgeBaseSource = {
  fileId: string;
  name: string;
  mimeType: string;
  size: number;
  status: string;
  errorMessage: string | null;
  updatedAt: string;
};

export type Transcription = {
  id: string;
  status: "pending" | "processing" | "ready" | "failed";
  content: string | null;
  provider: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
} | null;

export type PublicUploadLinkInfo = {
  name: string;
  requiresPassword: boolean;
  maxFiles: number | null;
  filesUploaded: number;
  maxFileSize: number | null;
  allowedMimeTypes: string[] | null;
  expiresAt: string | null;
};

export type PublicTrackedLinkInfo = {
  name: string;
  description: string | null;
  fileName: string;
  mimeType: string;
  size: number;
  access: "view" | "download";
  requiresPassword: boolean;
  requiresEmail: boolean;
  expiresAt: string | null;
};

// ── Request helpers ──────────────────────────────────────────

const apiUrl = (import.meta.env.VITE_API_URL ?? "http://localhost:4000/api").replace(/\/$/, "");
export const apiOrigin = apiUrl.replace(/\/api$/, "");

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function request<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(`${apiUrl}${path}`, { ...options, headers });
  const text = await response.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!response.ok) throw new ApiError(data?.message ?? "Request failed.", response.status);
  return data as T;
}

// ── API surface ──────────────────────────────────────────────

export const api = {
  // ── Auth & Account Settings ─────────────────────────────────
  register: (data: { name: string; email: string; password: string }) =>
    request<Session>("/auth/register", { method: "POST", body: JSON.stringify(data) }),
  login: (data: { email: string; password: string }) =>
    request<Session>("/auth/login", { method: "POST", body: JSON.stringify(data) }),
  me: (token: string) => request<Omit<Session, "token">>("/auth/me", {}, token),
  updateProfile: (token: string, data: { name?: string; email?: string }) =>
    request<{ user: User }>("/users/me", { method: "PATCH", body: JSON.stringify(data) }, token),
  changePassword: (token: string, data: { currentPassword: string; newPassword: string }) =>
    request<void>("/users/change-password", { method: "POST", body: JSON.stringify(data) }, token),
  deleteAccount: (token: string) =>
    request<void>("/users/me", { method: "DELETE" }, token),

  // ── Workspaces ──────────────────────────────────────────────
  workspaces: (token: string) =>
    request<{ workspaces: Workspace[] }>("/workspaces", {}, token),
  createWorkspace: (token: string, name: string) =>
    request<{ workspace: Workspace }>("/workspaces", { method: "POST", body: JSON.stringify({ name }) }, token),
  currentWorkspace: (token: string) =>
    request<{ workspace: Workspace }>("/workspaces/current", {}, token),

  // ── Members ─────────────────────────────────────────────────
  members: (token: string) =>
    request<{ members: Member[] }>("/members", {}, token),
  updateMember: (token: string, userId: string, role: string) =>
    request<{ member: { user_id: string; role: string } }>(`/members/${userId}`, { method: "PATCH", body: JSON.stringify({ role }) }, token),
  removeMember: (token: string, userId: string) =>
    request<void>(`/members/${userId}`, { method: "DELETE" }, token),

  // ── Invites ─────────────────────────────────────────────────
  invites: (token: string) =>
    request<{ invites: Invite[] }>("/members/invites", {}, token),
  createInvite: (token: string, data: { email: string; role?: string }) =>
    request<{ invite: Invite }>("/members/invites", { method: "POST", body: JSON.stringify(data) }, token),
  revokeInvite: (token: string, id: string) =>
    request<void>(`/members/invites/${id}/revoke`, { method: "POST" }, token),
  inviteInfo: (token: string, inviteToken: string) =>
    request<{ invite: InviteInfo }>(`/invites/${inviteToken}`, {}, token),
  acceptInvite: (token: string, inviteToken: string) =>
    request<void>(`/invites/${inviteToken}/accept`, { method: "POST" }, token),

  // ── Notifications ───────────────────────────────────────────
  notifications: (token: string, limit = 50) =>
    request<{ notifications: LockerNotification[] }>(`/notifications?limit=${limit}`, {}, token),
  unreadCount: (token: string) =>
    request<{ count: number }>("/notifications/unread-count", {}, token),
  markRead: (token: string, id: string) =>
    request<void>(`/notifications/${id}/read`, { method: "POST" }, token),
  markAllRead: (token: string) =>
    request<void>("/notifications/read-all", { method: "POST" }, token),

  // ── Items / Browse ──────────────────────────────────────────
  items: (token: string, parentId: string | null, search: string) => {
    const params = new URLSearchParams();
    if (parentId) params.set("parentId", parentId);
    if (search) params.set("search", search);
    const suffix = params.size ? `?${params}` : "";
    return request<BrowserData>(`/items${suffix}`, {}, token);
  },
  search: (token: string, query: string) =>
    request<{ results: SearchResult[] }>(`/search?${new URLSearchParams({ query })}`, {}, token),

  // ── Folders ─────────────────────────────────────────────────
  createFolder: (token: string, data: { name: string; parentId: string | null }) =>
    request<{ folder: Folder }>("/folders", { method: "POST", body: JSON.stringify(data) }, token),
  updateFolder: (token: string, id: string, data: { name?: string; parentId?: string | null }) =>
    request<{ folder: Folder }>(`/folders/${id}`, { method: "PATCH", body: JSON.stringify(data) }, token),
  deleteFolder: (token: string, id: string) =>
    request<void>(`/folders/${id}`, { method: "DELETE" }, token),

  // ── Files & Multipart ──────────────────────────────────────
  upload: (token: string, file: File, folderId: string | null) => {
    const form = new FormData();
    form.set("file", file);
    if (folderId) form.set("folderId", folderId);
    return request<{ file: LockerFile }>("/files", { method: "POST", body: form }, token);
  },
  initiateMultipart: (token: string, data: { fileName: string; size: number; mimeType?: string; folderId?: string | null; checksum?: string }) =>
    request<{ uploadId?: string; objectKey?: string; deduplicated: boolean; chunkSize?: number; file?: LockerFile }>("/files/multipart/initiate", { method: "POST", body: JSON.stringify(data) }, token),
  uploadPart: (token: string, uploadId: string, partNumber: number, chunk: Blob) => {
    const form = new FormData();
    form.set("chunk", chunk);
    form.set("partNumber", String(partNumber));
    return request<{ partNumber: number; etag: string; size: number }>(`/files/multipart/${uploadId}/parts`, { method: "POST", body: form }, token);
  },
  completeMultipart: (token: string, uploadId: string, data: { fileName: string; folderId?: string | null; mimeType?: string; checksum?: string }) =>
    request<{ deduplicated: boolean; file: LockerFile }>(`/files/multipart/${uploadId}/complete`, { method: "POST", body: JSON.stringify(data) }, token),
  abortMultipart: (token: string, uploadId: string) =>
    request<void>(`/files/multipart/${uploadId}`, { method: "DELETE" }, token),
  updateFile: (token: string, id: string, data: { name?: string; folderId?: string | null }) =>
    request<{ file: LockerFile }>(`/files/${id}`, { method: "PATCH", body: JSON.stringify(data) }, token),
  deleteFile: (token: string, id: string) => request<void>(`/files/${id}`, { method: "DELETE" }, token),
  download: async (token: string, file: LockerFile) => {
    const response = await fetch(`${apiUrl}/files/${file.id}/download`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new ApiError(data.message ?? "Download failed.", response.status);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    URL.revokeObjectURL(url);
  },
  readFile: async (token: string, file: LockerFile) => {
    const response = await fetch(`${apiUrl}/files/${file.id}/content`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new ApiError(data.message ?? "Could not load this file.", response.status);
    }
    return response.blob();
  },

  // ── Tags ────────────────────────────────────────────────────
  tags: (token: string) => request<{ tags: LockerTag[] }>("/tags", {}, token),
  createTag: (token: string, data: { name: string; color?: string }) =>
    request<{ tag: LockerTag }>("/tags", { method: "POST", body: JSON.stringify(data) }, token),
  updateTag: (token: string, id: string, data: { name?: string; color?: string | null }) =>
    request<{ tag: LockerTag }>(`/tags/${id}`, { method: "PATCH", body: JSON.stringify(data) }, token),
  deleteTag: (token: string, id: string) =>
    request<void>(`/tags/${id}`, { method: "DELETE" }, token),
  fileTags: (token: string, fileId: string) => request<{ tags: LockerTag[] }>(`/files/${fileId}/tags`, {}, token),
  setFileTags: (token: string, fileId: string, tagIds: string[]) =>
    request<void>(`/files/${fileId}/tags`, { method: "PUT", body: JSON.stringify({ tagIds }) }, token),

  // ── Share links ─────────────────────────────────────────────
  createShare: (token: string, data: { fileId: string; password?: string; expiresAt?: string; maxDownloads?: number }) =>
    request<{ share: { url: string } }>("/shares", { method: "POST", body: JSON.stringify(data) }, token),
  publicShare: (token: string) =>
    request<{ share: { fileName: string; mimeType: string; size: number; requiresPassword: boolean; expiresAt: string | null; downloadsRemaining: number | null } }>(`/shares/${token}`),
  accessShare: (token: string, password?: string) =>
    request<{ downloadUrl: string }>(`/shares/${token}/access`, { method: "POST", body: JSON.stringify({ password }) }),

  // ── Upload links ────────────────────────────────────────────
  uploadLinks: (token: string) =>
    request<{ uploadLinks: UploadLink[] }>("/upload-links", {}, token),
  createUploadLink: (token: string, data: { name: string; folderId?: string | null; maxFiles?: number; maxFileSize?: number; allowedMimeTypes?: string[]; password?: string; expiresAt?: string }) =>
    request<{ uploadLink: UploadLink }>("/upload-links", { method: "POST", body: JSON.stringify(data) }, token),
  revokeUploadLink: (token: string, id: string) =>
    request<void>(`/upload-links/${id}/revoke`, { method: "POST" }, token),
  deleteUploadLink: (token: string, id: string) =>
    request<void>(`/upload-links/${id}`, { method: "DELETE" }, token),

  // ── Upload links (public) ───────────────────────────────────
  publicUploadLink: (uploadToken: string) =>
    request<{ uploadLink: PublicUploadLinkInfo }>(`/public/upload-links/${uploadToken}`),
  accessUploadLink: (uploadToken: string, password?: string) =>
    request<{ accessToken: string }>(`/public/upload-links/${uploadToken}/access`, { method: "POST", body: JSON.stringify({ password }) }),
  publicUploadFile: (uploadToken: string, accessToken: string, file: File) => {
    const form = new FormData();
    form.set("file", file);
    return request<{ file: LockerFile }>(`/public/upload-links/${uploadToken}/files`, { method: "POST", body: form }, accessToken);
  },

  // ── Tracked links ───────────────────────────────────────────
  trackedLinks: (token: string) =>
    request<{ trackedLinks: TrackedLink[] }>("/tracked-links", {}, token),
  createTrackedLink: (token: string, data: { fileId: string; name: string; description?: string; access?: string; password?: string; requireEmail?: boolean; expiresAt?: string; validFrom?: string; validUntil?: string; maxViews?: number }) =>
    request<{ trackedLink: TrackedLink }>("/tracked-links", { method: "POST", body: JSON.stringify(data) }, token),
  updateTrackedLink: (token: string, id: string, data: Record<string, unknown>) =>
    request<void>(`/tracked-links/${id}`, { method: "PATCH", body: JSON.stringify(data) }, token),
  deleteTrackedLink: (token: string, id: string) =>
    request<void>(`/tracked-links/${id}`, { method: "DELETE" }, token),
  trackedLinkAnalytics: (token: string, id: string) =>
    request<TrackedLinkAnalytics>(`/tracked-links/${id}/analytics`, {}, token),

  // ── Tracked links (public) ──────────────────────────────────
  publicTrackedLink: (linkToken: string) =>
    request<{ trackedLink: PublicTrackedLinkInfo }>(`/public/tracked-links/${linkToken}`),
  accessTrackedLink: (linkToken: string, data: { password?: string; email?: string }) =>
    request<{ downloadUrl: string }>(`/public/tracked-links/${linkToken}/access`, { method: "POST", body: JSON.stringify(data) }),

  // ── Stores ──────────────────────────────────────────────────
  stores: (token: string) =>
    request<{ stores: Store[] }>("/stores", {}, token),
  createStore: (token: string, data: { name: string; provider: string; credentialSource?: string; writeMode?: string; ingestMode?: string; config?: Record<string, unknown>; credentials?: Record<string, unknown> }) =>
    request<{ store: Store }>("/stores", { method: "POST", body: JSON.stringify(data) }, token),
  updateStore: (token: string, id: string, data: Record<string, unknown>) =>
    request<void>(`/stores/${id}`, { method: "PATCH", body: JSON.stringify(data) }, token),
  setPrimaryStore: (token: string, id: string) =>
    request<void>(`/stores/${id}/primary`, { method: "POST" }, token),
  archiveStore: (token: string, id: string) =>
    request<void>(`/stores/${id}/archive`, { method: "POST" }, token),

  // ── Knowledge bases ─────────────────────────────────────────
  knowledgeBases: (token: string) =>
    request<{ knowledgeBases: KnowledgeBase[] }>("/knowledge-bases", {}, token),
  createKnowledgeBase: (token: string, data: { name: string; description?: string; schemaPrompt?: string; tagIds: string[] }) =>
    request<{ knowledgeBase: KnowledgeBaseDetail }>("/knowledge-bases", { method: "POST", body: JSON.stringify(data) }, token),
  knowledgeBase: (token: string, id: string) =>
    request<{ knowledgeBase: KnowledgeBaseDetail; tags: LockerTag[]; sources: KnowledgeBaseSource[] }>(`/knowledge-bases/${id}`, {}, token),
  updateKnowledgeBase: (token: string, id: string, data: { name?: string; description?: string; schemaPrompt?: string; tagIds?: string[] }) =>
    request<void>(`/knowledge-bases/${id}`, { method: "PATCH", body: JSON.stringify(data) }, token),
  deleteKnowledgeBase: (token: string, id: string) =>
    request<void>(`/knowledge-bases/${id}`, { method: "DELETE" }, token),
  ingestKnowledgeBase: (token: string, id: string, fileIds: string[]) =>
    request<{ status: string; message: string }>(`/knowledge-bases/${id}/ingest`, { method: "POST", body: JSON.stringify({ fileIds }) }, token),

  // ── Transcriptions ──────────────────────────────────────────
  transcription: (token: string, fileId: string) =>
    request<{ transcription: Transcription }>(`/transcriptions/${fileId}`, {}, token),
  createTranscription: (token: string, fileId: string) =>
    request<{ transcription: { status: string; content: string } }>(`/transcriptions/${fileId}`, { method: "POST" }, token),
  deleteTranscription: (token: string, fileId: string) =>
    request<void>(`/transcriptions/${fileId}`, { method: "DELETE" }, token),

  // ── Assistant ───────────────────────────────────────────────
  assistantConversations: (token: string) =>
    request<{ conversations: AssistantConversation[] }>("/assistant/conversations", {}, token),
  createAssistantConversation: (token: string, title?: string) =>
    request<{ conversation: AssistantConversation }>("/assistant/conversations", { method: "POST", body: JSON.stringify({ title }) }, token),
  assistantConversation: (token: string, id: string) =>
    request<{ conversation: AssistantConversation; messages: AssistantMessage[] }>(`/assistant/conversations/${id}`, {}, token),
  sendAssistantMessage: (token: string, id: string, content: string, fileIds?: string[]) =>
    request<{ message: AssistantMessage }>(`/assistant/conversations/${id}/messages`, { method: "POST", body: JSON.stringify({ content, fileIds }) }, token),

  // ── Terminal ────────────────────────────────────────────────
  createTerminalSession: (token: string) =>
    request<TerminalSession>("/terminal/sessions", { method: "POST", body: JSON.stringify({}) }, token),
  executeTerminal: (token: string, sessionId: string, command: string) =>
    request<TerminalResult>(`/terminal/sessions/${sessionId}/exec`, { method: "POST", body: JSON.stringify({ command }) }, token),
  closeTerminalSession: (token: string, sessionId: string) =>
    request<void>(`/terminal/sessions/${sessionId}`, { method: "DELETE" }, token),
};
