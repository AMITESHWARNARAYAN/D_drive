import { config } from "../config.js";

export type LocalAiMessage = { role: "system" | "user" | "assistant"; content: string };

export async function chatWithOllama(messages: LocalAiMessage[]) {
  // Option 1: Groq API Key (gsk_...)
  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${groqKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
        }),
        signal: AbortSignal.timeout(30_000),
      });

      if (response.ok) {
        const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const text = data.choices?.[0]?.message?.content?.trim();
        if (text) return text;
      }
    } catch (err: any) {
      console.warn("Groq API error, attempting fallback:", err?.message);
    }
  }

  // Option 2: Google Gemini API Key
  if (config.geminiApiKey) {
    try {
      const systemMsg = messages.find((m) => m.role === "system");
      const chatMsgs = messages.filter((m) => m.role !== "system");

      const contents = chatMsgs.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

      const body: Record<string, unknown> = { contents };
      if (systemMsg) {
        body.systemInstruction = { parts: [{ text: systemMsg.content }] };
      }

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${config.geminiApiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(30_000),
        },
      );

      if (response.ok) {
        const data = (await response.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return text;
      } else {
        const errText = await response.text().catch(() => "");
        console.warn("Gemini API error, falling back to Ollama:", response.status, errText);
      }
    } catch (error: any) {
      console.warn("Gemini API request failed, falling back to Ollama:", error?.message);
    }
  }

  // Option 3: Local Ollama
  let response: Response;
  try {
    response = await fetch(`${config.ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: config.ollamaModel, messages, stream: false }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new Error(
      `AI Assistant is unavailable. Please get a free API Key (Google AI Studio or Groq Cloud) or start local Ollama with model '${config.ollamaModel}'.`,
    );
  }
  if (!response.ok) {
    throw new Error(`Local AI request failed (${response.status}). Ensure '${config.ollamaModel}' is installed in Ollama.`);
  }
  const data = (await response.json()) as { message?: { content?: string } };
  const content = data.message?.content?.trim();
  if (!content) throw new Error("Local AI returned an empty response.");
  return content;
}
