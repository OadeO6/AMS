# AI Tutor — Response Artifacts & Structured Rendering

**Status:** v1 — design finalized, ready for implementation.
**Scope:** How the tutor emits non-plain-text response content (fork suggestions, hidden answers, quizzes, and future types) and how the backend and frontend render it. Does not cover session/state model, ingestion, or rate limiting — see the main spec for those.

---

## 1. Purpose

Some tutor responses need to carry more than plain prose: a fork suggestion, a hidden answer the student reveals on demand, a quiz. This defines one general mechanism for all of them, so adding a new type later never requires changing the parser, the streaming pipeline, or the SSE contract — only a registry entry, a renderer, and a prompt line.

---

## 2. Design summary

Two different formats, deliberately:

| Layer | Format | Why |
|---|---|---|
| **Generation** (what Gemini produces) | Plain streaming markdown text, with special regions marked by a `​```tutor_artifact` fence | Preserves token-by-token streaming; avoids asking the model to JSON-escape long prose, which it does unreliably |
| **Storage / wire** (what's persisted and sent to the frontend) | A flat, ordered array of typed blocks: `[{"type": "text", ...}, {"type": "fork_suggestion", ...}, ...]` | Simple, predictable, directly consumable by a `type`-keyed frontend renderer registry |

A backend streaming state machine (§5) converts the first format into the second as the response arrives. **The model never generates the final array directly.**

**Rejected — single JSON envelope for the whole response.** A partial JSON object can't be safely rendered mid-arrival, so this kills incremental streaming. It also forces every plain-text response to be JSON-escaped, not just special blocks, and one malformed field invalidates the entire message instead of one block.

**Rejected — function-calling tools.** The Interactions API cannot combine File Search with function-calling in the same request, and every real course has a File Search store — so a `suggest_fork`-style tool is silently unreachable whenever it would matter. No artifact type here uses function-calling.

---

## 3. Artifact registry

Every artifact type is declared once as a registry entry. It's the single source of truth for the system prompt text (generated from it, never hand-written per type), the streaming parser's behavior, and response validation.

```python
class ArtifactSpec(BaseModel):
    type: str
    usage: str                    # one line — tells the model WHEN to use it
    location: Literal["standalone", "inline"]
    schema_example: dict           # literal JSON shape shown to the model
    worked_example: dict           # a realistic filled-in instance
    validator: type[BaseModel]     # Pydantic class used to parse + validate
```

**`location` determines the wire shape:**

- **`standalone`** — one self-contained fenced JSON block. For small, structured, non-prose payloads.
- **`inline`** — a start marker, then ordinary streamed markdown content, then an end marker carrying a matching `id`. For artifacts that need to carry arbitrary prose — including their own nested code fences or tables — without JSON-encoding it.

**Shipping types:**

| Type | Location | Purpose |
|---|---|---|
| `fork_suggestion` | standalone | Signals the current question would benefit from its own thread |
| `answer_hidder` | inline | Wraps a complete direct answer behind a reveal-on-click card |
| `quiz` | standalone | A short set of check-for-understanding questions, validated against a nested schema |

```json
// fork_suggestion (standalone)
{"type": "fork_suggestion", "topic": "Understanding 2x2 matrices", "reason": "The student is stuck on matrix inversion but the current session is about determinants."}

// answer_hidder (inline — start/end pair)
{"type": "answer_hidder_start", "id": "a1", "summary": "Derivation of the formula"}
... full answer as normal markdown, including its own ```code fences``` if needed ...
{"type": "answer_hidder_end", "id": "a1"}

// quiz (standalone)
{"type": "quiz", "questions": [{"q": "...", "options": ["...", "..."], "answer_index": 0}]}
```

**Why `inline` types use a start/end pair, not one open fence with trailing content:** the parser only treats a fence as structurally meaningful when its tag is exactly `tutor_artifact`. A bare ` ``` ` closing a code example *inside* the hidden content would otherwise be indistinguishable from the fence meant to close the artifact itself — terminating it early and leaking the remainder as visible text. The explicit `_end` marker with matching `id` removes the ambiguity; nested fences of any other tag are invisible to the state machine.

---

## 4. Prompt generation

The system prompt's artifact section is generated from the registry, never edited by hand:

```python
def render_artifact_block(spec: ArtifactSpec) -> str:
    if spec.location == "standalone":
        return (
            f"**{spec.type}** — {spec.usage}\n"
            f"```tutor_artifact\n{json.dumps(spec.schema_example)}\n```\n"
            f"Example:\n```tutor_artifact\n{json.dumps(spec.worked_example)}\n```"
        )
    start = {**spec.schema_example, "type": f"{spec.type}_start"}
    end = {"type": f"{spec.type}_end", "id": spec.schema_example["id"]}
    return (
        f"**{spec.type}** — {spec.usage}\n"
        f"```tutor_artifact\n{json.dumps(start)}\n```\n"
        f"... your content flows here as normal markdown ...\n"
        f"```tutor_artifact\n{json.dumps(end)}\n```"
    )
```

