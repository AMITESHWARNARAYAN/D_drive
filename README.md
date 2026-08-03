# Locker — PERN edition

A clean-room starter implementation of Locker using the PERN stack:

- **React + Vite** client
- **Express + Node.js** REST API
- **PostgreSQL** database (not MongoDB)
- Local disk storage for uploaded file bytes; the PostgreSQL database holds metadata

The original Next.js/tRPC implementation in the repository root is intentionally untouched. This folder is a standalone replacement you can extend.

## Included in this first version

- Email/password registration and login using bcrypt and JWT
- A personal workspace created automatically at registration
- Create folders, browse folders, upload files, search, and download
- Create public download links, optionally with a password, expiry, and download limit
- A responsive React dashboard modeled around Locker’s file workspace experience

## Run locally

1. Start PostgreSQL:

   ```bash
   docker compose up -d
   ```

2. Copy `.env.example` to `.env` and set a real `JWT_SECRET`. The React client also reads its `VITE_` variables from this same root `.env` file.

3. Install packages and create tables:

   ```bash
   npm install
   npm run db:migrate
   ```

4. Start client and server:

   ```bash
   npm run dev
   ```

   Open `http://localhost:5173`.

## Local semantic search

Locker can run semantic and full-text search entirely on your machine using the original Locker QMD and FTS services. They store embeddings and FTS5 indexes in local Docker volumes and do not use an API key or paid search provider.

```bash
docker compose --profile search up -d
```

Keep `QMD_SERVICE_URL=http://localhost:9600` and `FTS_SERVICE_URL=http://localhost:9700` in `.env`. New text, Markdown, JSON, XML, and JavaScript/TypeScript uploads are indexed automatically. Query `GET /api/search?query=<text>` to receive filename, full-text, and semantic-content matches.

## Local AI assistant

The assistant uses [Ollama](https://ollama.com/) locally rather than a paid model API. Install Ollama, then download a model once:

```bash
ollama pull llama3.2
```

The assistant API uses the local semantic index to provide matching workspace-file context. Set `OLLAMA_MODEL` if you use another locally installed model.

## Local image and PDF transcription

The transcription API uses free local command-line software, not an OCR API:

- Install **Tesseract OCR** for image files.
- Install **Poppler** (`pdftotext`) for PDFs.

After adding either tool to your system `PATH`, call `POST /api/transcriptions/:fileId`. Extracted text is stored in PostgreSQL and added to both local search indexes.

## Why this is PERN, not MERN

MERN specifically means MongoDB, Express, React, and Node. Since you chose PostgreSQL, this is conventionally called **PERN**. PostgreSQL replaces MongoDB while React, Express, and Node remain the same.

## Main routes

| Area | Route |
| --- | --- |
| Auth | `POST /api/auth/register`, `POST /api/auth/login` |
| Current workspace | `GET /api/workspaces/current` |
| Browser contents | `GET /api/items?parentId=<uuid>` |
| Folders | `POST /api/folders` |
| Upload / download | `POST /api/files`, `GET /api/files/:id/download` |
| Share links | `POST /api/shares`, `GET /api/shares/:token` |
