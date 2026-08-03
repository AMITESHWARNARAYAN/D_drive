import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
dotenv.config({ path: path.join(projectRoot, ".env") });

const required = (name: string, fallback?: string) => {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
};

export const config = {
  port: Number(process.env.PORT ?? 4000),
  clientUrl: process.env.CLIENT_URL ?? "http://localhost:5173",
  databaseUrl: required("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/pern_locker"),
  jwtSecret: required("JWT_SECRET", process.env.NODE_ENV === "production" ? undefined : "change-this-development-secret"),
  encryptionKey: required("ENCRYPTION_KEY", process.env.NODE_ENV === "production" ? undefined : "change-this-development-encryption-key"),
  uploadDir: path.resolve(process.env.UPLOAD_DIR ?? "uploads"),
  qmdServiceUrl: process.env.QMD_SERVICE_URL?.replace(/\/$/, ""),
  qmdApiSecret: process.env.QMD_API_SECRET,
  ftsServiceUrl: process.env.FTS_SERVICE_URL?.replace(/\/$/, ""),
  ftsApiSecret: process.env.FTS_API_SECRET,
  ollamaUrl: (process.env.OLLAMA_URL ?? "http://localhost:11434").replace(/\/$/, ""),
  ollamaModel: process.env.OLLAMA_MODEL ?? "llama3.2",
  geminiApiKey: process.env.GEMINI_API_KEY,
};
