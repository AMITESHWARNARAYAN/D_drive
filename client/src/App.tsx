import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  BookOpen,
  Check,
  ChevronRight,
  Cloud,
  Database,
  Download,
  Edit3,
  Eye,
  File,
  FileImage,
  FileText,
  Folder,
  FolderPlus,
  FolderTree,
  HardDrive,
  Info,
  LayoutGrid,
  Link2,
  LoaderCircle,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  Tag as TagIcon,
  Terminal as TerminalIcon,
  Trash2,
  Upload,
  Users,
  X,
  ExternalLink,
  Lock,
  Mail,
  Settings,
  KeyRound,
  User as UserIcon,
} from "lucide-react";
import {
  api,
  apiOrigin,
  ApiError,
  type AssistantConversation,
  type AssistantMessage,
  type BrowserData,
  type Folder as FolderType,
  type Invite,
  type KnowledgeBase,
  type KnowledgeBaseDetail,
  type KnowledgeBaseSource,
  type LockerFile,
  type LockerNotification,
  type LockerTag,
  type Member,
  type PublicTrackedLinkInfo,
  type PublicUploadLinkInfo,
  type SearchResult,
  type Session,
  type Store,
  type TrackedLink,
  type TrackedLinkAnalytics,
  type Transcription,
  type UploadLink,
  type User,
  type Workspace,
} from "./api";

const initialBrowser: BrowserData = { folders: [], files: [], breadcrumbs: [] };

