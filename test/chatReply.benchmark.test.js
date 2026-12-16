"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createAiChatHandler } = require("../src/ai/createAiChatHandler");
const { SkillRegistry } = require("../src/ai/skills");

function makeMessage(overrides = {}) {
  return {
    id: "m1",
    content: "hello there",
    author: { id: "u1", username: "u1", tag: "u1", bot: false },
    guild: { id: "g1", name: "Guild" },
    channel: { id: "c1", isTextBased: () => true, name: "chat" },
    react: async () => {},
    ...overrides,
  };
}

function buildCaptures() {
  return {
    primaryCalls: [],
    trackedReplies: [],
    safeReplies: [],
    providerCalls: [],
    sentCompletions: [],
    keyLimited: [],
    notifyHalfway: 0,
    usageMarks: [],
    footprints: [],
  };
}

function makeHandler(overrides = {}) {
  const captures = buildCaptures();
  const groqModels = ["groq-a", "groq-b"];
  const hfModels = ["hf-a"];
  const geminiModels = ["gem-a"];

  const deps = {
    captures,
    config: {
      groqApiKeys: ["gsk_1"],
      hfApiKeys: ["hfsk_1"],
      geminiApiKeys: [],
      aiRawMode: false,
      aiCircumstanceRouting: { enabled: false },
    },
    randomizeGroqKeys: false,
    client: { user: { id: "bot1", username: "Goose" } },
    DEFAULT_PREFIX: "s.",
    BOT_INVITE_URL: "https://discord.example/invite",
    FALLBACK_AI_REPLY_TEXT: "i glitched lol say it again",
    BOT_USERNAME_TAG: "@goose",
    BOT_TIMEZONE: "UTC",
    BOT_TIME_LOCALE: "en-US",
    AI_RATE_LIMIT_PER_MINUTE: 30,
    AI_RATE_LIMIT_PING_ONLY_PER_MINUTE: 5,
    AI_CALL_TIMEOUT_MS: 5000,
    AI_FORCE_VISIBLE_REPLY: true,
    computeAiChatTimeoutMs: () => 5000,
    withTimeout: async (p) => p,
    getGuildConfig: () => ({ prefix: "s.", weaoEnabled: false }),
    isUserAiBlacklisted: () => false,
    addToUserBucket: () => ({ ok: true, count: 1 }),
    aiRateLimitBuckets: new Map(),
    notifyAiRateLimitHalfway: () => {},
    getExactQuickReply: () => "",
    detectReplyLanguage: () => "en",
    shouldRetryForLocaleMismatch: () => false,
    startTyping: () => () => {},
    buildCurrentDateTimeContext: () => ({
      timeZone: "UTC",
      localText: "now",
      isoUtc: "",
      unixSeconds: 0,
    }),
    buildAttachmentContext: async () => ({
      allowed: [],
      blocked: [],
      stickers: [],
      emoji: { custom: [], unicode: [] },
      lines: [],
      hasAny: false,
      count: 0,
    }),
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ["groq", "huggingface", "gemini"],
    getGroqKeyPoolWithAvailability: (keys) => ({ available: [...keys], cooling: [] }),
    getHfKeyPoolWithAvailability: (keys) => ({ available: [...keys], cooling: [] }),
    getGeminiKeyPoolWithAvailability: (keys) => ({ available: [...keys], cooling: [] }),
    resolveGroqChatModels: () => groqModels,
    resolveHfChatModels: () => hfModels,
    resolveGeminiChatModels: () => geminiModels,
    groqChatCompletion: async (opts) => {
      captures.providerCalls.push(["groq", opts]);
      captures.sentCompletions.push({ provider: "groq", opts });
      return "ok from groq";
    },
    huggingfaceChatCompletion: async (opts) => {
      captures.providerCalls.push(["huggingface", opts]);
      captures.sentCompletions.push({ provider: "huggingface", opts });
      return "ok from hf";
    },
    geminiChatCompletion: async (opts) => {
      captures.providerCalls.push(["gemini", opts]);
      captures.sentCompletions.push({ provider: "gemini", opts });
      return "ok from gemini";
    },
    skillRegistry: new SkillRegistry(),
    buildAiMentionTargetMap: () => new Map(),
    detectDangerousMentions: () => ({
      dangerous: false,
      hasDangerous: false,
      hasEveryone: false,
      hasHere: false,
      roleIds: [],
    }),
    convertKnownUsernamesToMentions: (text) => ({ text, userIds: [] }),
    extractUrls: () => [],
    extractWebSearchQuery: () => "",
    performWebSearch: async () => null,
    fetchWebPageText: async () => "",
    fetchRecentChannelMessages: async () => [],
    fetchReplyChain: async () => [],
    buildReplyChainImageContext: async () => ({ lines: [], images: [] }),
    looksLikeNoResponseNeeded: (text) => String(text || "").includes("[NO_RESPONSE]"),
    normalizeAiStyle: (text) => String(text || "").trim(),
    sanitizeAiOutput: (text) => ({
      text: String(text || ""),
      analysis: { flags: {}, reasons: [], cleaned: String(text || "") },
    }),
    collapseRepetitiveLines: (lines) => lines,
    safeReply: async (_message, payload) => {
      captures.safeReplies.push(payload);
      return payload;
    },
    safeReplyTracked: async (_message, payload, source) => {
      captures.trackedReplies.push({ payload, source });
      return { id: "tracked-1" };
    },
    sendWithMentionReview: async (opts) => {
      captures.primaryCalls.push(opts);
      return { sent: true, reviewed: false, messageId: "primary-1", error: null };
    },
    sendAiReplyGuaranteed: async ({ content, fallbackText, forceVisibleReply, sendPrimary, sendFallback }) => {
      const out = await sendPrimary(content);
      const ok = !!out && out.sent !== false;
      return {
        sent: ok,
        mode: ok ? "primary" : "fallback",
        primary: out || { sent: false, reviewed: false, error: "no-primary" },
        fallbackMessage: ok ? null : "fallback-text",
        finalError: ok ? null : "primary-failed",
      };
    },
    buildModLogEmbed: () => ({ embeds: [] }),
    sendLogEmbed: async () => null,
    buildAiSystemPrompt: () => "sys-prompt",
    buildRawAiSystemPrompt: () => "raw-sys",
    buildStrictSystemPrompt: (_context, reasons) => `strict:${reasons.join(",")}`,
    buildLanguageLockSystemPrompt: () => "lang-lock",
    markGroqInferenceUsage: () => captures.usageMarks.push("groq"),
    markHfInferenceUsage: () => captures.usageMarks.push("huggingface"),
    markGeminiInferenceUsage: () => captures.usageMarks.push("gemini"),
    clearGroqKeyRateLimitIfExpired: () => {},
    clearHfKeyRateLimitIfExpired: () => {},
    clearGeminiKeyRateLimitIfExpired: () => {},
    maskApiKey: (k) => String(k || ""),
    recordAiResponse: (opts) => captures.footprints.push(opts),
    recordProviderOutageReply: async () => {
      captures.footprints.push({ outage: true });
    },
    aiInFlight: new Map(),
    isGroqRateLimitError: (e) => e && e.status === 429,
    isGroqOrganizationRestrictedError: (e) => e && e.status === 403,
    isGroqServiceUnavailableError: (e) => e && e.status === 503,
    isGroqCreditDepletedError: (e) => e && e.status === 402,
    looksLikeCorruptedModelOutput: () => false,
    looksLikePromptLeak: () => false,
    looksLikeReasoningLeak: () => false,
    looksLikeMemberFactsLeak: () => false,
    isMemberFactsAnswerConfident: () => true,
    pickBotNameFromDisplayName: () => "Goose",
    stripModelThinking: (t) => String(t || ""),
    stripControlChars: (t) => String(t || ""),
    stripOutputControlChars: (t) => String(t || ""),
    buildExecutorTrackerSummary: () => null,
    buildExecutorStatusFallbackText: () => null,
    buildMemberFactsBlock: () => null,
    buildMemberFactsFallbackText: () => null,
  };

  const handler = createAiChatHandler({
    ...deps,
    ...overrides,
    config: { ...deps.config, ...(overrides.config || {}) },
  });
  return { handler, captures };
}

