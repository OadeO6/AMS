import Cookies from "js-cookie";

const SERVER_IP = process.env.NEXT_PUBLIC_SERVER_IP;
const defaultHost = SERVER_IP ? SERVER_IP : "localhost";
const API_URL = process.env.NEXT_PUBLIC_API_URL || `http://${defaultHost}:8000/api/v1`;

/**
 * Calls POST /tutor/sessions/{sessionId}/chat using fetch + ReadableStream
 * so SSE chunks are parsed progressively.
 *
 * Includes a 401 → token-refresh → retry cycle (mirrors the axios interceptor
 * in api.ts) so that an expired access token does not silently fail with 401.
 *
 * @param sessionId   Backend session UUID
 * @param message     The student's message text
 * @param onChunk     Called with each incremental text chunk as it arrives
 * @returns           The full assembled response text
 */
export async function streamTutorChat(
  sessionId: string,
  message: string,
  onChunk: (partial: string) => void,
  mode: "student" | "lecturer" = "student"
): Promise<{ text: string; metadata?: any }> {
  const endpoint = mode === "student"
    ? `/tutor/sessions/${sessionId}/chat`
    : `/tutor/lecturer-test/sessions/${sessionId}/chat`;

  const response = await fetchWithAuthRetry(
    `${API_URL}${endpoint}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ student_message: message }),
    }
  );

  if (!response.body) {
    throw new Error("Response body is null — no SSE stream.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let fullText = "";
  let buffer = "";
  let metadata: any = undefined;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    // Decode the chunk and add to buffer
    buffer += decoder.decode(value, { stream: true });

    // SSE messages are delimited by double newlines (\n\n)
    const parts = buffer.split("\n\n");

    // The last entry may be an incomplete message — keep it in buffer
    buffer = parts.pop() ?? "";

    for (const part of parts) {
      const lines = part.trim().split("\n");

      // Check for special event lines (event: metadata | event: error)
      const eventLine = lines.find((l) => l.startsWith("event:"));
      if (eventLine) {
        if (eventLine === "event: metadata") {
          const dataLine = lines.find(l => l.startsWith("data:"));
          if (dataLine) {
            try {
              metadata = JSON.parse(dataLine.replace(/^data:\s?/, ""));
            } catch (e) {
              console.error("Failed to parse metadata", e);
            }
          }
        } else if (eventLine === "event: error") {
          const dataLine = lines.find(l => l.startsWith("data:"));
          if (dataLine) {
            console.error("Tutor SSE Error:", dataLine.replace(/^data:\s?/, ""));
          }
        }
        // Skip events, they don't contain chat text
        continue;
      }

      // Collect all data: lines in this SSE message
      const dataLines = lines
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.replace(/^data:\s?/, ""));

      if (dataLines.length === 0) continue;

      const chunk = dataLines.join("\n");
      fullText += chunk;
      
      // Strip json fork_suggestion block before passing to UI
      const cleanText = fullText.replace(/```json fork_suggestion[\s\S]*?(```|$)/, "").trim();
      onChunk(cleanText); // pass the running total so callers can replace text in-place
    }
  }

  // Flush any remaining buffer content (shouldn't normally happen)
  if (buffer.trim()) {
    const lines = buffer.trim().split("\n");
    const hasEvent = lines.some((l) => l.startsWith("event:"));
    if (!hasEvent) {
      const dataLines = lines
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.replace(/^data:\s?/, ""));
      if (dataLines.length > 0) {
        const chunk = dataLines.join("\n");
        fullText += chunk;
        const cleanText = fullText.replace(/```json fork_suggestion[\s\S]*?(```|$)/, "").trim();
        onChunk(cleanText);
      }
    }
  }

  const finalCleanText = fullText.replace(/```json fork_suggestion[\s\S]*?(```|$)/, "").trim();
  return { text: finalCleanText, metadata };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Wraps `fetch` with a single 401 → token-refresh → retry cycle, mirroring
 * the axios interceptor in `api.ts` so that the raw SSE fetch never silently
 * fails with 401 when the access token has just expired.
 */
async function fetchWithAuthRetry(
  url: string,
  init: RequestInit,
  _isRetry = false
): Promise<Response> {
  const token = Cookies.get("access_token");

  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string>),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const response = await fetch(url, { ...init, headers });

  if (response.status === 401 && !_isRetry) {
    // Attempt a token refresh exactly once
    const refreshToken = Cookies.get("refresh_token");
    if (!refreshToken) {
      // No refresh token available — clear session and redirect
      redirectToLogin();
      const err = new Error("HTTP 401") as any;
      err.status = 401;
      throw err;
    }

    try {
      const refreshRes = await fetch(`${API_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });

      if (!refreshRes.ok) {
        redirectToLogin();
        const err = new Error("HTTP 401") as any;
        err.status = 401;
        throw err;
      }

      const refreshData = await refreshRes.json();
      Cookies.set("access_token", refreshData.access_token);
      if (refreshData.refresh_token) {
        Cookies.set("refresh_token", refreshData.refresh_token);
      }

      // Retry the original SSE request with the fresh token
      return fetchWithAuthRetry(url, init, true);
    } catch {
      redirectToLogin();
      const err = new Error("HTTP 401") as any;
      err.status = 401;
      throw err;
    }
  }

  if (!response.ok) {
    const err = new Error(`HTTP ${response.status}`) as any;
    err.status = response.status;
    throw err;
  }

  return response;
}

function redirectToLogin(): void {
  Cookies.remove("access_token");
  Cookies.remove("refresh_token");
  if (typeof window !== "undefined") {
    window.location.href = "/";
  }
}
