// TuxAI - shared fallback helpers (pure, no DOM or storage access).
//
// A model can fail to answer because the provider filtered/refused the input
// (often surfaced as an empty stream plus a finish/stop reason). These helpers
// classify that failure and build the fixed primary -> fallback model chain.

// "cloud::<provider>::<model>" or "server::<type>::<model>"
export function parseModelRef(ref) {
  const raw = String(ref || "").trim();
  if (!raw) return null;
  const [kind, key, ...modelParts] = raw.split("::");
  const model = modelParts.join("::");
  if ((kind !== "cloud" && kind !== "server") || !key || !model) return null;
  return { kind, key, model };
}

const REFUSAL_FINISH_REASONS = new Set([
  "content_filter",
  "refusal",
  "safety",
  "recitation",
  "blocklist",
  "prohibited_content",
  "spii",
  "error_toxic",
  "error_limit",
]);

// Returns "refused" when the provider explicitly said it filtered/refused,
// "empty" when the response finished without any text or tool calls, or null
// when there is a real answer (or a tool call the caller should process).
export function classifyFailure({ text, finishReason, refusal, blocked, toolCalls } = {}) {
  const answer = typeof text === "string" ? text : "";
  const hasToolCalls =
    (Array.isArray(toolCalls) && toolCalls.length > 0) ||
    (Number.isInteger(toolCalls) && toolCalls > 0);
  if (hasToolCalls) return null;

  if (refusal || blocked) return "refused";

  const reason = String(finishReason || "").trim().toLowerCase();
  if (reason && REFUSAL_FINISH_REASONS.has(reason)) return "refused";

  if (!answer.trim()) return "empty";
  return null;
}

// Provider APIs sometimes report content moderation as an HTTP 400/403 error
// (for example DeepSeek's "Content Exists Risk") instead of an empty stream.
// Treat those as refusals so the fallback chain still runs.
export function classifyHttpFailure(status, bodyText) {
  const code = Number(status);
  if (code !== 400 && code !== 403 && code !== 422) return null;
  const body = String(bodyText || "");
  if (
    /content[_ -]?(filter|policy)|content exists risk|policy violation|moderation|safety|refus|sensitive/i.test(
      body
    ) ||
    /(内容|文本).{0,8}(审核|违规|安全)|敏感内容/.test(body)
  ) {
    return "refused";
  }
  return null;
}

// Fixed two-level chain: primary model -> fallback model. An empty fallback
// ref or a disabled auto-switch means "never switch"; no automatic third
// candidate is invented.
export function buildFallbackChain({ primaryRef, fallbackRef, autoSwitch } = {}) {
  const primary = String(primaryRef || "").trim();
  const fallback = String(fallbackRef || "").trim();
  const chain = [];
  if (primary) chain.push(primary);
  if (autoSwitch && fallback && fallback !== primary) chain.push(fallback);
  return chain;
}