function messageUserPayloadFor(captures, providerPrefix = "groq") {
  const entry = captures.sentCompletions.find((c) => c.provider === providerPrefix);
  if (!entry) return null;
  const last = entry.opts.messages[entry.opts.messages.length - 1];
  return last ? String(last.content || "") : "";
}

test("ai-chat: ignores prefix commands without consuming usage", async () => {
  const { handler, captures } = makeHandler();
  const msg = makeMessage({ content: "s.help" });
  await handler(msg);
  assert.equal(captures.safeReplies.length, 0);
  assert.equal(captures.trackedReplies.length, 0);
  assert.equal(captures.providerCalls.length, 0);
  assert.equal(captures.primaryCalls.length, 0);
});

test("ai-chat: ignores blacklisted users and non-text channels", async () => {
  const { handler, captures } = makeHandler({ isUserAiBlacklisted: () => true });
  await handler(makeMessage({ content: "hello" }));
  assert.equal(captures.providerCalls.length, 0);

  const { handler: handler2, captures: c2 } = makeHandler();
  await handler2(makeMessage({ channel: { id: "ann", isTextBased: () => false, name: "ann" } }));
  assert.equal(c2.providerCalls.length, 0);
});

test("ai-chat: replies through the primary path with the provider text", async () => {
  const { handler, captures } = makeHandler();
  await handler(makeMessage({ content: "hello there" }));
  assert.equal(captures.providerCalls.length, 1);
  assert.equal(captures.providerCalls[0][0], "groq");
  assert.equal(captures.primaryCalls.length, 1);
  assert.equal(captures.primaryCalls[0].content, "ok from groq");
  assert.deepEqual(captures.usageMarks, ["groq"]);
  assert.equal(captures.safeReplies.length, 0);
  assert.equal(captures.footprints.length, 1);
});