The system prompt builder appends `render_artifact_block(spec)` for every registry entry under an "Available response formats" heading. Adding a type requires no prompt edits — only a new registry entry.

> **Open consideration:** prompt token cost grows linearly with the number of registered types, since every type's schema and worked example are included on every turn. Acceptable at 3 types; revisit (trim worked examples, or scope which types are offered per course) if the registry grows past 6–8.

---

## 5. Streaming state machine

Sits between raw text deltas from Gemini and what gets yielded as visible chunks to the client.

States:

- **`NORMAL`** — text flows straight through, holding back the last ~20 characters as a lookback buffer in case a fence opener is split across chunks.
- **`MAYBE_OPENING`** — the buffered tail partially matches `​```tutor_artifact`. Keep buffering, don't yield, until it either completes (→ parse as standalone, or → `IN_ARTIFACT` if `location=inline` and type ends in `_start`) or diverges (flush the buffer as normal text, back to `NORMAL`).
- **`IN_ARTIFACT`** — used only for `inline` types. Nothing is yielded to the client as a visible chunk; content is buffered separately under the current artifact's `id` until the matching `_end` marker (identified by `type` and `id`) is found, then emitted as one block.
- **Malformed JSON, unknown `type`, or buffer exceeds a cap (~4000 chars) with no closing fence** — treated as a false alarm: flush the buffered raw text as normal visible content and log a warning. Never silently dropped.
- **Stream ends while still `IN_ARTIFACT`** — flush the buffer as plain text rather than discarding it, since it was never confirmed valid.

Before finalizing, **adjacent `text` blocks are merged** into one — block boundaries in storage should reflect meaningful structure, not incidental flush points during streaming.

---

## 6. Storage shape

```json
{
  "blocks": [
    {"type": "text", "content": "Good question. There are two main strategies..."},
    {"type": "answer_hidder", "id": "a1", "summary": "Derivation of the formula", "content": "The full worked answer..."},
    {"type": "fork_suggestion", "topic": "Load factor and dynamic resizing", "reason": "..."}
  ],
  "prompt_token_count": 412,
  "candidate_token_count": 188
}
```

Array order is display order — no separate `position`/`index` field. `id` is only present on `inline`-type blocks, where it originated as the start/end pairing key; by storage time it's just a stable frontend key (React key, reveal-state tracking), not something re-matched against anything else.

---

## 7. SSE contract

Each block is emitted as soon as it's confirmed complete, not batched at the end of the turn — so, for example, an `answer_hidder` card can render while the rest of the message is still streaming:

```
event: block
data: {"message_id": "...", "block": {"type": "fork_suggestion", "topic": "...", "reason": "..."}}

event: block
data: {"message_id": "...", "block": {"type": "answer_hidder", "id": "a1", "summary": "...", "content": "..."}}

event: done
data: {"message_id": "..."}
```

Plain `text` blocks continue to stream as ordinary `data: <chunk>` frames — `event: block` is only used for non-text types, so normal prose isn't held back waiting for block boundaries. `event: done` signals no further blocks are coming for this turn.

---

## 8. Frontend rendering

A `type`-keyed component registry, mirroring the backend registry (kept in sync by hand — no automatic codegen link between them; worth a comment at both registries flagging this as the one place drift can occur):

```ts
const ARTIFACT_RENDERERS: Record<string, React.FC<any>> = {
  text: MarkdownBlock,
  fork_suggestion: ForkSuggestionCard,
  answer_hidder: AnswerHidderCard,
  quiz: QuizCard,
};
```

An unrecognized `type` falls back to a generic collapsed notice rather than crashing — so a backend that ships a new artifact type ahead of a frontend deploy degrades gracefully. `answer_hidder` and `quiz` render their own `content`/`q` text through the same `MarkdownBlock` renderer used for plain `text` blocks — one markdown renderer total, mounted in different places, not a custom parser per artifact type.

---

## 9. Extending the registry

Adding a new artifact type touches exactly three places:

1. A new `ArtifactSpec` entry + a Pydantic validator class in the discriminated union.
2. One `usage` line — the prompt regenerates itself from the registry.
3. One frontend renderer keyed by `type`.

No changes to the fence syntax, the streaming state machine, or the SSE event contract.

---

## 10. Known risks

- The state machine is the trickiest piece of new code in this feature — needs dedicated unit tests for: fence markers split across multiple stream chunks, malformed JSON inside a fence, unknown `type` values, and stream termination mid-`IN_ARTIFACT`.
- `quiz` validation must check its nested structure strictly (each question has `options` and a valid `answer_index`), not just confirm the top-level key is present.
- Prompt size growth with registry size (§4) is unresolved — flagged, not blocking at 3 types.

---

## 11. Integration note for the main spec

This replaces the function-calling-based fork suggestion mechanism described in the main spec's §4.1 (Forking) — that tool is dead code in practice, as noted in §2 above. `ChatMessage.metadata_json` moves from a flat `fork_suggestion` key to the `{"blocks": [...]}` shape in §6; any existing read path against the old key needs updating accordingly.
