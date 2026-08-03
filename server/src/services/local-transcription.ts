import fs from "node:fs/promises";
import { createRequire } from "node:module";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const require = createRequire(import.meta.url);
const pdfModule = require("pdf-parse");
const run = promisify(execFile);

export function canTranscribe(mimeType: string) {
  return mimeType.startsWith("image/") || mimeType === "application/pdf";
}

async function extractPdfText(buffer: Buffer): Promise<string> {
  if (pdfModule.PDFParse) {
    const parser = new pdfModule.PDFParse({ data: buffer });
    const res = await parser.getText();
    return (typeof res === "string" ? res : res?.text || "").trim();
  }
  const fn = typeof pdfModule === "function" ? pdfModule : pdfModule.default;
  if (typeof fn === "function") {
    const res = await fn(buffer);
    return (res?.text || "").trim();
  }
  return "";
}

export async function transcribeLocally(filePath: string, mimeType: string) {
  try {
    if (mimeType === "application/pdf") {
      try {
        const buffer = await fs.readFile(filePath);
        const text = await extractPdfText(buffer);
        if (text) return text;
      } catch {
        // Fallback to pdftotext CLI if pdf-parse fails
      }
      const { stdout } = await run("pdftotext", [filePath, "-"], { maxBuffer: 20 * 1024 * 1024, timeout: 120_000 });
      return stdout.trim();
    }
    if (mimeType.startsWith("image/")) {
      const { stdout } = await run("tesseract", [filePath, "stdout", "-l", "eng"], { maxBuffer: 20 * 1024 * 1024, timeout: 120_000 });
      return stdout.trim();
    }
  } catch (error: any) {
    if (error.code === "ENOENT") {
      throw new Error(
        mimeType === "application/pdf"
          ? "Could not extract text from PDF file."
          : "Local image OCR requires Tesseract to be installed on PATH.",
      );
    }
    throw new Error(`Local transcription failed: ${error.stderr?.trim() || error.message}`);
  }
  throw new Error("This file type is not supported by the local transcription service.");
}