test("ai-chat: DMs reply via tracked safe reply instead of mention review", async () => {
  const { handler, captures } = makeHandler();
  const msg = makeMessage({
    guild: null,
    channel: { id: "dm1", isTextBased: () => true, name: "dm" },
  });
  await handler(msg);
  assert.equal(captures.trackedReplies.length, 1);
  assert.equal(captures.trackedReplies[0].source, "ai");
  assert.equal(captures.trackedReplies[0].payload.content, "ok from groq");
  assert.equal(captures.primaryCalls.length, 0);
});

test("ai-chat: quick replies bypass the provider", async () => {
  const { handler, captures } = makeHandler({
    getExactQuickReply: (text) => (text === "gm" ? "gm king" : ""),
  });
  await handler(makeMessage({ content: "gm" }));
  assert.equal(captures.trackedReplies.length, 1);
  assert.equal(captures.trackedReplies[0].source, "ai-quick-reply");
  assert.equal(captures.trackedReplies[0].payload.content, "gm king");
  assert.equal(captures.providerCalls.length, 0);
});

test("ai-chat: invite requests use the tracked invite reply", async () => {
  const { handler, captures } = makeHandler();
  await handler(makeMessage({ content: "yo can i invite you" }));
  assert.equal(captures.trackedReplies.length, 1);
  assert.equal(captures.trackedReplies[0].source, "ai-invite-link");
  assert.match(captures.trackedReplies[0].payload.content, /discord\.example/);
  assert.equal(captures.providerCalls.length, 0);
});

test("ai-chat: ping-only rate limit sends the cooldown message", async () => {
  const { handler, captures } = makeHandler({
    addToUserBucket: () => ({ ok: false, count: 6, retryAfterMs: 30000 }),
  });
  await handler(makeMessage({ content: "<@bot1>" }));
  assert.equal(captures.providerCalls.length, 0);
  assert.equal(captures.safeReplies.length, 1);
  assert.match(captures.safeReplies[0].content, /rate limit/i);
});

test("ai-chat: halfway rate limit notifies but still replies", async () => {
  let notified = 0;
  const { handler, captures } = makeHandler({
    addToUserBucket: () => ({ ok: true, halfwayReached: true, count: 15 }),
    notifyAiRateLimitHalfway: () => {
      notified += 1;
    },
  });
  await handler(makeMessage({ content: "hello there" }));
  assert.equal(notified, 1);
  assert.equal(captures.primaryCalls.length, 1);
});

test("ai-chat: rate limit skip contexts never touch the bucket", async () => {
  let bucketCalled = 0;
  const { handler, captures } = makeHandler({
    addToUserBucket: () => {
      bucketCalled += 1;
      return { ok: false };
    },
  });
  await handler(makeMessage({ content: "hello" }), { rateLimitSkip: true });
  assert.equal(bucketCalled, 0);
  assert.equal(captures.primaryCalls.length, 1);
});

