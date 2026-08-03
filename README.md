# D_Drive — Full-Stack Private Cloud Storage & AI Workspace

**D_Drive** is an enterprise-grade, high-performance private cloud storage and local AI workspace platform built on the **PERN** stack (**PostgreSQL, Express, React, Node.js**).

D_Drive provides secure file management, chunked resumable uploads, Content-Addressable Storage (CAS), full-text & vector semantic document search, native PDF text extraction, trackable sharing links, and an integrated AI assistant powered by Google Gemini and local LLMs.

---

## ⚡ Key Features

- 🔐 **Authentication & RBAC**: JWT + bcrypt authentication, workspace isolation, and custom role-based access control.
- 📁 **File & Folder Management**: Dynamic folder hierarchy, multi-file uploads, drag-and-drop file movement, and recursive folder deletion.
- ⚡ **Chunked Resumable Uploads & CAS**: High-speed chunked file uploads with SHA-256 Content-Addressable Storage (CAS) instant deduplication.
- 🧠 **Dual-Engine Search**:
  - **Full-Text Search (FTS)**: Instant phrase matching across workspace document contents.
  - **Vector Semantic Search (QMD)**: Concept-based search that finds relevant text even without exact keyword matches.
- 📄 **Native Document Extraction**: Built-in native PDF text extraction (`pdf-parse`) and OCR integration.
- 🤖 **AI Assistant with Document Context (RAG)**:
  - Powered by **Google Gemini 3.6 Flash** and local **Ollama** LLMs.
  - Direct file attachment capability (`+ Attach file for AI context`) to feed document contents into AI queries.
- 🔗 **Trackable Share Links**: Generate secure download & viewing links with optional password protection, expiration dates, and view counts.
- 📚 **Knowledge Bases**: Tag-based dynamic document collections for local AI context.
- ⚙️ **Account Settings & Security**: Profile management, password updates, and self-service account deletion.
- 💻 **Virtual Workspace Terminal**: Read-only virtual shell (`pwd`, `ls`, `cd`, `cat`, `grep`, `find`) for exploring your workspace via CLI.

---

## 🛠️ Technology Stack

- **Frontend**: React 18, Vite, TypeScript, Lucide Icons, Vanilla CSS (Glassmorphism design system)
- **Backend**: Node.js, Express, TypeScript, PostgreSQL (`pg`), JWT, bcrypt
- **Search & AI Engines**: QMD (Vector Search), FTS (Full-Text Search), Google Gemini 3.6 Flash API, Ollama
- **Database & Storage**: PostgreSQL (relational metadata), Local Storage / Disk Blobs

---

## 🚀 Quick Start (Run Locally)

### 1. Database Setup
Ensure PostgreSQL is running locally or via Docker:

```bash
docker compose up -d
```

### 2. Environment Configuration
Copy `.env.example` to `.env` and set your credentials:

```env
PORT=4000
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/pern_locker
JWT_SECRET=your_secure_jwt_secret
GEMINI_API_KEY=your_gemini_api_key
OLLAMA_MODEL=llama3.2
```

### 3. Install Dependencies & Run Database Migrations

```bash
npm install
npm run db:migrate
```

### 4. Start Development Server

```bash
npm run dev
```

Open `http://localhost:5173` in your browser.

---

## 📜 API Architecture

| Category | Endpoint | Description |
| --- | --- | --- |
| **Auth** | `POST /api/auth/register` | Register new user & workspace |
| **Auth** | `POST /api/auth/login` | Authenticate user |
| **Users** | `PATCH /api/users/me` | Update user profile |
| **Users** | `DELETE /api/users/me` | Delete account & files |
| **Files** | `GET /api/items` | List folders & files |
| **Files** | `POST /api/files` | Upload file |
| **Folders**| `DELETE /api/folders/:id` | Recursive folder cleanup |
| **AI** | `POST /api/assistant/conversations/:id/messages` | AI Chat with file context |
| **Search** | `GET /api/search` | Full-text & vector semantic search |

---

## 👨‍💻 Author

**Amiteshwar Narayan**  
GitHub: [@AMITESHWARNARAYAN](https://github.com/AMITESHWARNARAYAN)
