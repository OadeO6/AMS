import Cookies from "js-cookie";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

/**
 * Calls POST /tutor/sessions/{sessionId}/chat using fetch + ReadableStream
 * so SSE chunks are parsed progressively.
 *
 * @param sessionId   Backend session UUID
 * @param message     The student's message text
 * @param onChunk     Called with each incremental text chunk as it arrives
 * @returns           The full assembled response text
 */
export async function streamTutorChat(
  sessionId: string,
  message: string,
  onChunk: (partial: string) => void
): Promise<string> {
  const token = Cookies.get("access_token");

  const response = await fetch(
    `${API_URL}/tutor/sessions/${sessionId}/chat`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ student_message: message }),
    }
  );

  if (!response.ok) {
    const err = new Error(`HTTP ${response.status}`) as any;
    err.status = response.status;
    throw err;
  }

  if (!response.body) {
    throw new Error("Response body is null — no SSE stream.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let fullText = "";
  let buffer = "";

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
        // Skip metadata / error events — they don't contain chat text
        continue;
      }

      // Collect all data: lines in this SSE message
      const dataLines = lines
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.replace(/^data:\s?/, ""));

      if (dataLines.length === 0) continue;

      const chunk = dataLines.join("\n");
      fullText += chunk;
      onChunk(fullText); // pass the running total so callers can replace text in-place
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
        onChunk(fullText);
      }
    }
  }

  return fullText;
}