test("ai-chat: retries the next model when the first model fails", async () => {
  let groqCalls = 0;
  const { handler, captures } = makeHandler({
    groqChatCompletion: async (opts) => {
      groqCalls += 1;
      captures.providerCalls.push(["groq", opts]);
      if (opts.model === "groq-a") {
        const err = new Error("model over");
        err.status = 500;
        throw err;
      }
      return "ok from fallback model";
    },
  });
  await handler(makeMessage({ content: "hello" }));
  assert.equal(groqCalls, 2);
  assert.equal(captures.providerCalls[1][1].model, "groq-b");
  assert.equal(captures.primaryCalls[0].content, "ok from fallback model");
});

test("ai-chat: a 429 on a key rotates to next key and cools keys", async () => {
  const marks = [];
  const { handler, captures } = makeHandler({
    config: {
      groqApiKeys: ["gsk_bad", "gsk_ok"],
    },
    groqChatCompletion: async (opts) => {
      captures.providerCalls.push(["groq", opts]);
      const err = new Error("rate limited");
      err.status = 429;
      throw err;
    },
    markGroqKeyRateLimited: (key) => marks.push(key),
  });
  await handler(makeMessage({ content: "hello" }));
  assert.deepEqual(marks, ["gsk_bad", "gsk_ok"]);
  assert.equal(captures.primaryCalls.length, 1);
  assert.equal(captures.primaryCalls[0].content, "ok from hf");
});

test("ai-chat: falls back to the next provider after a 500 exhaustion", async () => {
  const { handler, captures } = makeHandler({
    groqChatCompletion: async (opts) => {
      captures.providerCalls.push(["groq", opts]);
      const err = new Error("groq down");
      err.status = 500;
      throw err;
    },
  });
  await handler(makeMessage({ content: "hello" }));
  assert.equal(captures.providerCalls.filter((p) => p[0] === "groq").length, 2);
  assert.equal(captures.providerCalls.filter((p) => p[0] === "huggingface").length, 1);
  assert.equal(captures.primaryCalls[0].content, "ok from hf");
  assert.deepEqual(captures.usageMarks, ["groq", "groq", "huggingface"]);
});

