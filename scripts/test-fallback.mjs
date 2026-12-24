import assert from "node:assert/strict";
import {
  buildFallbackChain,
  classifyFailure,
  classifyHttpFailure,
  parseModelRef,
} from "../lib/fallback.js";

// Ref parsing
assert.deepEqual(parseModelRef("cloud::openai::gpt-4o-mini"), {
  kind: "cloud",
  key: "openai",
  model: "gpt-4o-mini",
});
assert.deepEqual(parseModelRef("server::ollama::qwen2::7b"), {
  kind: "server",
  key: "ollama",
  model: "qwen2::7b",
});
assert.equal(parseModelRef(""), null);
assert.equal(parseModelRef("cloud::openai"), null);

// Failure classification
assert.equal(classifyFailure({ text: "hello" }), null);
assert.equal(classifyFailure({ text: "", toolCalls: [{ id: "t" }] }), null);
assert.equal(classifyFailure({ text: "", toolCalls: 1 }), null);
assert.equal(classifyFailure({ text: "", finishReason: "stop" }), "empty");
assert.equal(
  classifyFailure({ text: "", finishReason: "content_filter" }),
  "refused"
);
assert.equal(classifyFailure({ text: "x", finishReason: "refusal" }), "refused");
assert.equal(classifyFailure({ text: "x", finishReason: "SAFETY" }), "refused");
assert.equal(classifyFailure({ text: "x", finishReason: "ERROR_TOXIC" }), "refused");
assert.equal(classifyFailure({ text: "x", refusal: "no" }), "refused");
assert.equal(classifyFailure({ text: "x", blocked: "SAFETY" }), "refused");

// HTTP moderation errors are treated as refusals
assert.equal(classifyHttpFailure(400, '{"error":{"message":"Content Exists Risk"}}'), "refused");
assert.equal(classifyHttpFailure(403, "content_filter"), "refused");
assert.equal(classifyHttpFailure(400, "内容违规，审核未通过"), "refused");
assert.equal(classifyHttpFailure(400, "invalid model"), null);
assert.equal(classifyHttpFailure(401, "content_filter"), null);
assert.equal(classifyHttpFailure(500, "content_filter"), null);

// Fallback chain: fixed primary -> fallback only
assert.deepEqual(
  buildFallbackChain({
    primaryRef: "cloud::deepseek::deepseek-chat",
    fallbackRef: "cloud::openai::gpt-4o-mini",
    autoSwitch: true,
  }),
  ["cloud::deepseek::deepseek-chat", "cloud::openai::gpt-4o-mini"]
);
// Empty fallback never switches
assert.deepEqual(
  buildFallbackChain({
    primaryRef: "cloud::deepseek::deepseek-chat",
    fallbackRef: "",
    autoSwitch: true,
  }),
  ["cloud::deepseek::deepseek-chat"]
);
// Auto-switch off never switches
assert.deepEqual(
  buildFallbackChain({
    primaryRef: "cloud::deepseek::deepseek-chat",
    fallbackRef: "cloud::openai::gpt-4o-mini",
    autoSwitch: false,
  }),
  ["cloud::deepseek::deepseek-chat"]
);
// Same model as fallback is not duplicated
assert.deepEqual(
  buildFallbackChain({
    primaryRef: "cloud::openai::gpt-4o-mini",
    fallbackRef: "cloud::openai::gpt-4o-mini",
    autoSwitch: true,
  }),
  ["cloud::openai::gpt-4o-mini"]
);

console.log("test-fallback: all assertions passed");