function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** unit).toFixed(unit ? 1 : 0)} ${units[unit]}`;
}

function formatDate(value: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function formatDateTime(value: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function fileIcon(mimeType: string) {
  if (mimeType.startsWith("image/")) return <FileImage aria-hidden="true" />;
  return <FileText aria-hidden="true" />;
}

export default function App() {
  const path = window.location.pathname;
  const shareMatch = path.match(/^\/shared\/([^/]+)$/);
  if (shareMatch) return <PublicShare token={shareMatch[1]} />;

  const uploadMatch = path.match(/^\/upload\/([^/]+)$/);
  if (uploadMatch) return <PublicUpload token={uploadMatch[1]} />;

  const trackedMatch = path.match(/^\/t\/([^/]+)$/);
  if (trackedMatch) return <PublicTrackedLink token={trackedMatch[1]} />;

  const inviteMatch = path.match(/^\/invite\/([^/]+)$/);
  if (inviteMatch) return <InviteAccept token={inviteMatch[1]} />;

  return <LockerApp />;
}

function LockerApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem("pern-locker-token");
    if (!token) {
      setCheckingSession(false);
      return;
    }
    api.me(token)
      .then(({ user, workspace }) => setSession({ token, user, workspace }))
      .catch(() => localStorage.removeItem("pern-locker-token"))
      .finally(() => setCheckingSession(false));
  }, []);

  const startSession = (next: Session) => {
    localStorage.setItem("pern-locker-token", next.token);
    setSession(next);
  };

  const updateWorkspace = (workspace: Workspace) => {
    if (session) setSession({ ...session, workspace });
  };

  const logout = () => {
    localStorage.removeItem("pern-locker-token");
    setSession(null);
  };

  if (checkingSession) return <LoadingScreen label="Opening your locker…" />;
  if (!session) return <AuthScreen onAuthenticated={startSession} />;
  if (!session.workspace) return <div className="fatal-state">Your account does not have a workspace yet.</div>;
  return <Dashboard session={session} onWorkspaceChanged={updateWorkspace} onLogout={logout} />;
}

function AuthScreen({ onAuthenticated }: { onAuthenticated: (session: Session) => void }) {
  const [mode, setMode] = useState<"login" | "register">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const session = mode === "register"
        ? await api.register({ name, email, password })
        : await api.login({ email, password });
      onAuthenticated(session);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to continue.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-intro">
        <div className="brand"><span className="brand-mark"><Cloud /></span> D_Drive</div>
        <div className="auth-copy">
          <p className="eyebrow">OWN YOUR FILES</p>
          <h1>Your files.<br />Your cloud.<br /><i>Your rules.</i></h1>
          <p>Keep every project, document, and share link in one calm, private workspace.</p>
        </div>
        <div className="auth-points">
          <span><ShieldCheck /> Private by design</span>
          <span><HardDrive /> PostgreSQL metadata</span>
          <span><Link2 /> Controlled sharing</span>
        </div>
      </section>
      <section className="auth-panel">
        <form className="auth-card" onSubmit={submit}>
          <p className="eyebrow">{mode === "register" ? "GET STARTED" : "WELCOME BACK"}</p>
          <h2>{mode === "register" ? "Create your D_Drive" : "Sign in to D_Drive"}</h2>
          <p className="muted">{mode === "register" ? "Your first private workspace is ready in seconds." : "Enter your details to return to your workspace."}</p>
          {mode === "register" && <label>Full name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Alex Morgan" required minLength={2} /></label>}
          <label>Email address<input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required /></label>
          <label>Password<input autoComplete={mode === "register" ? "new-password" : "current-password"} type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === "register" ? "At least 8 characters" : "Your password"} required minLength={mode === "register" ? 8 : 1} /></label>
          {error && <p className="form-error">{error}</p>}
          <button className="button button-primary button-wide" disabled={submitting}>
            {submitting ? <LoaderCircle className="spin" /> : null}
            {mode === "register" ? "Create workspace" : "Sign in"}
          </button>
          <p className="switch-auth">{mode === "register" ? "Already have an account?" : "New to D_Drive?"} <button type="button" onClick={() => { setMode(mode === "register" ? "login" : "register"); setError(""); }}>{mode === "register" ? "Sign in" : "Create one"}</button></p>
        </form>
      </section>
    </main>
  );
}

type MainView = "files" | "upload-links" | "tracked-links" | "knowledge-bases" | "members" | "stores" | "assistant" | "terminal" | "settings";

function Dashboard({ session, onWorkspaceChanged, onLogout }: { session: Session; onWorkspaceChanged: (ws: Workspace) => void; onLogout: () => void }) {
  const [currentSession, setCurrentSession] = useState<Session>(session);
  useEffect(() => { setCurrentSession(session); }, [session]);

  const [view, setView] = useState<MainView>("files");
  const [folderId, setFolderId] = useState<string | null>(null);
  const [browser, setBrowser] = useState<BrowserData>(initialBrowser);
  const [searchResults, setSearchResults] = useState<SearchResult[] | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState("");

  // Modals & Dialogs
  const [showFolderDialog, setShowFolderDialog] = useState(false);
  const [showWsDialog, setShowWsDialog] = useState(false);
  const [shareFile, setShareFile] = useState<LockerFile | null>(null);
  const [tagFile, setTagFile] = useState<LockerFile | null>(null);
  const [previewFile, setPreviewFile] = useState<LockerFile | null>(null);
  const [renameItem, setRenameItem] = useState<{ type: "file" | "folder"; id: string; name: string } | null>(null);
  const [moveItem, setMoveItem] = useState<{ type: "file" | "folder"; id: string; name: string } | null>(null);

  // Switcher & Notifications state
  const [showWsDropdown, setShowWsDropdown] = useState(false);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [notifications, setNotifications] = useState<LockerNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);

  const uploadInput = useRef<HTMLInputElement>(null);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => current === message ? "" : current), 2800);
  };

  const loadFiles = useCallback(async () => {
    setLoading(true);
    try {
      if (search.trim()) {
        const result = await api.search(session.token, search.trim());
        setSearchResults(result.results);
        setBrowser({ folders: [], files: result.results, breadcrumbs: [] });
      } else {
        setSearchResults(null);
        setBrowser(await api.items(session.token, folderId, ""));
      }
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Could not load files.");
    } finally {
      setLoading(false);
    }
  }, [folderId, search, session.token]);

  useEffect(() => {
    if (view === "files") void loadFiles();
  }, [loadFiles, view]);

  // Load unread notifications count periodically
  const loadNotifications = useCallback(async () => {
    try {
      const { count } = await api.unreadCount(session.token);
      setUnreadCount(count);
    } catch {
      // silent
    }
  }, [session.token]);

  useEffect(() => {
    void loadNotifications();
    const timer = setInterval(() => void loadNotifications(), 30000);
    return () => clearInterval(timer);
  }, [loadNotifications]);

  const toggleNotifDropdown = async () => {
    if (!showNotifDropdown) {
      try {
        const { notifications } = await api.notifications(session.token);
        setNotifications(notifications);
      } catch {
        // silent
      }
    }
    setShowNotifDropdown(!showNotifDropdown);
  };

  const markAllNotificationsRead = async () => {
    try {
      await api.markAllRead(session.token);
      setUnreadCount(0);
      setNotifications((current) => current.map((n) => ({ ...n, read: true })));
    } catch {
      // silent
    }
  };

  // Load workspaces for switcher
  const loadWorkspaces = async () => {
    try {
      const result = await api.workspaces(session.token);
      setWorkspaces(result.workspaces);
    } catch {
      // silent
    }
  };

  const toggleWsDropdown = () => {
    if (!showWsDropdown) void loadWorkspaces();
    setShowWsDropdown(!showWsDropdown);
  };

  const switchWorkspace = (ws: Workspace) => {
    setShowWsDropdown(false);
    onWorkspaceChanged(ws);
    setFolderId(null);
    setSearch("");
    notify(`Switched to ${ws.name}`);
  };

  const computeFileHash = async (file: File): Promise<string> => {
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  };

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB chunks
    try {
      for (const file of Array.from(files)) {
        notify(`Processing ${file.name}...`);
        const checksum = await computeFileHash(file);

        // Initiate multipart & check CAS deduplication
        const init = await api.initiateMultipart(session.token, {
          fileName: file.name,
          size: file.size,
          mimeType: file.type || "application/octet-stream",
          folderId,
          checksum,
        });

        if (init.deduplicated) {
          notify(`⚡ Instant deduplicated upload for ${file.name}!`);
          continue;
        }

        if (!init.uploadId) {
          // Fallback to single-part upload if no uploadId
          await api.upload(session.token, file, folderId);
          continue;
        }

        // Chunked upload loop
        const totalParts = Math.ceil(file.size / CHUNK_SIZE);
        for (let partNum = 1; partNum <= totalParts; partNum++) {
          const start = (partNum - 1) * CHUNK_SIZE;
          const end = Math.min(start + CHUNK_SIZE, file.size);
          const chunk = file.slice(start, end);
          notify(`Uploading ${file.name}: part ${partNum}/${totalParts} (${Math.round((partNum / totalParts) * 100)}%)`);
          await api.uploadPart(session.token, init.uploadId, partNum, chunk);
        }

        // Complete multipart assembly
        await api.completeMultipart(session.token, init.uploadId, {
          fileName: file.name,
          folderId,
          mimeType: file.type,
          checksum,
        });

        notify(`Uploaded ${file.name} successfully.`);
      }
      await loadFiles();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Upload failed.");
    } finally {
      if (uploadInput.current) uploadInput.current.value = "";
    }
  };

  const deleteFile = async (file: LockerFile) => {
    if (!window.confirm(`Delete ${file.name}? This cannot be undone.`)) return;
    try {
      await api.deleteFile(session.token, file.id);
      notify("File deleted.");
      await loadFiles();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Could not delete file.");
    }
  };

  const deleteFolder = async (folder: FolderType) => {
    if (!window.confirm(`Delete folder "${folder.name}" and all its contents? This cannot be undone.`)) return;
    try {
      await api.deleteFolder(session.token, folder.id);
      notify("Folder deleted.");
      await loadFiles();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Could not delete folder.");
    }
  };

  const usage = session.workspace ? Math.min(100, (session.workspace.storageUsed / session.workspace.storageLimit) * 100) : 0;
  const title = browser.breadcrumbs.at(-1)?.name ?? "My files";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark"><Cloud /></span> D_Drive</div>

        {/* Workspace Switcher */}
        <div style={{ position: "relative" }}>
          <button className="workspace-picker" onClick={toggleWsDropdown} title="Switch workspace">
            <span className="workspace-avatar">{session.workspace?.name.charAt(0)}</span>
            <span>{session.workspace?.name}</span>
            <MoreHorizontal />
          </button>
          {showWsDropdown && (
            <div className="ws-dropdown">
              {workspaces.map((ws) => (
                <button key={ws.id} className={`ws-dropdown-item ${ws.id === session.workspace?.id ? "active" : ""}`} onClick={() => switchWorkspace(ws)}>
                  <span className="workspace-avatar" style={{ width: 22, height: 22, fontSize: 10 }}>{ws.name.charAt(0)}</span>
                  <span>{ws.name}</span>
                  <small>{ws.role ?? "member"}</small>
                </button>
              ))}
              <button className="ws-dropdown-create" onClick={() => { setShowWsDropdown(false); setShowWsDialog(true); }}>
                <Plus /> Create new workspace
              </button>
            </div>
          )}
        </div>

        <nav className="main-nav">
          <button className={`nav-link ${view === "files" ? "active" : ""}`} onClick={() => { setView("files"); setFolderId(null); setSearch(""); }}>
            <LayoutGrid /> My files
          </button>
          <button className={`nav-link ${view === "upload-links" ? "active" : ""}`} onClick={() => setView("upload-links")}>
            <Upload /> Upload Links
          </button>
          <button className={`nav-link ${view === "tracked-links" ? "active" : ""}`} onClick={() => setView("tracked-links")}>
            <Eye /> Tracked Links
          </button>
          <button className={`nav-link ${view === "knowledge-bases" ? "active" : ""}`} onClick={() => setView("knowledge-bases")}>
            <BookOpen /> Knowledge Bases
          </button>

          <div className="nav-section-label">MANAGEMENT</div>

          <button className={`nav-link ${view === "members" ? "active" : ""}`} onClick={() => setView("members")}>
            <Users /> Members & Invites
          </button>
          <button className={`nav-link ${view === "stores" ? "active" : ""}`} onClick={() => setView("stores")}>
            <Database /> Storage Stores
          </button>
          <button className={`nav-link ${view === "assistant" ? "active" : ""}`} onClick={() => setView("assistant")}>
            <MessageSquare /> AI Assistant
          </button>
          <button className={`nav-link ${view === "terminal" ? "active" : ""}`} onClick={() => setView("terminal")}>
            <TerminalIcon /> Terminal
          </button>
          <button className={`nav-link ${view === "settings" ? "active" : ""}`} onClick={() => setView("settings")}>
            <Settings /> Account Settings
          </button>
        </nav>

        {view === "files" && (
          <button className="upload-zone" onClick={() => uploadInput.current?.click()}>
            <Upload /><span>Upload files</span><small>or drop them here</small>
          </button>
        )}

        <div className="storage-card">
          <div><span>Storage</span><HardDrive size={16} /></div>
          <strong>{formatBytes(session.workspace?.storageUsed ?? 0)} <span>/ {formatBytes(session.workspace?.storageLimit ?? 5368709120)}</span></strong>
          <div className="usage-track"><i style={{ width: `${usage}%` }} /></div>
          <small>{usage < 1 ? "Plenty of room left" : `${Math.round(usage)}% used`}</small>
        </div>

        <div className="sidebar-bottom">
          <div className="user-row" style={{ cursor: "pointer" }} title="Account Settings" onClick={() => setView("settings")}>
            <span className="user-avatar">{currentSession.user.name.charAt(0)}</span>
            <span><b>{currentSession.user.name}</b><small>{currentSession.user.email}</small></span>
          </div>
          <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={onLogout}><LogOut /></button>
        </div>
      </aside>

      <main className="workspace">
        {/* Topbar Header */}
        <header className="topbar">
          {view === "files" ? (
            <div className="search-box">
              <Search /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search files & contents…" />
            </div>
          ) : (
            <div style={{ flex: 1 }} />
          )}

          <div className="topbar-actions">
            {/* Notification Bell */}
            <div style={{ position: "relative" }}>
              <button className="notification-button" onClick={toggleNotifDropdown} title="Notifications">
                <Bell />
                {unreadCount > 0 && <span className="notification-dot" />}
              </button>
              {showNotifDropdown && (
                <div className="notification-dropdown">
                  <div className="notification-header">
                    <h3>Notifications</h3>
                    {unreadCount > 0 && <button onClick={markAllNotificationsRead}>Mark all read</button>}
                  </div>
                  {notifications.length === 0 ? (
                    <div className="notification-empty">No notifications</div>
                  ) : (
                    notifications.map((n) => (
                      <div key={n.id} className={`notification-item ${!n.read ? "unread" : ""}`}>
                        <div className="notification-item-title">
                          {!n.read && <span className="unread-dot" />}
                          {n.title}
                        </div>
                        {n.body && <p>{n.body}</p>}
                        <small>{formatDateTime(n.createdAt)}</small>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {view === "files" && (
              <>
                <button className="button button-secondary" onClick={() => setShowFolderDialog(true)}><FolderPlus /> New folder</button>
                <button className="button button-primary" onClick={() => uploadInput.current?.click()}><Upload /> Upload</button>
                <input ref={uploadInput} className="sr-only" type="file" multiple onChange={(event) => void uploadFiles(event.target.files)} />
              </>
            )}
          </div>
        </header>

        {/* View Switcher Routing */}
        {view === "files" && (
          <section className="content">
            <div className="content-heading">
              <div className="breadcrumbs">
                <button onClick={() => { setFolderId(null); setSearch(""); }}>My files</button>
                {browser.breadcrumbs.map((crumb) => (
                  <span key={crumb.id}>
                    <ChevronRight />
                    <button onClick={() => { setFolderId(crumb.id); setSearch(""); }}>{crumb.name}</button>
                  </span>
                ))}
              </div>
              <div className="heading-row">
                <div>
                  <h1>{search ? `Results for “${search}”` : title}</h1>
                  <p>{browser.folders.length + browser.files.length} item{browser.folders.length + browser.files.length === 1 ? "" : "s"}</p>
                </div>
              </div>
            </div>

            {loading ? <LoadingScreen label="Loading files…" compact /> : (
              <div className="file-list">
                <div className="list-header"><span>Name</span><span>Size</span><span>Modified</span><span /></div>
                {browser.folders.map((folder) => (
                  <div className="item-row folder-row" key={folder.id} onClick={() => { setFolderId(folder.id); setSearch(""); }}>
                    <span className="file-name">
                      <span className="item-icon folder-icon" style={folder.color ? { color: folder.color } : undefined}><Folder /></span>
                      {folder.name}
                    </span>
                    <span>—</span>
                    <span>{formatDate(folder.updatedAt)}</span>
                    <span className="row-actions" onClick={(e) => e.stopPropagation()}>
                      <button title="Rename" onClick={() => setRenameItem({ type: "folder", id: folder.id, name: folder.name })}><Edit3 size={16} /></button>
                      <button title="Move" onClick={() => setMoveItem({ type: "folder", id: folder.id, name: folder.name })}><FolderTree size={16} /></button>
                      <button title="Delete" onClick={() => void deleteFolder(folder)}><Trash2 size={16} /></button>
                    </span>
                  </div>
                ))}
                {browser.files.map((file) => {
                  const result = searchResults?.find((entry) => entry.id === file.id);
                  return (
                    <div className="item-row" key={file.id}>
                      <button className="file-name download-link" onClick={() => setPreviewFile(file)}>
                        <span className="item-icon">{fileIcon(file.mimeType)}</span>
                        <span className="file-name-copy">
                          <b>{file.name}</b>
                          {result && (
                            <small>
                              {result.searchType === "semantic" ? "Semantic match" : result.searchType === "fulltext" ? "Full-text match" : "Filename match"}
                              {result.snippet ? ` · ${result.snippet}` : ""}
                            </small>
                          )}
                        </span>
                      </button>
                      <span>{formatBytes(file.size)}</span>
                      <span>{formatDate(file.updatedAt)}</span>
                      <span className="row-actions">
                        <button title="Preview file" onClick={() => setPreviewFile(file)}><Eye size={16} /></button>
                        <button title="Download file" onClick={() => void api.download(session.token, file).catch((reason) => notify(reason instanceof Error ? reason.message : "Download failed."))}><Download size={16} /></button>
                        <button title="Manage tags" onClick={() => setTagFile(file)}><TagIcon size={16} /></button>
                        <button title="Create share link" onClick={() => setShareFile(file)}><Link2 size={16} /></button>
                        <button title="Rename" onClick={() => setRenameItem({ type: "file", id: file.id, name: file.name })}><Edit3 size={16} /></button>
                        <button title="Move" onClick={() => setMoveItem({ type: "file", id: file.id, name: file.name })}><FolderTree size={16} /></button>
                        <button title="Delete file" onClick={() => void deleteFile(file)}><Trash2 size={16} /></button>
                      </span>
                    </div>
                  );
                })}
                {!browser.folders.length && !browser.files.length && (
                  <div className="empty-state">
                    <span className="empty-icon"><Folder /></span>
                    <h2>{search ? "No matching files" : "This folder is empty"}</h2>
                    <p>{search ? "Try a different search phrase." : "Upload a file or create a folder to get organized."}</p>
                    {!search && <button className="button button-primary" onClick={() => uploadInput.current?.click()}><Upload /> Upload files</button>}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {view === "upload-links" && <UploadLinksPanel token={session.token} notify={notify} />}
        {view === "tracked-links" && <TrackedLinksPanel token={session.token} notify={notify} />}
        {view === "knowledge-bases" && <KnowledgeBasesPanel token={session.token} notify={notify} />}
        {view === "members" && <MembersPanel token={session.token} notify={notify} />}
        {view === "stores" && <StoresPanel token={session.token} notify={notify} />}
        {view === "assistant" && <AssistantPanel token={session.token} />}
        {view === "terminal" && <TerminalPanel token={session.token} />}
        {view === "settings" && (
          <SettingsPanel
            session={currentSession}
            onLogout={onLogout}
            notify={notify}
            onUserUpdate={(updatedUser) => setCurrentSession((s) => ({ ...s, user: { ...s.user, ...updatedUser } }))}
          />
        )}
      </main>

      {/* Dialogs */}
      {showFolderDialog && (
        <FolderDialog onClose={() => setShowFolderDialog(false)} onCreate={async (name) => { await api.createFolder(session.token, { name, parentId: folderId }); notify("Folder created."); await loadFiles(); }} />
      )}
      {showWsDialog && (
        <WorkspaceDialog onClose={() => setShowWsDialog(false)} onCreate={async (name) => { const { workspace } = await api.createWorkspace(session.token, name); onWorkspaceChanged(workspace); notify(`Workspace "${name}" created.`); }} />
      )}
      {shareFile && <ShareDialog file={shareFile} token={session.token} onClose={() => setShareFile(null)} onShared={(message) => { setShareFile(null); notify(message); }} />}
      {tagFile && <TagDialog file={tagFile} token={session.token} onClose={() => setTagFile(null)} onSaved={(message) => { setTagFile(null); notify(message); }} />}
      {previewFile && <FilePreview file={previewFile} token={session.token} onClose={() => setPreviewFile(null)} onDownload={() => void api.download(session.token, previewFile).catch((reason) => notify(reason instanceof Error ? reason.message : "Download failed."))} />}
      {renameItem && (
        <RenameDialog
          item={renameItem}
          onClose={() => setRenameItem(null)}
          onRename={async (newName) => {
            if (renameItem.type === "file") await api.updateFile(session.token, renameItem.id, { name: newName });
            else await api.updateFolder(session.token, renameItem.id, { name: newName });
            notify("Renamed successfully.");
            await loadFiles();
          }}
        />
      )}
      {moveItem && (
        <MoveDialog
          item={moveItem}
          token={session.token}
          onClose={() => setMoveItem(null)}
          onMove={async (targetFolderId) => {
            if (moveItem.type === "file") await api.updateFile(session.token, moveItem.id, { folderId: targetFolderId });
            else await api.updateFolder(session.token, moveItem.id, { parentId: targetFolderId });
            notify("Moved successfully.");
            await loadFiles();
          }}
        />
      )}

      {toast && <div className="toast"><ShieldCheck />{toast}</div>}
    </div>
  );
}

// ── Rename & Move Dialogs ────────────────────────────────────

function RenameDialog({ item, onClose, onRename }: { item: { type: "file" | "folder"; id: string; name: string }; onClose: () => void; onRename: (newName: string) => Promise<void> }) {
  const [name, setName] = useState(item.name);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || name === item.name || working) return;
    setWorking(true);
    setError("");
    try {
      await onRename(name.trim());
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Rename failed.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal title={`Rename ${item.type}`} onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <label>Name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} required maxLength={255} /></label>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button className="button button-primary" disabled={working || name.trim() === item.name}>{working && <LoaderCircle className="spin" />}Save</button>
        </div>
      </form>
    </Modal>
  );
}

function MoveDialog({ item, token, onClose, onMove }: { item: { type: "file" | "folder"; id: string; name: string }; token: string; onClose: () => void; onMove: (targetFolderId: string | null) => Promise<void> }) {
  const [targetId, setTargetId] = useState<string | null>(null);
  const [folders, setFolders] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.items(token, null, "")
      .then((data) => setFolders(data.folders.filter((f) => item.type !== "folder" || f.id !== item.id)))
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load folders."))
      .finally(() => setLoading(false));
  }, [token, item]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setWorking(true);
    setError("");
    try {
      await onMove(targetId);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Move failed.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal title={`Move "${item.name}"`} onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <p className="muted">Select target destination folder:</p>
        {loading ? <LoadingScreen label="Loading folders…" compact /> : (
          <div className="folder-picker">
            <button type="button" className={`folder-picker-item folder-picker-root ${targetId === null ? "selected" : ""}`} onClick={() => setTargetId(null)}>
              <Folder /> My files (Root)
            </button>
            {folders.map((f) => (
              <button key={f.id} type="button" className={`folder-picker-item folder-picker-indent ${targetId === f.id ? "selected" : ""}`} onClick={() => setTargetId(f.id)}>
                <Folder /> {f.name}
              </button>
            ))}
          </div>
        )}
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button className="button button-primary" disabled={working || loading}>{working && <LoaderCircle className="spin" />}Move here</button>
        </div>
      </form>
    </Modal>
  );
}

function WorkspaceDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setWorking(true);
    setError("");
    try {
      await onCreate(name.trim());
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create workspace.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal title="Create workspace" onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <label>Workspace name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Corp" required maxLength={100} /></label>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button className="button button-primary" disabled={working || !name.trim()}>{working && <LoaderCircle className="spin" />}Create workspace</button>
        </div>
      </form>
    </Modal>
  );
}

// ── Upload Links Panel ───────────────────────────────────────

function UploadLinksPanel({ token, notify }: { token: string; notify: (msg: string) => void }) {
  const [links, setLinks] = useState<UploadLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { uploadLinks } = await api.uploadLinks(token);
      setLinks(uploadLinks);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Could not load upload links.");
    } finally {
      setLoading(false);
    }
  }, [token, notify]);

  useEffect(() => { void load(); }, [load]);

  const copyUrl = async (url: string) => {
    await navigator.clipboard.writeText(url);
    notify("Upload link copied to clipboard.");
  };

  const deleteLink = async (id: string) => {
    if (!window.confirm("Delete this upload link?")) return;
    try {
      await api.deleteUploadLink(token, id);
      notify("Upload link deleted.");
      await load();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Delete failed.");
    }
  };

  return (
    <section className="panel-page">
      <div className="panel-header">
        <div>
          <p className="eyebrow">PUBLIC UPLOADS</p>
          <h1>Upload Links</h1>
          <p>Create secure dropboxes for external users to upload files directly into your folders without an account.</p>
        </div>
        <div className="panel-header-actions">
          <button className="button button-primary" onClick={() => setShowCreate(true)}><Plus /> Create upload link</button>
        </div>
      </div>

      {loading ? <LoadingScreen label="Loading upload links…" compact /> : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Destination</th>
              <th>Files</th>
              <th>Protection</th>
              <th>Status</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {links.map((link) => (
              <tr key={link.id}>
                <td><b>{link.name}</b></td>
                <td>{link.folder_name ?? "My files (Root)"}</td>
                <td>{link.files_uploaded} {link.max_files ? `/ ${link.max_files}` : ""}</td>
                <td>{link.requires_password ? <span className="badge badge-pending"><Lock size={12} /> Password</span> : <span className="badge badge-inactive">Public</span>}</td>
                <td>
                  {link.is_active ? <span className="badge badge-active"><i /> Active</span> : <span className="badge badge-inactive"><i /> Inactive</span>}
                </td>
                <td>{formatDate(link.created_at)}</td>
                <td className="cell-actions">
                  <button title="Copy link" onClick={() => void copyUrl(link.url)}><Link2 size={16} /></button>
                  <button title="Delete link" onClick={() => void deleteLink(link.id)}><Trash2 size={16} /></button>
                </td>
              </tr>
            ))}
            {!links.length && (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", padding: "40px 20px" }}>
                  <p className="muted">No upload links created yet. Click "Create upload link" above.</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {showCreate && (
        <CreateUploadLinkDialog
          token={token}
          onClose={() => setShowCreate(false)}
          onCreated={async () => {
            setShowCreate(false);
            notify("Upload link created.");
            await load();
          }}
        />
      )}
    </section>
  );
}

function CreateUploadLinkDialog({ token, onClose, onCreated }: { token: string; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  const [folderId, setFolderId] = useState<string | null>(null);
  const [maxFiles, setMaxFiles] = useState("");
  const [maxFileSize, setMaxFileSize] = useState("");
  const [password, setPassword] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [folders, setFolders] = useState<Array<{ id: string; name: string }>>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.items(token, null, "").then((d) => setFolders(d.folders)).catch(() => undefined);
  }, [token]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || working) return;
    setWorking(true);
    setError("");
    try {
      await api.createUploadLink(token, {
        name: name.trim(),
        folderId: folderId || undefined,
        maxFiles: maxFiles ? Number(maxFiles) : undefined,
        maxFileSize: maxFileSize ? Number(maxFileSize) * 1024 * 1024 : undefined,
        password: password || undefined,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
      });
      onCreated();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create link.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal title="Create upload link" onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <label>Link title<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Client Design Assets Drop" required maxLength={255} /></label>
        <label>Destination folder
          <select value={folderId ?? ""} onChange={(e) => setFolderId(e.target.value || null)}>
            <option value="">My files (Root)</option>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <div className="two-columns">
          <label>Max files limit<input type="number" min="1" value={maxFiles} onChange={(e) => setMaxFiles(e.target.value)} placeholder="Unlimited" /></label>
          <label>Max size per file (MB)<input type="number" min="1" value={maxFileSize} onChange={(e) => setMaxFileSize(e.target.value)} placeholder="Default 100 MB" /></label>
        </div>
        <div className="two-columns">
          <label>Optional password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="None" minLength={4} /></label>
          <label>Expires at<input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></label>
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button className="button button-primary" disabled={working || !name.trim()}>{working && <LoaderCircle className="spin" />}Create upload link</button>
        </div>
      </form>
    </Modal>
  );
}

// ── Tracked Links Panel ──────────────────────────────────────

function TrackedLinksPanel({ token, notify }: { token: string; notify: (msg: string) => void }) {
  const [links, setLinks] = useState<TrackedLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [analyticsId, setAnalyticsId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { trackedLinks } = await api.trackedLinks(token);
      setLinks(trackedLinks);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Could not load tracked links.");
    } finally {
      setLoading(false);
    }
  }, [token, notify]);

  useEffect(() => { void load(); }, [load]);

  const copyUrl = async (url: string) => {
    await navigator.clipboard.writeText(url);
    notify("Tracked link copied to clipboard.");
  };

  const deleteLink = async (id: string) => {
    if (!window.confirm("Delete this tracked link?")) return;
    try {
      await api.deleteTrackedLink(token, id);
      notify("Tracked link deleted.");
      await load();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Delete failed.");
    }
  };

  return (
    <section className="panel-page">
      <div className="panel-header">
        <div>
          <p className="eyebrow">LINK ANALYTICS</p>
          <h1>Tracked Links</h1>
          <p>Share files with real-time visitor tracking, view/download counts, email gates, and access controls.</p>
        </div>
        <div className="panel-header-actions">
          <button className="button button-primary" onClick={() => setShowCreate(true)}><Plus /> Create tracked link</button>
        </div>
      </div>

      {loading ? <LoadingScreen label="Loading tracked links…" compact /> : (
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Target file</th>
              <th>Access</th>
              <th>Views</th>
              <th>Downloads</th>
              <th>Gates</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {links.map((link) => (
              <tr key={link.id}>
                <td><b>{link.name}</b></td>
                <td>{link.file_name}</td>
                <td><span className="badge badge-member">{link.access}</span></td>
                <td>{link.view_count} {link.max_views ? `/ ${link.max_views}` : ""}</td>
                <td>{link.download_count}</td>
                <td>
                  {link.require_email && <span className="badge badge-admin"><Mail size={11} /> Email</span>}
                </td>
                <td>
                  {link.is_active ? <span className="badge badge-active"><i /> Active</span> : <span className="badge badge-inactive"><i /> Disabled</span>}
                </td>
                <td className="cell-actions">
                  <button title="Analytics" onClick={() => setAnalyticsId(analyticsId === link.id ? null : link.id)}><Info size={16} /></button>
                  <button title="Copy link" onClick={() => void copyUrl(link.url)}><Link2 size={16} /></button>
                  <button title="Delete" onClick={() => void deleteLink(link.id)}><Trash2 size={16} /></button>
                </td>
              </tr>
            ))}
            {!links.length && (
              <tr>
                <td colSpan={8} style={{ textAlign: "center", padding: "40px 20px" }}>
                  <p className="muted">No tracked links created yet. Click "Create tracked link" above.</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {analyticsId && <TrackedAnalyticsDrawer token={token} linkId={analyticsId} onClose={() => setAnalyticsId(null)} />}

      {showCreate && (
        <CreateTrackedLinkDialog
          token={token}
          onClose={() => setShowCreate(false)}
          onCreated={async () => {
            setShowCreate(false);
            notify("Tracked link created.");
            await load();
          }}
        />
      )}
    </section>
  );
}

function TrackedAnalyticsDrawer({ token, linkId, onClose }: { token: string; linkId: string; onClose: () => void }) {
  const [data, setData] = useState<TrackedLinkAnalytics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.trackedLinkAnalytics(token, linkId)
      .then(setData)
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [token, linkId]);

  return (
    <div className="analytics-drawer">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 20px", borderBottom: "1px solid #ecebe8" }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>Link Analytics & Visitor Log</h3>
        <button className="icon-button" onClick={onClose}><X /></button>
      </div>

      {loading ? <LoadingScreen label="Loading analytics…" compact /> : data ? (
        <>
          <div className="analytics-summary">
            <div className="analytics-stat">
              <strong>{data.summary.views}</strong>
              <small>Total Views</small>
            </div>
            <div className="analytics-stat">
              <strong>{data.summary.downloads}</strong>
              <small>Downloads</small>
            </div>
            <div className="analytics-stat">
              <strong>{data.summary.visitors}</strong>
              <small>Unique Visitors</small>
            </div>
          </div>
          <div className="analytics-events">
            <table className="data-table" style={{ border: 0, borderRadius: 0 }}>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Timestamp</th>
                  <th>Email</th>
                  <th>Browser / OS</th>
                  <th>Referrer</th>
                </tr>
              </thead>
              <tbody>
                {data.events.map((e, idx) => (
                  <tr key={idx}>
                    <td><span className={`badge ${e.event_type === "download" ? "badge-active" : "badge-member"}`}>{e.event_type}</span></td>
                    <td>{formatDateTime(e.timestamp)}</td>
                    <td>{e.email ?? "—"}</td>
                    <td>{e.browser ?? "—"} / {e.os ?? "—"}</td>
                    <td>{e.referrer ?? "Direct"}</td>
                  </tr>
                ))}
                {!data.events.length && (
                  <tr><td colSpan={5} style={{ textAlign: "center", padding: 20 }}>No activity logged yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : <p className="muted" style={{ padding: 20 }}>Could not load analytics.</p>}
    </div>
  );
}

function CreateTrackedLinkDialog({ token, onClose, onCreated }: { token: string; onClose: () => void; onCreated: () => void }) {
  const [fileId, setFileId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [access, setAccess] = useState<"view" | "download">("view");
  const [requireEmail, setRequireEmail] = useState(false);
  const [password, setPassword] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [maxViews, setMaxViews] = useState("");

  const [files, setFiles] = useState<LockerFile[]>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.items(token, null, "").then((d) => setFiles(d.files)).catch(() => undefined);
  }, [token]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!fileId || !name.trim() || working) return;
    setWorking(true);
    setError("");
    try {
      await api.createTrackedLink(token, {
        fileId,
        name: name.trim(),
        description: description.trim() || undefined,
        access,
        requireEmail,
        password: password || undefined,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
        maxViews: maxViews ? Number(maxViews) : undefined,
      });
      onCreated();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create tracked link.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal title="Create tracked link" onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <label>Select file
          <select value={fileId} onChange={(e) => { setFileId(e.target.value); const selected = files.find(f => f.id === e.target.value); if (selected && !name) setName(`Link for ${selected.name}`); }} required>
            <option value="">Choose a file...</option>
            {files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <label>Link title<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Q4 Proposal Shared with Client" required maxLength={255} /></label>
        <label>Description (optional)<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Internal notes or viewer instructions" maxLength={1000} /></label>
        <div className="two-columns">
          <label>Access mode
            <select value={access} onChange={(e) => setAccess(e.target.value as "view" | "download")}>
              <option value="view">View only</option>
              <option value="download">View & Download</option>
            </select>
          </label>
          <label>Max views limit<input type="number" min="1" value={maxViews} onChange={(e) => setMaxViews(e.target.value)} placeholder="Unlimited" /></label>
        </div>
        <div className="two-columns">
          <label>Optional password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="None" minLength={4} /></label>
          <label>Expires at<input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></label>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, cursor: "pointer" }}>
          <input type="checkbox" checked={requireEmail} onChange={(e) => setRequireEmail(e.target.checked)} style={{ width: "auto", height: "auto" }} />
          Require visitor email before viewing
        </label>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button className="button button-primary" disabled={working || !fileId || !name.trim()}>{working && <LoaderCircle className="spin" />}Create tracked link</button>
        </div>
      </form>
    </Modal>
  );
}

// ── Knowledge Bases Panel ────────────────────────────────────

function KnowledgeBasesPanel({ token, notify }: { token: string; notify: (msg: string) => void }) {
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [activeKbId, setActiveKbId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { knowledgeBases } = await api.knowledgeBases(token);
      setKbs(knowledgeBases);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Could not load knowledge bases.");
    } finally {
      setLoading(false);
    }
  }, [token, notify]);

  useEffect(() => { void load(); }, [load]);

  const deleteKb = async (id: string) => {
    if (!window.confirm("Delete this Knowledge Base?")) return;
    try {
      await api.deleteKnowledgeBase(token, id);
      notify("Knowledge Base deleted.");
      if (activeKbId === id) setActiveKbId(null);
      await load();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Delete failed.");
    }
  };

  return (
    <section className="panel-page">
      <div className="panel-header">
        <div>
          <p className="eyebrow">RAG DATASETS</p>
          <h1>Knowledge Bases</h1>
          <p>Group files by tag into specialized knowledge bases for local AI context and Q&A.</p>
        </div>
        <div className="panel-header-actions">
          <button className="button button-primary" onClick={() => setShowCreate(true)}><Plus /> Create Knowledge Base</button>
        </div>
      </div>

      {activeKbId ? (
        <KnowledgeBaseDetailView token={token} kbId={activeKbId} onBack={() => setActiveKbId(null)} notify={notify} />
      ) : loading ? <LoadingScreen label="Loading knowledge bases…" compact /> : (
        <div className="cards-grid">
          {kbs.map((kb) => (
            <div className="panel-card" key={kb.id} onClick={() => setActiveKbId(kb.id)} style={{ cursor: "pointer" }}>
              <h3>{kb.name}</h3>
              <p>{kb.description || "No description provided."}</p>
              <div className="panel-card-meta">
                <span><TagIcon /> {kb.tagCount ?? 0} tags</span>
                <span><FileText /> {kb.ingestedFileCount ?? 0} files</span>
              </div>
              <div className="panel-card-actions" onClick={(e) => e.stopPropagation()}>
                <button className="button button-secondary button-small" onClick={() => setActiveKbId(kb.id)}>View details</button>
                <button className="button button-secondary button-small" onClick={() => void deleteKb(kb.id)}>Delete</button>
              </div>
            </div>
          ))}
          {!kbs.length && (
            <div className="empty-state" style={{ gridColumn: "1 / -1" }}>
              <span className="empty-icon"><BookOpen /></span>
              <h2>No Knowledge Bases</h2>
              <p>Organize tagged workspace files into dedicated AI knowledge bases.</p>
              <button className="button button-primary" onClick={() => setShowCreate(true)}><Plus /> Create Knowledge Base</button>
            </div>
          )}
        </div>
      )}

      {showCreate && (
        <CreateKnowledgeBaseDialog
          token={token}
          onClose={() => setShowCreate(false)}
          onCreated={async () => {
            setShowCreate(false);
            notify("Knowledge Base created.");
            await load();
          }}
        />
      )}
    </section>
  );
}

function KnowledgeBaseDetailView({ token, kbId, onBack, notify }: { token: string; kbId: string; onBack: () => void; notify: (msg: string) => void }) {
  const [detail, setDetail] = useState<KnowledgeBaseDetail | null>(null);
  const [tags, setTags] = useState<LockerTag[]>([]);
  const [sources, setSources] = useState<KnowledgeBaseSource[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.knowledgeBase(token, kbId);
      setDetail(res.knowledgeBase);
      setTags(res.tags);
      setSources(res.sources);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Could not load KB detail.");
    } finally {
      setLoading(false);
    }
  }, [token, kbId, notify]);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <LoadingScreen label="Loading Knowledge Base detail…" compact />;
  if (!detail) return <p className="muted">Knowledge Base not found.</p>;

  return (
    <div className="kb-detail">
      <button className="button button-secondary button-small" onClick={onBack} style={{ marginBottom: 16 }}>← Back to list</button>
      <h2>{detail.name}</h2>
      <p className="muted">{detail.description || "No description."}</p>

      <div className="kb-detail-meta">
        <span className="badge badge-member">Model: {detail.model ?? "default"}</span>
        {tags.map((t) => (
          <span className="badge" key={t.id} style={{ background: t.color ? `${t.color}22` : "#eee", color: t.color ?? "#333" }}>
            <TagIcon size={12} /> {t.name}
          </span>
        ))}
      </div>

      <div className="kb-sources">
        <h3>Ingested Sources ({sources.length})</h3>
        <table className="data-table">
          <thead>
            <tr>
              <th>File Name</th>
              <th>Size</th>
              <th>Status</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((s) => (
              <tr key={s.fileId}>
                <td><b>{s.name}</b></td>
                <td>{formatBytes(s.size)}</td>
                <td><span className={`badge ${s.status === "ready" ? "badge-active" : "badge-pending"}`}>{s.status}</span></td>
                <td>{formatDate(s.updatedAt)}</td>
              </tr>
            ))}
            {!sources.length && (
              <tr><td colSpan={4} style={{ textAlign: "center", padding: 20 }}>No files ingested yet. Add tags to files matching this KB.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CreateKnowledgeBaseDialog({ token, onClose, onCreated }: { token: string; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [allTags, setAllTags] = useState<LockerTag[]>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.tags(token).then((d) => setAllTags(d.tags)).catch(() => undefined);
  }, [token]);

  const toggleTag = (id: string) => {
    const next = new Set(selectedTags);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelectedTags(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !selectedTags.size || working) return;
    setWorking(true);
    setError("");
    try {
      await api.createKnowledgeBase(token, {
        name: name.trim(),
        description: description.trim() || undefined,
        tagIds: Array.from(selectedTags),
      });
      onCreated();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create KB.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal title="Create Knowledge Base" onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <label>Knowledge Base Name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Product Documentation" required maxLength={200} /></label>
        <label>Description<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Brief summary of included documents" maxLength={2000} /></label>
        <label>Select tags to include (at least 1 required):</label>
        <div className="tag-options">
          {allTags.map((t) => (
            <button key={t.id} type="button" className={`tag-option ${selectedTags.has(t.id) ? "selected" : ""}`} onClick={() => toggleTag(t.id)}>
              <i style={{ background: t.color ?? "#777" }} />
              {t.name}
              <span>{selectedTags.has(t.id) ? "✓" : "+"}</span>
            </button>
          ))}
          {!allTags.length && <p className="muted">No tags available in workspace. Create tags first.</p>}
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button className="button button-primary" disabled={working || !name.trim() || !selectedTags.size}>{working && <LoaderCircle className="spin" />}Create Knowledge Base</button>
        </div>
      </form>
    </Modal>
  );
}

// ── Members & Invites Panel ──────────────────────────────────

function MembersPanel({ token, notify }: { token: string; notify: (msg: string) => void }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(true);
  const [showInvite, setShowInvite] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, iRes] = await Promise.all([
        api.members(token),
        api.invites(token).catch(() => ({ invites: [] })),
      ]);
      setMembers(mRes.members);
      setInvites(iRes.invites);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Could not load members.");
    } finally {
      setLoading(false);
    }
  }, [token, notify]);

  useEffect(() => { void load(); }, [load]);

  const updateRole = async (userId: string, role: string) => {
    try {
      await api.updateMember(token, userId, role);
      notify("Member role updated.");
      await load();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Role update failed.");
    }
  };

  const removeMember = async (userId: string, name: string) => {
    if (!window.confirm(`Remove ${name} from this workspace?`)) return;
    try {
      await api.removeMember(token, userId);
      notify("Member removed.");
      await load();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Remove failed.");
    }
  };

  const revokeInvite = async (id: string) => {
    try {
      await api.revokeInvite(token, id);
      notify("Invite revoked.");
      await load();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Revoke failed.");
    }
  };

  const copyInviteUrl = async (url: string) => {
    await navigator.clipboard.writeText(url);
    notify("Invite URL copied.");
  };

  return (
    <section className="panel-page">
      <div className="panel-header">
        <div>
          <p className="eyebrow">COLLABORATION</p>
          <h1>Members & Invites</h1>
          <p>Manage people who have access to this workspace and send email invitations.</p>
        </div>
        <div className="panel-header-actions">
          <button className="button button-primary" onClick={() => setShowInvite(true)}><Plus /> Invite team member</button>
        </div>
      </div>

      {loading ? <LoadingScreen label="Loading members…" compact /> : (
        <>
          <div className="members-section">
            <h2>Active Workspace Members ({members.length})</h2>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Role</th>
                  <th>Joined</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.userId}>
                    <td>
                      <b>{m.name}</b>
                      <small>{m.email}</small>
                    </td>
                    <td>
                      {m.role === "owner" ? (
                        <span className="badge badge-owner">Owner</span>
                      ) : (
                        <select className="role-select" value={m.role} onChange={(e) => void updateRole(m.userId, e.target.value)}>
                          <option value="admin">Admin</option>
                          <option value="member">Member</option>
                        </select>
                      )}
                    </td>
                    <td>{formatDate(m.joinedAt)}</td>
                    <td className="cell-actions">
                      {m.role !== "owner" && (
                        <button title="Remove member" onClick={() => void removeMember(m.userId, m.name)}><Trash2 size={16} /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {invites.length > 0 && (
            <div className="members-section">
              <h2>Pending Invitations ({invites.length})</h2>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Expires</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {invites.map((inv) => (
                    <tr key={inv.id}>
                      <td><b>{inv.email}</b></td>
                      <td><span className="badge badge-member">{inv.role}</span></td>
                      <td><span className={`badge ${inv.status === "pending" ? "badge-pending" : "badge-inactive"}`}>{inv.status}</span></td>
                      <td>{formatDate(inv.expires_at)}</td>
                      <td className="cell-actions">
                        <button title="Copy invite link" onClick={() => void copyInviteUrl(inv.url)}><Link2 size={16} /></button>
                        {inv.status === "pending" && (
                          <button title="Revoke invite" onClick={() => void revokeInvite(inv.id)}><X size={16} /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {showInvite && (
        <InviteMemberDialog
          token={token}
          onClose={() => setShowInvite(false)}
          onInvited={async () => {
            setShowInvite(false);
            notify("Invitation sent.");
            await load();
          }}
        />
      )}
    </section>
  );
}

function InviteMemberDialog({ token, onClose, onInvited }: { token: string; onClose: () => void; onInvited: () => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || working) return;
    setWorking(true);
    setError("");
    try {
      await api.createInvite(token, { email: email.trim(), role });
      onInvited();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Invite failed.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal title="Invite team member" onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <label>Email address<input autoFocus type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="colleague@example.com" required /></label>
        <label>Workspace role
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="member">Member (view & manage files)</option>
            <option value="admin">Admin (manage members & settings)</option>
          </select>
        </label>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button className="button button-primary" disabled={working || !email.trim()}>{working && <LoaderCircle className="spin" />}Send invitation</button>
        </div>
      </form>
    </Modal>
  );
}

// ── Storage Stores Panel ─────────────────────────────────────

function StoresPanel({ token, notify }: { token: string; notify: (msg: string) => void }) {
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { stores } = await api.stores(token);
      setStores(stores);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Could not load stores.");
    } finally {
      setLoading(false);
    }
  }, [token, notify]);

  useEffect(() => { void load(); }, [load]);

  const setPrimary = async (id: string) => {
    try {
      await api.setPrimaryStore(token, id);
      notify("Primary storage provider updated.");
      await load();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Update failed.");
    }
  };

  const archive = async (id: string) => {
    if (!window.confirm("Archive this storage store?")) return;
    try {
      await api.archiveStore(token, id);
      notify("Store archived.");
      await load();
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : "Archive failed.");
    }
  };

  return (
    <section className="panel-page">
      <div className="panel-header">
        <div>
          <p className="eyebrow">MULTI-CLOUD STORAGE</p>
          <h1>Storage Stores</h1>
          <p>Configure local disk or external cloud backends (AWS S3, Cloudflare R2, Vercel Blob) for multi-destination replication.</p>
        </div>
        <div className="panel-header-actions">
          <button className="button button-primary" onClick={() => setShowCreate(true)}><Plus /> Add storage store</button>
        </div>
      </div>

      {loading ? <LoadingScreen label="Loading storage stores…" compact /> : (
        <div className="cards-grid">
          {stores.map((s) => (
            <div className="panel-card" key={s.id}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3>
                  {s.name}
                  {s.isPrimary && <span className="primary-star" title="Primary Store"><Star size={14} style={{ fill: "#d69e2e" }} /></span>}
                </h3>
                <span className={`provider-badge provider-${s.provider}`}>{s.provider.toUpperCase()}</span>
              </div>
              <p>Write mode: <b>{s.writeMode}</b> · Ingest: <b>{s.ingestMode}</b></p>
              <div className="panel-card-meta">
                <span className={`badge ${s.status === "active" ? "badge-active" : "badge-inactive"}`}>{s.status}</span>
                {s.hasCredentials && <span className="badge badge-admin"><Lock size={11} /> Configured</span>}
              </div>
              <div className="panel-card-actions">
                {!s.isPrimary && s.status === "active" && (
                  <button className="button button-secondary button-small" onClick={() => void setPrimary(s.id)}>Make Primary</button>
                )}
                {!s.isPrimary && s.status === "active" && (
                  <button className="button button-secondary button-small" onClick={() => void archive(s.id)}>Archive</button>
                )}
              </div>
            </div>
          ))}
          {!stores.length && (
            <div className="empty-state" style={{ gridColumn: "1 / -1" }}>
              <span className="empty-icon"><Database /></span>
              <h2>No Storage Stores</h2>
              <p>Add a storage provider to manage file replication and cloud backends.</p>
              <button className="button button-primary" onClick={() => setShowCreate(true)}><Plus /> Add storage store</button>
            </div>
          )}
        </div>
      )}

      {showCreate && (
        <CreateStoreDialog
          token={token}
          onClose={() => setShowCreate(false)}
          onCreated={async () => {
            setShowCreate(false);
            notify("Storage store created.");
            await load();
          }}
        />
      )}
    </section>
  );
}

function CreateStoreDialog({ token, onClose, onCreated }: { token: string; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  const [provider, setProvider] = useState<"local" | "s3" | "r2" | "vercel_blob">("local");
  const [credentialSource, setCredentialSource] = useState("workspace");
  const [writeMode, setWriteMode] = useState("replica");
  const [bucket, setBucket] = useState("");
  const [region, setRegion] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");

  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || working) return;
    setWorking(true);
    setError("");
    try {
      const config: Record<string, unknown> = {};
      if (bucket) config.bucket = bucket;
      if (region) config.region = region;
      if (endpoint) config.endpoint = endpoint;

      const credentials: Record<string, unknown> = {};
      if (accessKeyId) credentials.accessKeyId = accessKeyId;
      if (secretAccessKey) credentials.secretAccessKey = secretAccessKey;

      await api.createStore(token, {
        name: name.trim(),
        provider,
        credentialSource,
        writeMode,
        config,
        credentials: Object.keys(credentials).length ? credentials : undefined,
      });
      onCreated();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create store.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal title="Add storage store" onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <label>Store Name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. AWS Production Bucket" required maxLength={255} /></label>
        <div className="two-columns">
          <label>Provider
            <select value={provider} onChange={(e) => setProvider(e.target.value as any)}>
              <option value="local">Local Disk</option>
              <option value="s3">Amazon S3</option>
              <option value="r2">Cloudflare R2</option>
              <option value="vercel_blob">Vercel Blob</option>
            </select>
          </label>
          <label>Write mode
            <select value={writeMode} onChange={(e) => setWriteMode(e.target.value)}>
              <option value="primary">Primary</option>
              <option value="replica">Replica</option>
              <option value="readonly">Read-only</option>
            </select>
          </label>
        </div>

        {provider !== "local" && (
          <>
            <div className="two-columns">
              <label>Bucket / Container<input value={bucket} onChange={(e) => setBucket(e.target.value)} placeholder="my-locker-bucket" /></label>
              <label>Region<input value={region} onChange={(e) => setRegion(e.target.value)} placeholder="us-east-1" /></label>
            </div>
            <label>Endpoint URL (R2 / Custom S3)<input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://<accountid>.r2.cloudflarestorage.com" /></label>
            <div className="two-columns">
              <label>Access Key ID<input value={accessKeyId} onChange={(e) => setAccessKeyId(e.target.value)} placeholder="AKIA..." /></label>
              <label>Secret Access Key<input type="password" value={secretAccessKey} onChange={(e) => setSecretAccessKey(e.target.value)} placeholder="Secret..." /></label>
            </div>
          </>
        )}

        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button className="button button-primary" disabled={working || !name.trim()}>{working && <LoaderCircle className="spin" />}Save store</button>
        </div>
      </form>
    </Modal>
  );
}

// ── Assistant Panel ──────────────────────────────────────────

function AssistantPanel({ token }: { token: string }) {
  const [conversations, setConversations] = useState<AssistantConversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const endOfMessages = useRef<HTMLDivElement>(null);

  // File context attachment state
  const [availableFiles, setAvailableFiles] = useState<LockerFile[]>([]);
  const [selectedFileIds, setSelectedFileIds] = useState<Set<string>>(new Set());
  const [showFilePicker, setShowFilePicker] = useState(false);

  const refreshConversations = useCallback(async () => {
    const result = await api.assistantConversations(token);
    setConversations(result.conversations);
    return result.conversations;
  }, [token]);

  useEffect(() => {
    let active = true;
    refreshConversations().catch((reason) => active && setError(reason instanceof Error ? reason.message : "Could not load conversations.")).finally(() => active && setLoading(false));
    api.items(token, null, "").then((d) => active && setAvailableFiles(d.files)).catch(() => undefined);
    return () => { active = false; };
  }, [refreshConversations, token]);

  useEffect(() => {
    if (!conversationId) { setMessages([]); return; }
    let active = true;
    setLoading(true);
    api.assistantConversation(token, conversationId)
      .then((result) => active && setMessages(result.messages))
      .catch((reason) => active && setError(reason instanceof Error ? reason.message : "Could not load conversation."))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [conversationId, token]);

  useEffect(() => { endOfMessages.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [messages, sending]);

  const startConversation = () => {
    setConversationId(null);
    setMessages([]);
    setError("");
    setSelectedFileIds(new Set());
  };

  const toggleFileAttachment = (fileId: string) => {
    setSelectedFileIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const content = prompt.trim();
    if (!content || sending) return;
    const attachedIds = Array.from(selectedFileIds);
    setPrompt("");
    setSending(true);
    setError("");
    const optimistic: AssistantMessage = { id: `pending-${Date.now()}`, role: "user", content, createdAt: new Date().toISOString() };
    setMessages((current) => [...current, optimistic]);
    try {
      let targetId = conversationId;
      if (!targetId) {
        const created = await api.createAssistantConversation(token, content.slice(0, 60));
        targetId = created.conversation.id;
        setConversationId(targetId);
        setConversations((current) => [created.conversation, ...current]);
      }
      const result = await api.sendAssistantMessage(token, targetId, content, attachedIds);
      setMessages((current) => [...current, result.message]);
      await refreshConversations();
    } catch (reason) {
      setMessages((current) => current.filter((message) => message.id !== optimistic.id));
      setPrompt(content);
      setError(reason instanceof Error ? reason.message : "The assistant could not respond.");
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="assistant-layout">
      <aside className="assistant-history">
        <div className="assistant-history-head">
          <div><p className="eyebrow">WORKSPACE AI</p><h1>Assistant</h1></div>
          <button className="icon-button assistant-new" title="New conversation" aria-label="New conversation" onClick={startConversation}><Plus /></button>
        </div>
        <p className="assistant-note">Answers use your D_Drive files when AI context is enabled.</p>
        {loading && !conversations.length ? <LoadingScreen label="Loading conversations…" compact /> : (
          <div className="conversation-list">
            {conversations.map((conversation) => (
              <button key={conversation.id} className={`conversation-button ${conversation.id === conversationId ? "active" : ""}`} onClick={() => { setConversationId(conversation.id); setError(""); }}>
                <MessageSquare />
                <span><b>{conversation.title}</b><small>{formatDate(conversation.updatedAt)}</small></span>
              </button>
            ))}
            {!conversations.length && <p className="conversation-empty">Start a conversation to ask about files in this workspace.</p>}
          </div>
        )}
      </aside>
      <div className="assistant-chat">
        <header className="assistant-chat-head">
          <div><p className="eyebrow">PRIVATE WORKSPACE CHAT</p><h2>{conversations.find((item) => item.id === conversationId)?.title ?? "New conversation"}</h2></div>
          <span className="assistant-status"><i /> Gemini 3.6 Active</span>
        </header>
        <div className="message-list">
          {!messages.length && !loading && (
            <div className="assistant-welcome">
              <span className="empty-icon"><MessageSquare /></span>
              <h2>Ask about your workspace</h2>
              <p>The assistant can use document context from attached workspace files or semantic vector search. Attach files below or ask directly.</p>
            </div>
          )}
          {messages.map((message) => (
            <article className={`message-bubble ${message.role === "user" ? "from-user" : "from-assistant"}`} key={message.id}>
              <span>{message.role === "user" ? "You" : "D_Drive AI"}</span>
              <p>{message.content}</p>
            </article>
          ))}
          {sending && (
            <article className="message-bubble from-assistant thinking">
              <span>D_Drive AI</span>
              <p><LoaderCircle className="spin" /> Thinking with document context…</p>
            </article>
          )}
          <div ref={endOfMessages} />
        </div>
        <form className="assistant-compose" onSubmit={(event) => void submit(event)}>
          {error && <p className="form-error">{error}</p>}

          {/* Attached Files Bar */}
          {selectedFileIds.size > 0 && (
            <div className="tag-options" style={{ marginBottom: 8, padding: "6px 10px", background: "#f8f9fa", borderRadius: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: "#666" }}>Attached File Context ({selectedFileIds.size}):</span>
              {Array.from(selectedFileIds).map((id) => {
                const f = availableFiles.find((file) => file.id === id);
                if (!f) return null;
                return (
                  <button key={f.id} type="button" className="tag-option selected" onClick={() => toggleFileAttachment(f.id)} style={{ fontSize: 12 }}>
                    <FileText size={12} /> {f.name} <span>✕</span>
                  </button>
                );
              })}
            </div>
          )}

          <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Ask a question about your D_Drive files…" maxLength={20000} disabled={sending} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <button type="button" className="button button-secondary button-small" onClick={() => setShowFilePicker(true)}>
              <FileText size={14} /> {selectedFileIds.size ? `${selectedFileIds.size} file(s) attached` : "+ Attach file for AI context"}
            </button>
            <button className="button button-primary" disabled={!prompt.trim() || sending}>
              {sending ? <LoaderCircle className="spin" /> : <ChevronRight />} Send
            </button>
          </div>
        </form>
      </div>

      {/* File Context Attachment Modal */}
      {showFilePicker && (
        <Modal title="Attach Workspace Files for AI Context" onClose={() => setShowFilePicker(false)}>
          <div className="dialog-form">
            <p className="muted">Select workspace files to feed as explicit context to the AI assistant:</p>
            <div className="tag-options" style={{ maxHeight: 300, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
              {availableFiles.map((file) => (
                <button
                  type="button"
                  key={file.id}
                  className={`tag-option ${selectedFileIds.has(file.id) ? "selected" : ""}`}
                  onClick={() => toggleFileAttachment(file.id)}
                  style={{ width: "100%", justifyContent: "space-between", padding: "8px 12px" }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {fileIcon(file.mimeType)} <b>{file.name}</b> <small>({formatBytes(file.size)})</small>
                  </span>
                  <span>{selectedFileIds.has(file.id) ? "✓ Attached" : "+ Select"}</span>
                </button>
              ))}
              {!availableFiles.length && <p className="muted">No files found in workspace. Upload a file first.</p>}
            </div>
            <div className="dialog-actions" style={{ marginTop: 16 }}>
              <button type="button" className="button button-primary" onClick={() => setShowFilePicker(false)}>Done</button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

// ── Terminal Panel ───────────────────────────────────────────

function TerminalPanel({ token }: { token: string }) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [cwd, setCwd] = useState("/");
  const [command, setCommand] = useState("");
  const [history, setHistory] = useState<Array<{ command: string; cwd: string; output: string; exitCode: number }>>([]);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    let createdId: string | null = null;
    api.createTerminalSession(token).then((session) => {
      createdId = session.sessionId;
      if (!active) { void api.closeTerminalSession(token, session.sessionId).catch(() => undefined); return; }
      setSessionId(session.sessionId);
      setCwd(session.cwd);
      window.setTimeout(() => input.current?.focus(), 0);
    }).catch((reason) => active && setError(reason instanceof Error ? reason.message : "Could not start the D_Drive terminal."));
    return () => { active = false; if (createdId) void api.closeTerminalSession(token, createdId).catch(() => undefined); };
  }, [token]);

  const run = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = command.trim();
    if (!trimmed || !sessionId || working) return;
    setCommand("");
    setWorking(true);
    setError("");
    const commandCwd = cwd;
    try {
      const result = await api.executeTerminal(token, sessionId, trimmed);
      setHistory((current) => [...current, { command: trimmed, cwd: commandCwd, output: result.output, exitCode: result.exitCode }]);
      setCwd(result.cwd);
    } catch (reason) {
      setCommand(trimmed);
      setError(reason instanceof Error ? reason.message : "Command could not be run.");
    } finally {
      setWorking(false);
      window.setTimeout(() => input.current?.focus(), 0);
    }
  };

  return (
    <section className="terminal-page">
      <header className="terminal-heading">
        <div>
          <p className="eyebrow">VIRTUAL WORKSPACE SHELL</p>
          <h1>Terminal</h1>
          <p>Browse this workspace with a safe, read-only command shell.</p>
        </div>
        <span className="terminal-live"><i /> {sessionId ? "Connected" : "Connecting"}</span>
      </header>
      <div className="terminal-window" onClick={() => input.current?.focus()}>
        <div className="terminal-bar">
          <span><i /><i /><i /></span>
          <b>d_drive@workspace:{cwd}</b>
          <small>read-only</small>
        </div>
        <div className="terminal-output">
          <p className="terminal-intro">D_Drive virtual shell — files never leave this workspace.<br />Try <code>help</code>, <code>ls</code>, <code>find report</code>, or <code>cat notes.txt</code>.</p>
          {history.map((entry, index) => (
            <div className="terminal-entry" key={`${entry.command}-${index}`}>
              <p><span>d_drive@workspace</span>:<b>{entry.cwd}</b>$ {entry.command}</p>
              {entry.output && <pre className={entry.exitCode ? "terminal-error" : undefined}>{entry.output}</pre>}
            </div>
          ))}
          {error && <p className="terminal-error terminal-request-error">{error}</p>}
          <form className="terminal-command" onSubmit={(event) => void run(event)}>
            <label><span>d_drive@workspace</span>:<b>{cwd}</b>$</label>
            <input ref={input} value={command} onChange={(event) => setCommand(event.target.value)} disabled={!sessionId || working} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label="Terminal command" />
            {working && <LoaderCircle className="spin" />}
          </form>
        </div>
      </div>
      <p className="terminal-footnote">Only <code>pwd</code>, <code>ls</code>, <code>cd</code>, <code>find</code>, <code>cat</code>, and <code>grep</code> are available. Commands cannot change files or access your computer.</p>
    </section>
  );
}

// ── Account Settings Panel ───────────────────────────────────

function SettingsPanel({
  session,
  onLogout,
  notify,
  onUserUpdate,
}: {
  session: Session;
  onLogout: () => void;
  notify: (msg: string) => void;
  onUserUpdate: (user: { name?: string; email?: string }) => void;
}) {
  const [name, setName] = useState(session.user.name);
  const [email, setEmail] = useState(session.user.email);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [confirmEmailInput, setConfirmEmailInput] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  const handleUpdateProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    setSavingProfile(true);
    setError("");
    try {
      const res = await api.updateProfile(session.token, { name, email });
      onUserUpdate(res.user);
      notify("Profile updated successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    setSavingPassword(true);
    setError("");
    try {
      await api.changePassword(session.token, { currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      notify("Password changed successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change password.");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleting) return;
    if (confirmEmailInput.trim().toLowerCase() !== session.user.email.toLowerCase()) {
      setError("Entered email address does not match your account email.");
      return;
    }
    setDeleting(true);
    try {
      await api.deleteAccount(session.token);
      notify("Your account has been permanently deleted.");
      onLogout();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Account deletion failed.");
      setDeleting(false);
    }
  };

  return (
    <section className="content" style={{ maxWidth: 760, margin: "0 auto", padding: "24px 16px" }}>
      <div style={{ marginBottom: 24 }}>
        <p className="eyebrow">USER PREFERENCES</p>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>Account Settings</h1>
      </div>

      {error && <div className="form-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* Profile Section */}
      <div className="card" style={{ marginBottom: 24, padding: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <UserIcon className="text-muted-foreground" size={20} />
          <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Profile Details</h2>
        </div>
        <form onSubmit={(e) => void handleUpdateProfile(e)} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="form-group">
            <label>Display Name</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="form-group">
            <label>Email Address</label>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div>
            <button className="button button-primary" type="submit" disabled={savingProfile}>
              {savingProfile ? <LoaderCircle className="spin" /> : "Save Profile Changes"}
            </button>
          </div>
        </form>
      </div>

      {/* Security / Password Section */}
      <div className="card" style={{ marginBottom: 24, padding: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <KeyRound className="text-muted-foreground" size={20} />
          <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Security & Password</h2>
        </div>
        <form onSubmit={(e) => void handleChangePassword(e)} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="form-group">
            <label>Current Password</label>
            <input className="input" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
          </div>
          <div className="form-group">
            <label>New Password</label>
            <input className="input" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} required />
          </div>
          <div className="form-group">
            <label>Confirm New Password</label>
            <input className="input" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={8} required />
          </div>
          <div>
            <button className="button button-primary" type="submit" disabled={savingPassword}>
              {savingPassword ? <LoaderCircle className="spin" /> : "Update Password"}
            </button>
          </div>
        </form>
      </div>

      {/* Danger Zone / Delete Account */}
      <div className="card" style={{ padding: 20, borderColor: "#ff4d4f44", background: "#fff5f5" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <Trash2 style={{ color: "#ff4d4f" }} size={20} />
          <h2 style={{ fontSize: 16, fontWeight: 600, color: "#ff4d4f", margin: 0 }}>Danger Zone</h2>
        </div>
        <p style={{ fontSize: 14, color: "#666", marginBottom: 16 }}>
          Permanently delete your account, workspace, files, and all stored data. This action is immediate and cannot be undone.
        </p>
        <button type="button" className="button" style={{ background: "#ff4d4f", color: "#fff", border: "none" }} onClick={() => setShowDeleteModal(true)}>
          <Trash2 size={16} /> Delete Account
        </button>
      </div>

      {/* Account Deletion Confirmation Modal */}
      {showDeleteModal && (
        <Modal title="Delete Account Permanently?" onClose={() => setShowDeleteModal(false)}>
          <div className="dialog-form">
            <p style={{ color: "#ff4d4f", fontWeight: 600 }}>
              Warning: This will permanently erase your user profile, all workspaces, uploaded files, and stored keys.
            </p>
            <p className="muted">
              To confirm deletion, please type your email <b>{session.user.email}</b> below:
            </p>
            <input
              className="input"
              type="email"
              value={confirmEmailInput}
              onChange={(e) => setConfirmEmailInput(e.target.value)}
              placeholder={session.user.email}
              required
            />
            <div className="dialog-actions" style={{ marginTop: 16 }}>
              <button type="button" className="button button-secondary" onClick={() => setShowDeleteModal(false)}>Cancel</button>
              <button
                type="button"
                className="button"
                style={{ background: "#ff4d4f", color: "#fff", border: "none" }}
                disabled={confirmEmailInput.trim().toLowerCase() !== session.user.email.toLowerCase() || deleting}
                onClick={() => void handleDeleteAccount()}
              >
                {deleting ? <LoaderCircle className="spin" /> : "I understand, Delete My Account"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

// ── File Preview (with Transcription panel) ──────────────────

function FilePreview({ file, token, onClose, onDownload }: { file: LockerFile; token: string; onClose: () => void; onDownload: () => void }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  // Transcription state
  const [transcription, setTranscription] = useState<Transcription>(null);
  const [loadingTrans, setLoadingTrans] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

  const isText = file.mimeType.startsWith("text/") || ["application/json", "application/javascript", "application/xml"].includes(file.mimeType) || /\.(md|markdown|csv|json|log|txt|xml|yaml|yml)$/i.test(file.name);
  const isPdf = file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
  const isImage = file.mimeType.startsWith("image/");
  const canTranscribe = isImage || isPdf;

  useEffect(() => {
    let active = true;
    let url: string | null = null;
    api.readFile(token, file).then(async (blob) => {
      url = URL.createObjectURL(blob);
      if (!active) { URL.revokeObjectURL(url); return; }
      setBlobUrl(url);
      if (isText) setText((await blob.text()).slice(0, 1000000));
    }).catch((reason) => active && setError(reason instanceof Error ? reason.message : "Preview could not be loaded.")).finally(() => active && setLoading(false));

    if (canTranscribe) {
      setLoadingTrans(true);
      api.transcription(token, file.id)
        .then((res) => active && setTranscription(res.transcription))
        .catch(() => undefined)
        .finally(() => active && setLoadingTrans(false));
    }

    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [file, isText, canTranscribe, token]);

  const startTranscription = async () => {
    setTranscribing(true);
    try {
      const res = await api.createTranscription(token, file.id);
      setTranscription({
        id: "new",
        status: res.transcription.status as any,
        content: res.transcription.content,
        provider: "local",
        errorMessage: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    } catch (reason) {
      alert(reason instanceof Error ? reason.message : "Transcription failed.");
    } finally {
      setTranscribing(false);
    }
  };

  let viewer: React.ReactNode;
  if (loading) viewer = <LoadingScreen label="Preparing preview…" compact />;
  else if (error) viewer = <div className="preview-empty"><p className="form-error">{error}</p></div>;
  else if (isImage) viewer = <img className="preview-image" src={blobUrl!} alt={file.name} />;
  else if (file.mimeType.startsWith("video/")) viewer = <video className="preview-video" src={blobUrl!} controls autoPlay={false} />;
  else if (file.mimeType.startsWith("audio/")) viewer = <div className="audio-preview"><FileText /><audio src={blobUrl!} controls /></div>;
  else if (isPdf) viewer = <iframe className="preview-pdf" src={blobUrl!} title={file.name} />;
  else if (isText) viewer = <pre className="preview-text">{text}</pre>;
  else viewer = <div className="preview-empty"><span className="empty-icon">{fileIcon(file.mimeType)}</span><h3>Preview unavailable</h3><p className="muted">This file type can still be downloaded.</p></div>;

  return (
    <div className="modal-backdrop preview-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="preview-modal" role="dialog" aria-modal="true" aria-label={`Preview ${file.name}`} onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <div className="preview-title">
            <span className="item-icon">{fileIcon(file.mimeType)}</span>
            <span><b>{file.name}</b><small>{formatBytes(file.size)}</small></span>
          </div>
          <div>
            <button className="icon-button" onClick={onDownload} aria-label="Download"><Download /></button>
            <button className="icon-button" onClick={onClose} aria-label="Close"><X /></button>
          </div>
        </header>
        <div className={`preview-body ${canTranscribe ? "preview-body-split" : ""}`}>
          {viewer}

          {canTranscribe && (
            <div className="transcription-panel">
              <h3>Local OCR / Transcription</h3>
              <p className="muted">Extract text contents locally using pdftotext or Tesseract OCR.</p>

              {loadingTrans ? <p className="muted">Checking transcription...</p> : transcription?.status === "ready" ? (
                <div className="transcription-content">
                  {transcription.content || "(No text extracted)"}
                </div>
              ) : (
                <div>
                  {transcription?.status === "failed" && <p className="form-error">{transcription.errorMessage || "Transcription failed."}</p>}
                  <button className="button button-primary button-wide" disabled={transcribing} onClick={() => void startTranscription()}>
                    {transcribing ? <LoaderCircle className="spin" /> : <RefreshCw />} Run local OCR
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

// ── Modals & Dialogs ─────────────────────────────────────────

function FolderDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setWorking(true); setError("");
    try { await onCreate(name); onClose(); } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create folder."); } finally { setWorking(false); }
  };
  return (
    <Modal title="Create folder" onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <label>Folder name<input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Design assets" required maxLength={255} /></label>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button className="button button-primary" disabled={working}>{working && <LoaderCircle className="spin" />}Create folder</button>
        </div>
      </form>
    </Modal>
  );
}

function TagDialog({ file, token, onClose, onSaved }: { file: LockerFile; token: string; onClose: () => void; onSaved: (message: string) => void }) {
  const [tags, setTags] = useState<LockerTag[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [newTag, setNewTag] = useState("");
  const [color, setColor] = useState("#e26745");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([api.tags(token), api.fileTags(token, file.id)]).then(([all, assigned]) => {
      if (!active) return;
      setTags(all.tags);
      setSelected(new Set(assigned.tags.map((tag) => tag.id)));
    }).catch((reason) => active && setError(reason instanceof Error ? reason.message : "Could not load tags.")).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [file.id, token]);

  const toggle = (tagId: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(tagId)) next.delete(tagId); else next.add(tagId);
    return next;
  });

  const create = async () => {
    const name = newTag.trim();
    if (!name || creating) return;
    setCreating(true); setError("");
    try {
      const result = await api.createTag(token, { name, color });
      setTags((current) => [...current, result.tag].sort((a, b) => a.name.localeCompare(b.name)));
      setSelected((current) => new Set([...current, result.tag.id]));
      setNewTag("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create tag."); } finally { setCreating(false); }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError("");
    try { await api.setFileTags(token, file.id, [...selected]); onSaved("File tags saved."); } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save tags."); } finally { setSaving(false); }
  };

  return (
    <Modal title="Manage tags" onClose={onClose}>
      <form className="dialog-form tag-dialog" onSubmit={(event) => void save(event)}>
        <div className="share-file"><FileText /><span><b>{file.name}</b><small>Select labels to organize this file</small></span></div>
        {loading ? <LoadingScreen label="Loading tags…" compact /> : (
          <>
            <div className="tag-options">
              {tags.map((tag) => (
                <button type="button" key={tag.id} className={`tag-option ${selected.has(tag.id) ? "selected" : ""}`} onClick={() => toggle(tag.id)}>
                  <i style={{ background: tag.color ?? "#73777d" }} />{tag.name}<span>{selected.has(tag.id) ? "✓" : "+"}</span>
                </button>
              ))}
              {!tags.length && <p className="muted">Create your first tag below.</p>}
            </div>
            <div className="new-tag-row">
              <input value={newTag} onChange={(event) => setNewTag(event.target.value)} placeholder="New tag name" maxLength={80} />
              <input className="tag-color" type="color" value={color} onChange={(event) => setColor(event.target.value)} aria-label="Tag color" />
              <button type="button" className="button button-secondary" onClick={() => void create()} disabled={!newTag.trim() || creating}>{creating && <LoaderCircle className="spin" />}Add</button>
            </div>
          </>
        )}
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button className="button button-primary" disabled={loading || saving}>{saving && <LoaderCircle className="spin" />}Save tags</button>
        </div>
      </form>
    </Modal>
  );
}

function ShareDialog({ file, token, onClose, onShared }: { file: LockerFile; token: string; onClose: () => void; onShared: (message: string) => void }) {
  const [password, setPassword] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [maxDownloads, setMaxDownloads] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setWorking(true); setError("");
    try {
      const result = await api.createShare(token, {
        fileId: file.id,
        password: password || undefined,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
        maxDownloads: maxDownloads ? Number(maxDownloads) : undefined,
      });
      await navigator.clipboard.writeText(result.share.url);
      onShared("Share link copied to clipboard.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create share link."); } finally { setWorking(false); }
  };

  return (
    <Modal title="Share file" onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <div className="share-file"><FileText /> <span><b>{file.name}</b><small>{formatBytes(file.size)}</small></span></div>
        <p className="muted">Anyone with the link can download this file. Add limits if you need them.</p>
        <label>Optional password<input type="password" value={password} minLength={password ? 4 : undefined} onChange={(event) => setPassword(event.target.value)} placeholder="Leave blank for public access" /></label>
        <div className="two-columns">
          <label>Expires<input type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} /></label>
          <label>Download limit<input type="number" min="1" value={maxDownloads} onChange={(event) => setMaxDownloads(event.target.value)} placeholder="Unlimited" /></label>
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
          <button className="button button-primary" disabled={working}>{working && <LoaderCircle className="spin" />}Create & copy link</button>
        </div>
      </form>
    </Modal>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <header><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X /></button></header>
        {children}
      </section>
    </div>
  );
}

function LoadingScreen({ label, compact = false }: { label: string; compact?: boolean }) {
  return <div className={compact ? "loading compact" : "loading"}><LoaderCircle className="spin" /><span>{label}</span></div>;
}

// ── Public Pages ─────────────────────────────────────────────

function PublicShare({ token }: { token: string }) {
  const [share, setShare] = useState<{ fileName: string; size: number; requiresPassword: boolean; expiresAt: string | null; downloadsRemaining: number | null } | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    api.publicShare(token).then(({ share }) => setShare(share)).catch((reason) => setError(reason instanceof Error ? reason.message : "Link unavailable.")).finally(() => setLoading(false));
  }, [token]);

  const download = async (event: FormEvent) => {
    event.preventDefault(); setDownloading(true); setError("");
    try { const { downloadUrl } = await api.accessShare(token, password || undefined); window.location.assign(`${apiOrigin}${downloadUrl}`); } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not start download."); setDownloading(false); }
  };

  if (loading) return <LoadingScreen label="Opening shared file…" />;
  return (
    <main className="public-page">
      <div className="public-brand"><span className="brand-mark"><Cloud /></span> D_Drive</div>
      <section className="public-card">
        {share ? (
          <>
            <span className="public-file-icon">{fileIcon("application/octet-stream")}</span>
            <p className="eyebrow">A FILE WAS SHARED WITH YOU</p>
            <h1>{share.fileName}</h1>
            <p className="muted">{formatBytes(share.size)}{share.expiresAt ? ` · Available until ${formatDate(share.expiresAt)}` : ""}{share.downloadsRemaining !== null ? ` · ${share.downloadsRemaining} downloads left` : ""}</p>
            <form onSubmit={download}>
              {share.requiresPassword && <label>Share password<input autoFocus type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter password" required /></label>}
              {error && <p className="form-error">{error}</p>}
              <button className="button button-primary button-wide" disabled={downloading}>{downloading ? <LoaderCircle className="spin" /> : <Download />} Download file</button>
            </form>
          </>
        ) : (
          <>
            <p className="eyebrow">SHARE LINK</p>
            <h1>Link unavailable</h1>
            <p className="muted">{error || "This link has expired, been disabled, or reached its download limit."}</p>
          </>
        )}
      </section>
      <p className="public-footer">Securely shared with D_Drive</p>
    </main>
  );
}

function PublicUpload({ token }: { token: string }) {
  const [linkInfo, setLinkInfo] = useState<PublicUploadLinkInfo | null>(null);
  const [password, setPassword] = useState("");
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [uploadedFiles, setUploadedFiles] = useState<LockerFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.publicUploadLink(token)
      .then((res) => setLinkInfo(res.uploadLink))
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Upload link unavailable."))
      .finally(() => setLoading(false));
  }, [token]);

  const access = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const res = await api.accessUploadLink(token, password || undefined);
      setAccessToken(res.accessToken);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Access failed.");
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || !files.length || !linkInfo) return;
    setUploading(true);
    setError("");
    try {
      const tokenToUse = accessToken || "";
      for (const f of Array.from(files)) {
        const res = await api.publicUploadFile(token, tokenToUse, f);
        setUploadedFiles((current) => [...current, res.file]);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  if (loading) return <LoadingScreen label="Opening upload link…" />;

  return (
    <main className="public-page">
      <div className="public-brand"><span className="brand-mark"><Cloud /></span> D_Drive</div>
      <section className="public-card">
        {linkInfo ? (
          <>
            <span className="public-file-icon"><Upload /></span>
            <p className="eyebrow">UPLOAD DROPBOX</p>
            <h1>{linkInfo.name}</h1>

            {linkInfo.requiresPassword && !accessToken ? (
              <form onSubmit={access}>
                <label>Password required<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter link password" required /></label>
                {error && <p className="form-error">{error}</p>}
                <button className="button button-primary button-wide">Continue</button>
              </form>
            ) : (
              <>
                <div className="public-limits">
                  <span>Files uploaded: <b>{linkInfo.filesUploaded + uploadedFiles.length}</b> {linkInfo.maxFiles ? `/ ${linkInfo.maxFiles}` : ""}</span>
                  {linkInfo.maxFileSize && <span>Max file size: <b>{formatBytes(linkInfo.maxFileSize)}</b></span>}
                </div>

                <div className="public-upload-zone" onClick={() => fileInputRef.current?.click()}>
                  <Upload />
                  <p><b>Click to select files</b> or drop them here</p>
                  <small>Upload directly to workspace</small>
                </div>
                <input ref={fileInputRef} className="sr-only" type="file" multiple onChange={(e) => void handleFiles(e.target.files)} />

                {uploading && <p className="muted"><LoaderCircle className="spin" /> Uploading...</p>}
                {error && <p className="form-error">{error}</p>}

                {uploadedFiles.length > 0 && (
                  <div className="uploaded-files">
                    <p style={{ fontWeight: 600, fontSize: 13, margin: "12px 0 6px" }}>Uploaded successfully:</p>
                    {uploadedFiles.map((f) => (
                      <div className="uploaded-file" key={f.id}>
                        <Check /> <span>{f.name}</span> <small>({formatBytes(f.size)})</small>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <h1>Upload link unavailable</h1>
            <p className="muted">{error || "This upload link has expired or reached its limit."}</p>
          </>
        )}
      </section>
      <p className="public-footer">Powered by D_Drive Dropboxes</p>
    </main>
  );
}

function PublicTrackedLink({ token }: { token: string }) {
  const [info, setInfo] = useState<PublicTrackedLinkInfo | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessing, setAccessing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.publicTrackedLink(token)
      .then((res) => setInfo(res.trackedLink))
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Link unavailable."))
      .finally(() => setLoading(false));
  }, [token]);

  const access = async (e: FormEvent) => {
    e.preventDefault();
    setAccessing(true);
    setError("");
    try {
      const res = await api.accessTrackedLink(token, { email: email || undefined, password: password || undefined });
      setDownloadUrl(res.downloadUrl);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Access failed.");
    } finally {
      setAccessing(false);
    }
  };

  if (loading) return <LoadingScreen label="Opening tracked link…" />;

  return (
    <main className="public-page">
      <div className="public-brand"><span className="brand-mark"><Cloud /></span> D_Drive</div>
      <section className="public-card">
        {info ? (
          <>
            <span className="public-file-icon"><Eye /></span>
            <p className="eyebrow">TRACKED SHARE LINK</p>
            <h1>{info.name}</h1>
            {info.description && <p className="muted">{info.description}</p>}

            <div className="share-file" style={{ margin: "16px 0", textAlign: "left" }}>
              <FileText />
              <span><b>{info.fileName}</b><small>{formatBytes(info.size)}</small></span>
            </div>

            {downloadUrl ? (
              <div>
                <p className="form-success">Access granted!</p>
                <a href={`${apiOrigin}${downloadUrl}`} className="button button-primary button-wide" download>
                  <Download /> Download File
                </a>
              </div>
            ) : (
              <form onSubmit={access}>
                {info.requiresEmail && (
                  <label>Your email address<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required /></label>
                )}
                {info.requiresPassword && (
                  <label>Access password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password" required /></label>
                )}
                {error && <p className="form-error">{error}</p>}
                <button className="button button-primary button-wide" disabled={accessing}>
                  {accessing ? <LoaderCircle className="spin" /> : null} Continue to content
                </button>
              </form>
            )}
          </>
        ) : (
          <>
            <h1>Tracked link unavailable</h1>
            <p className="muted">{error || "This tracked link has expired or been disabled."}</p>
          </>
        )}
      </section>
      <p className="public-footer">Secured with D_Drive Tracked Links</p>
    </main>
  );
}

function InviteAccept({ token }: { token: string }) {
  const [info, setInfo] = useState<{ email: string; role: string; workspaceName: string; expiresAt: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState(false);

  const authToken = localStorage.getItem("pern-locker-token");

  useEffect(() => {
    if (!authToken) {
      setLoading(false);
      return;
    }
    api.inviteInfo(authToken, token)
      .then((res) => setInfo(res.invite))
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Invite unavailable."))
      .finally(() => setLoading(false));
  }, [token, authToken]);

  const accept = async () => {
    if (!authToken) return;
    setAccepting(true);
    setError("");
    try {
      await api.acceptInvite(authToken, token);
      setAccepted(true);
      setTimeout(() => window.location.assign("/"), 1500);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Accept failed.");
    } finally {
      setAccepting(false);
    }
  };

  if (loading) return <LoadingScreen label="Checking invitation…" />;

  return (
    <main className="public-page">
      <div className="public-brand"><span className="brand-mark"><Cloud /></span> D_Drive</div>
      <section className="public-card invite-card">
        {!authToken ? (
          <>
            <h1>Sign in required</h1>
            <p className="muted">Please sign in to your D_Drive account to accept this invitation.</p>
            <a href="/" className="button button-primary button-wide">Sign in to D_Drive</a>
          </>
        ) : accepted ? (
          <>
            <p className="eyebrow">INVITATION ACCEPTED</p>
            <h1>Welcome aboard!</h1>
            <p className="form-success">Redirecting you to your new workspace...</p>
          </>
        ) : info ? (
          <>
            <p className="eyebrow">WORKSPACE INVITATION</p>
            <h1>You've been invited to join</h1>
            <div className="invite-meta"><Users /> {info.workspaceName} ({info.role})</div>
            <p className="muted">This invite was sent to <b>{info.email}</b>.</p>
            {error && <p className="form-error">{error}</p>}
            <button className="button button-primary button-wide" disabled={accepting} onClick={() => void accept()}>
              {accepting ? <LoaderCircle className="spin" /> : null} Accept Invitation
            </button>
          </>
        ) : (
          <>
            <h1>Invitation unavailable</h1>
            <p className="muted">{error || "This invitation has expired or is invalid."}</p>
            <a href="/" className="button button-secondary button-wide">Go to D_Drive</a>
          </>
        )}
      </section>
      <p className="public-footer">D_Drive Workspace Invites</p>
    </main>
  );
}