test("ai-chat: 401s block fallback and reply with the brain-down message", async () => {
  const fail401 = (name) => async (opts) => {
    captures.providerCalls.push([name, opts]);
    const err = new Error("unauthorized");
    err.status = 401;
    throw err;
  };
  const { handler, captures } = makeHandler({
    groqChatCompletion: fail401("groq"),
    huggingfaceChatCompletion: fail401("huggingface"),
    huggingfaceChatCompletion: fail401("huggingface"),
    geminiChatCompletion: fail401("gemini"),
  });
  await handler(makeMessage({ content: "hello" }));
  assert.equal(captures.primaryCalls.length, 0);
  assert.equal(captures.safeReplies.length, 1);
  assert.match(captures.safeReplies[0].content, /brain didn't work/i);
});

test("ai-chat: full 500 exhaustion replies with maintenance message", async () => {
  const fail500 = (name) => async (opts) => {
    captures.providerCalls.push([name, opts]);
    const err = new Error("down");
    err.status = 500;
    throw err;
  };
  const { handler, captures } = makeHandler({
    groqChatCompletion: fail500("groq"),
    huggingfaceChatCompletion: fail500("huggingface"),
    huggingfaceChatCompletion: fail500("huggingface"),
    geminiChatCompletion: fail500("gemini"),
  });
  await handler(makeMessage({ content: "hello" }));
  assert.equal(captures.primaryCalls.length, 0);
  assert.equal(captures.safeReplies.length, 1);
  assert.match(captures.safeReplies[0].content, /maintenance/i);
});

test("ai-chat: no keys anywhere routes to the outage reply", async () => {
  const { handler, captures } = makeHandler({
    config: {
      groqApiKeys: [],
      hfApiKeys: [],
      geminiApiKeys: [],
      aiRawMode: false,
    },
    getGeminiKeyPoolWithAvailability: () => ({ available: [], cooling: [] }),
  });
  await handler(makeMessage({ content: "hello" }));
  assert.equal(captures.providerCalls.length, 0);
  assert.equal(captures.primaryCalls.length, 0);
  assert.deepEqual(captures.footprints, [{ outage: true }]);
});

test("ai-chat: corrupted output retries with the strict system prompt", async () => {
  let strictSystemCalled = null;
  const { handler, captures } = makeHandler({
    looksLikeCorruptedModelOutput: (text) => String(text || "").includes("CORRUPT"),
    groqChatCompletion: async (opts) => {
      captures.providerCalls.push(["groq", opts]);
      return "CORRUPT garbage";
    },
    huggingfaceChatCompletion: async (opts) => {
      captures.providerCalls.push(["huggingface", opts]);
      return "clean reply";
    },    buildStrictSystemPrompt: (ctx, reasons) => {
      strictSystemCalled = reasons;
      return "strict:corruption";
    },
  });
  await handler(makeMessage({ content: "hello" }));
  assert.ok(strictSystemCalled);
  assert.equal(captures.primaryCalls[0].content, "clean reply");
});

test("ai-chat: unresolved corruption falls back to the glitch text", async () => {
  const corrupt = (name) => async (opts) => {
    captures.providerCalls.push([name, opts]);
    return "CORRUPT garbage";
  };
  const { handler, captures } = makeHandler({
    looksLikeCorruptedModelOutput: (text) => String(text || "").includes("CORRUPT"),
    groqChatCompletion: corrupt("groq"),
    huggingfaceChatCompletion: corrupt("huggingface"),
    huggingfaceChatCompletion: corrupt("huggingface"),
    geminiChatCompletion: corrupt("gemini"),
  });
  await handler(makeMessage({ content: "hello" }));
  assert.equal(captures.primaryCalls.length, 1);
  assert.equal(captures.primaryCalls[0].content, "i glitched lol say it again");
});

test("ai-chat: no-response tokens skip sending entirely", async () => {
  const { handler, captures } = makeHandler({
    groqChatCompletion: async (opts) => {
      captures.providerCalls.push(["groq", opts]);
      return "[NO_RESPONSE] okay";
    },
  });
  await handler(makeMessage({ content: "hello" }));
  assert.equal(captures.safeReplies.length, 0);
  assert.equal(captures.trackedReplies.length, 0);
  assert.equal(captures.primaryCalls.length, 0);
});

test("ai-chat: web search results are woven into the prompt", async () => {
  const { handler, captures } = makeHandler({
    extractWebSearchQuery: (text) => (String(text || "").includes("search") ? "test query" : ""),
    performWebSearch: async (q) => {
      captures.webQuery = q;
      return [{ title: "Result Title", url: "https://x.example/1", snippet: "found snippet" }];
    },
  });
  await handler(makeMessage({ content: "please search this" }));
  assert.equal(captures.webQuery, "test query");
  const userPayload = messageUserPayloadFor(captures);
  assert.match(userPayload, /Web search results/);
  assert.match(userPayload, /Result Title/);
});

test("ai-chat: fetched page text becomes part of the prompt", async () => {
  const { handler, captures } = makeHandler({
    extractUrls: (text) => (String(text || "").includes("http") ? ["https://page.example"] : []),
    fetchWebPageText: async () => "page body content here",
  });
  await handler(makeMessage({ content: "read this https://page.example" }));
  const userPayload = messageUserPayloadFor(captures);
  assert.match(userPayload, /page\.example/);
  assert.match(userPayload, /page body content here/);
});

test("ai-chat: server limit bumps the first inference provider", async () => {
  const { handler, captures } = makeHandler({
    aiLimits: {
      reserveSlot: () => ({
        limitReached: true,
        remaining: 0,
        dumbNoticeReady: false,
        unlimited: false,
      }),
    },
  });
  await handler(makeMessage({ content: "hello" }));
  assert.equal(captures.providerCalls.length, 1);
  assert.equal(captures.providerCalls[0][0], "huggingface");
  assert.equal(captures.primaryCalls[0].content, "ok from hf");
});

test("ai-chat: under-limit servers get the remaining-usage footer", async () => {
  const { handler, captures } = makeHandler({
    aiLimits: {
      reserveSlot: () => ({
        limitReached: false,
        remaining: 5,
        dumbNoticeReady: false,
        unlimited: false,
      }),
    },
  });
  await handler(makeMessage({ content: "hello" }));
  assert.match(captures.primaryCalls[0].content, /-#/);
  assert.match(captures.primaryCalls[0].content, /5 ai replies left/);
});

test("ai-chat: WEAO executor status embeds the tracker summary in the prompt", async () => {
  let summaryCall = null;
  const { handler, captures } = makeHandler({
    getGuildConfig: () => ({ prefix: "s.", weaoEnabled: true }),
    isExecutorStatusFactRequestText: (text) => /exploit/.test(String(text || "")),
    isExecutorStatusAnswerConfident: () => true,
    fetchAllExploits: async () => ["row-a", "row-b"],
    buildExecutorTrackerSummary: (rows, text, maxMatches) => {
      summaryCall = { rows, text, maxMatches };
      return "TRACKER_SUMMARY_TEXT";
    },
  });
  const msg = makeMessage({ content: "exploit status please" });
  await handler(msg);
  assert.equal(captures.primaryCalls.length, 1);
  assert.deepEqual(summaryCall, {
    rows: ["row-a", "row-b"],
    text: "exploit status please",
    maxMatches: 3,
  });
  const userPayload = messageUserPayloadFor(captures);
  assert.match(userPayload, /Executor tracker \(WEAO live\)/);
  assert.match(userPayload, /TRACKER_SUMMARY_TEXT/);
  const nonExecutor = makeHandler({
    getGuildConfig: () => ({ prefix: "s.", weaoEnabled: true }),
  });
  await nonExecutor.handler(makeMessage({ content: "trivial question" }));
  assert.equal(nonExecutor.captures.primaryCalls.length, 1);
});

test("ai-chat: non-confident WEAO answers swap in the fallback text", async () => {
  const { handler, captures } = makeHandler({
    getGuildConfig: () => ({ prefix: "s.", weaoEnabled: true }),
    isExecutorStatusFactRequestText: (text) => /\bpancake\b/.test(String(text || "")),
    isExecutorStatusAnswerConfident: () => false,
    fetchAllExploits: async () => [],
    buildExecutorTrackerSummary: () => "IGNORED",
    buildExecutorStatusFallbackText: () => "weao fallback answer",
  });
  await handler(makeMessage({ content: "what about pancake" }));
  assert.equal(captures.primaryCalls[0].content, "weao fallback answer");
});

test("ai-chat: member facts block is embedded for explicit requests", async () => {
  const { handler, captures } = makeHandler({
    shouldBuildMemberFactsContext: () => true,
    isExplicitMemberFactsRequestText: (text) => /\bafk\b/.test(String(text || "")),
    extractAskedMemberTargets: async (message_, _context) => [
      "goose",
    ],
    buildMemberFactsBlock: (_guild, targets) =>
      `FACTS_BLOCK_FOR_${targets.map((t) => String(t?.id || t)).join("_")}`,
    isMemberFactsAnswerConfident: () => true,
  });
  await handler(makeMessage({ content: "tell me about goose afk" }));
  const userPayload = messageUserPayloadFor(captures);
  assert.match(userPayload, /FACTS_BLOCK_FOR_goose/);
});

test("ai-chat: low-confidence member facts answers get the deterministic fallback", async () => {
  const { handler, captures } = makeHandler({
    shouldBuildMemberFactsContext: () => true,
    isExplicitMemberFactsRequestText: () => true,
    extractAskedMemberTargets: () => ["goose"],
    buildMemberFactsBlock: () => "FACTS_BLOCK",
    isMemberFactsAnswerConfident: () => false,
    buildMemberFactsFallbackText: () => "deterministic facts fallback",
    groqChatCompletion: async (opts) => {
      captures.providerCalls.push(["groq", opts]);
      return "looks like facts";
    },
    huggingfaceChatCompletion: async (opts) => {
      captures.providerCalls.push(["huggingface", opts]);
      return "";
    },
    geminiChatCompletion: async (opts) => {
      captures.providerCalls.push(["gemini", opts]);
      return "";
    },
  });
  await handler(makeMessage({ content: "tell me about goose" }));
  assert.equal(captures.primaryCalls.length, 1);
  assert.equal(captures.primaryCalls[0].content, "deterministic facts fallback");
});

test("ai-chat: raw mode trims instead of model-thinking stripping", async () => {
  const { handler, captures } = makeHandler({
    config: {
      groqApiKeys: ["gsk_1"],
      aiRawMode: true,
    },
    groqChatCompletion: async (opts) => {
      captures.providerCalls.push(["groq", opts]);
      return "  raw reply  ";
    },
  });
  const msg = makeMessage({ content: "hello" });
  await handler(msg);
  assert.equal(captures.primaryCalls[0].content, "raw reply");
});
