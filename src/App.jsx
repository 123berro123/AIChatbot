// src/App.jsx
import { useRef, useState, useCallback } from "react";
import styles from "./App.module.css";
import { Chat } from "./components/chat/chat.jsx";
import { Controls } from "./components/controlls/controls.jsx";
import { Loader } from "./components/Loader/loader.jsx";
import { GoogleGenerativeAI } from "@google/generative-ai";

// ====== ENV & CLIENTS ======
const GEMINI_API_KEY = import.meta.env.VITE_GOOGLE_AI_API_KEY;
if (!GEMINI_API_KEY) throw new Error("❌ Google API key is missing. Check your .env file.");

const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

// Preferred order: fast -> pro -> deepseek
const FALLBACK_MODELS = [
  { type: "gemini", name: "gemini-1.5-flash" },
  { type: "gemini", name: "gemini-1.5-flash-8b" },
  { type: "gemini", name: "gemini-1.5-pro" },
  { type: "deepseek", name: "deepseek-chat" }, // or "deepseek-coder" for code-heavy chats
];

// ====== GEMINI HELPERS ======
function getModel(name) {
  return genAI.getGenerativeModel({ model: name });
}

// Single streaming attempt with Gemini
async function streamOnceGemini(model, userText, onChunk) {
  const m = typeof model === "string" ? getModel(model) : model;

  try {
    const stream = await m.generateContentStream({
      contents: [{ role: "user", parts: [{ text: userText }] }],
    });

    let full = "";
    for await (const chunk of stream.stream) {
      const piece = chunk.text();
      if (!piece) continue;
      full += piece;
      onChunk?.(piece, full);
    }
    return full;
  } catch (err) {
    const msg = String(err?.message || err);
    if (msg.includes("503") || msg.toLowerCase().includes("overloaded")) {
      const e = new Error("OVERLOADED_503");
      e.code = "OVERLOADED_503";
      throw e;
    }
    throw err;
  }
}

// Retry Gemini with backoff (overload-only)
async function streamWithRetryGemini(modelName, userText, onChunk, { retries = 2, baseDelay = 1200 } = {}) {
  let attempt = 0;
  while (true) {
    try {
      return await streamOnceGemini(modelName, userText, onChunk);
    } catch (err) {
      if (err?.code === "OVERLOADED_503" && attempt < retries) {
        const wait = baseDelay * Math.pow(2, attempt); // 1.2s, 2.4s, 4.8s...
        await new Promise((r) => setTimeout(r, wait));
        attempt += 1;
        continue;
      }
      throw err;
    }
  }
}

// ====== DEEPSEEK STREAMING ======
async function streamDeepSeek(userText, onChunk, abortSignal) {
  const DS_KEY = import.meta.env.VITE_Deepseek_API_KEY;
  if (!DS_KEY) throw new Error("❌ DeepSeek API key is missing. Check your .env file.");

  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${DS_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "deepseek-chat", // switch to "deepseek-coder" if preferred
      messages: [{ role: "user", content: userText }],
      stream: true,
    }),
    signal: abortSignal,
  });

  if (!response.ok) {
    // surface status for upper-layer fallback
    throw new Error(`DeepSeek request failed: ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let full = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value, { stream: true });
    const lines = chunk.split("\n").filter((line) => line.trim());

    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      const data = line.slice(6).trim();
      if (data === "[DONE]") break;

      try {
        const json = JSON.parse(data);
        const token = json.choices?.[0]?.delta?.content || "";
        if (token) {
          full += token;
          onChunk?.(token, full);
        }
      } catch {
        // ignore malformed keepalives
      }
    }
  }

  return full;
}

// ====== GENERIC FALLBACK PIPELINE ======
async function streamWithFallback(models, userText, onChunk, options, getAbortSignal) {
  let lastErr = null;
  for (const m of models) {
    try {
      if (m.type === "gemini") {
        return await streamWithRetryGemini(m.name, userText, onChunk, options);
      } else if (m.type === "deepseek") {
        const signal = getAbortSignal?.();
        return await streamDeepSeek(userText, onChunk, signal);
      }
    } catch (err) {
      lastErr = err;
      // continue trying the next model
      continue;
    }
  }
  throw lastErr || new Error("Streaming failed for all models.");
}

// ====== APP ======
export default function App() {
  const [messages, setMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  // Cancellation (UI stop)
  const cancelledRef = useRef(false);

  // AbortController only affects fetch-based (DeepSeek) requests
  const deepseekAbortRef = useRef(null);

  const handleSend = useCallback(async (content) => {
    if (!content?.trim()) return;

    // Add user + assistant placeholder atomically
    let placeholderIndex = -1;
    setMessages((prev) => {
      const next = [...prev, { role: "user", content }, { role: "assistant", content: "" }];
      placeholderIndex = next.length - 1;
      return next;
    });

    setIsLoading(true);
    cancelledRef.current = false;

    // Replace the placeholder progressively
    const updateAssistant = (full) => {
      if (cancelledRef.current) return;
      setMessages((prev) => {
        const next = [...prev];
        const idx = Math.min(placeholderIndex, next.length - 1);
        next[idx] = { role: "assistant", content: full };
        return next;
      });
    };

    // Provide an AbortSignal for DeepSeek only
    const getAbortSignal = () => {
      // Recreate controller for each send
      if (deepseekAbortRef.current) {
        try {
          deepseekAbortRef.current.abort();
        } catch {}
      }
      deepseekAbortRef.current = new AbortController();
      return deepseekAbortRef.current.signal;
    };

    try {
      await streamWithFallback(
        FALLBACK_MODELS,
        content,
        (_piece, full) => updateAssistant(full),
        { retries: 2, baseDelay: 1200 },
        getAbortSignal
      );
    } catch (err) {
      const readable =
        err?.code === "OVERLOADED_503"
          ? "⚠️ The AI is overloaded. Please try again shortly."
          : `⚠️ ${err?.message || "Streaming failed"}`;
      setMessages((prev) => [...prev, { role: "system", content: readable }]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleStop = useCallback(() => {
    cancelledRef.current = true;
    // Abort only affects DeepSeek fetch; Gemini is gated by the cancelledRef
    try {
      deepseekAbortRef.current?.abort();
    } catch {}
    setIsLoading(false);
  }, []);

  return (
    <div className={styles.app}>
      {isLoading && <Loader />}

      <header className={styles.header}>
        <img src="/chat-bot.png" className={styles.logo} alt="Chatbot Logo" />
        <h2 className={styles.title}>AI Chatbot</h2>
      </header>

      <div className={styles.chatContainer}>
        <Chat messages={messages} />
      </div>

      <Controls isDisabled={isLoading} onSend={handleSend} onStop={handleStop} />
    </div>
  );
}
