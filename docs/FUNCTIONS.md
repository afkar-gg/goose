# Goose function reference

Selected functions by subsystem. See [Architecture](ARCHITECTURE.md) for the main request paths.

---

## Table of Contents

- [Entry Point](#entry-point)
- [Bot Core](#bot-core-srcbotjs)
- [AI Pipeline](#ai-pipeline-srcai)
- [Commands](#commands-srccommands)
- [Discord Integration](#discord-integration-srcdiscord)
- [Services](#services-srcservices)
- [Utilities](#utilities-srcutils)

---

## Entry Point

### Command Updates

- `/stats` and `<prefix>stats` are public commands that report CPU time, RAM, WebSocket latency, uptime, and server count.
- `/translate` and `<prefix>translate` (alias `<prefix>tr`) translate slang, idioms, and natural phrasing directly or from referenced messages.
- `/ai <prompt> [attachment]` works in servers and DMs. Sessions are kept in memory for 30 minutes.
- `/search <query>` and the **Ask-Goose** message app also work in servers and DMs.
- Skills get a tool use policy so the model calls them without being asked. `/ai` and Ask-Goose can use skills too.
- `/summarize` works in servers only and uses the summarize route from `/airouting`.
- `/airouting` uses a text box for the word threshold. Routed providers are used alone while they have ready keys; other providers are only a fallback.
- Admin commands run on the admin bot (`ADMIN_BOT_TOKEN`, `src/discord/adminBot.js`) and fall back to the main bot without it.
- `/blacklist` takes an optional `reason` and replies with a result embed.
- `/ls` replaces the separate key and model list commands.
- API key alerts go to the creator by DM without mentions.
- Enhanced `<prefix>exit`: supports `s.exit list`, `s.exit add <serverId> [--leave]`, `s.exit remove <serverId>`, `s.exit auto <on|off|status>`, `s.exit toggle [serverId]`, with toggleable auto-exit on server join.
- Server AI debug: `<prefix>debug show` / `<prefix>dbg show` displays what the bot is thinking (`<think>` reasoning), executed skill(s), provider/model, and diagnostics for the current server.
- Skill execution uses a standard hourglass reaction.
- Real environment testing: dedicated test runner (`npm run test:real` / `scripts/live-check.js`) validating live Discord Gateway connectivity, permissions, message roundtrip, reactions, and clean teardown on a target server.
- `<prefix>testbot <bot_token> [guild_id]` (alias `<prefix>tb`): creator/whitelist command for testing any bot token environment directly in the server without VPS access, automatically deleting the caller's message for token security and reporting connection/permission results.
- `<prefix>servers` no longer includes invite links. `<prefix>getinvite <serverId>` is creator-only and retrieves an invite for one specified server.
- Presence rotates between the dynamic `<server count> servers` activity and `Goose`; maintenance mode sets Discord status to idle.
- Global `/say` moderation logs include a moderator-only **Show user ID** button. Say draft content is retained only in memory for its five-minute confirmation TTL, then cleared; the bot does not persist say content outside Discord. First-time `/say` users receive an ephemeral Discord Component v2 Terms of Service agreement prompt (linking to `TERMS_URL` when configured with Acceptable Use reminders) that must be accepted before using the command.
- Per-server AI limits: `/ai-limit set|reset|view <server> [amount]`, `/ai-unlimited add|remove|check <server>`, and `/ai-usage` manage and inspect daily per-guild AI request limits (see `docs/AI_MECHANISM.md` "Per-Server AI Usage Limits").
- Gemini media engine: `<prefix>addapi` / `<prefix>addgm` accept Google Gemini keys (`AQ.` or `AIza` prefixed) stored as `geminiApiKeys`; `<prefix>lsgm` lists them and `<prefix>rmgm` removes them. When a Gemini key is configured, image/gif/video/audio/pdf attachments are analyzed through the official Gemini API (`geminiMediaService.js`) and fed to the model as caption/OCR context, falling back to the Groq/HuggingFace still-image pipeline otherwise (see `docs/AI_MECHANISM.md` "Context Assembly").

### `index.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `bootstrap()` | `() → Promise<void>` | Main entry: creates bot, starts stdin Groq key reader, calls `bot.start()` |

---

## Bot Core (`src/bot.js`)

### Top-Level Helpers

| Function | Signature | Description |
|----------|-----------|-------------|
| `dmCreatorAlert()` | `(client, config, { guild, text }) → Promise<boolean>` | DMs the creator an alert |
| `notifyAiRateLimitHalfway()` | `(client, config, { message, count, limit }) → Promise<boolean>` | Notifies creator when a user hits 50% of AI rate limit |
| `notifyCreatorLowCredits()` | `(client, config, { guild, keyMasked, keyRaw, reason, provider }) → Promise<boolean>` | DMs the creator about a failing API key |
| `isCreator()` | `(userId) → boolean` | Checks if a user ID matches the bot creator |
| `hasCreatorWhitelistAccess()` | `(config, userId) → boolean` | Checks if a user is creator or in the whitelist |
| `pickRoast()` | `() → string` | Returns a random roast for unauthorized access attempts |
| `maskApiKey()` | `(key) → string` | Masks an API key for safe display (e.g. `gsk_…abcd`) |
| `summarizeErr()` | `(err) → string` | Summarizes an error into a short status/message string |
| `isGroqRateLimitError()` | `(err) → boolean` | Checks if error is a 429 rate limit |
| `isAbortedError()` | `(err) → boolean` | Checks if error is an abort/timeout from any provider |
| `parseListIndex()` | `(value) → number` | Parses a 1-based list index from user input |
| `parseRetryAfterMsFromText()` | `(text) → number` | Parses "try again in Xs" text into milliseconds |
| `resolveGroqRetryAfterMs()` | `(err) → number` | Resolves retry-after from error object or body text |
| `formatRetryAfterHuman()` | `(ms) → string` | Formats milliseconds into human-readable "Xm Ys" |
| `isGroqCreditDepletedError()` | `(err) → boolean` | Checks for 402 or credit-depleted error messages |
| `isGroqOrganizationRestrictedError()` | `(err) → boolean` | Checks for 400 organization-restricted errors |
| `isGroqServiceUnavailableError()` | `(err) → boolean` | Checks for 503 service unavailable (excludes over-capacity) |
| `buildHelpText()` | `(prefix, { includeAll }) → string` | Builds the full help text string |
| `buildHelpEmbeds()` | `(prefix, options) → object[]` | Builds Discord embeds for the help command |
| `dmHelp()` | `(user, prefix, options) → Promise<void>` | DMs help embeds to a user |
| `stripControlChars()` | `(text) → string` | Strips non-printable control chars and zero-width from text |
| `clampRandomTriggerPercent()` | `(value, fallback) → number` | Clamps random trigger percent to 0–100 |
| `formatPercent()` | `(value) → string` | Formats a value as a clean percentage string |
| `getRandomTriggerPercentForGuild()` | `(guildCfg) → number` | Gets the random trigger percent for a guild config |
| `getRandomTriggerProbabilityForGuild()` | `(guildCfg) → number` | Gets the random trigger probability (0–1) for a guild |
| `normalizeInferenceProviderOrder()` | `(input) → string[]` | Normalizes a list of inference provider names |
| `toEmbedFieldValue()` | `(text, { maxLength, fallback }) → string` | Safely truncates text for an embed field value |
| `parseChannelId()` | `(token) → string` | Extracts a channel ID from a mention or raw ID string |
| `parseUserIdToken()` | `(token) → string` | Extracts a user ID from a mention or raw ID string |
| `isBotInviteRequest()` | `(text) → boolean` | Detects if text is asking for the bot's invite link |
| `pickBotNameFromDisplayName()` | `(displayName) → string` | Picks a bot name from a display name (Duck/Goose) |
| `startTyping()` | `(channel) → Function` | Starts a typing indicator; returns a stop function |
| `chunkLines()` | `(lines, maxLen) → string[]` | Splits lines into chunks respecting a max length |
| `retry()` | `(fn, { retries, delayMs }) → Promise` | Retries an async function with delay between attempts |
| `withReplyPingAllowedMentions()` | `(allowedMentions) → object` | Returns allowedMentions with `repliedUser: true` |
| `normalizeReplyPayload()` | `(payload) → object` | Normalizes a reply payload (string or object) |
| `safeReply()` | `(message, payload) → Promise<Message\|null>` | Replies to a message with fallback to channel.send |
| `withTimeout()` | `(promise, timeoutMs, msg) → Promise` | Races a promise against a timeout |
| `hasMediaAttachment()` | `(message) → boolean` | Checks if a message has images/videos/stickers/embeds |
| `getAttachmentExt()` | `(name) → string` | Extracts the file extension from an attachment name |
| `extractFirstCodeBlock()` | `(text) → object\|null` | Extracts the first fenced code block from text |
| `isEditIntent()` | `(text) → boolean` | Detects edit intent keywords (edit, fix, change, etc.) |
| `extractCodeForEdit()` | `(text) → string` | Extracts code from an edit-intent message |
| `classifyAttachment()` | `(attachment) → object\|null` | Classifies an attachment as image/text/null |
| `getStickerFormatName()` | `(format) → string` | Maps StickerFormatType to a name string |
| `getStickerFormatExt()` | `(format) → string` | Maps StickerFormatType to a file extension |
| `getStickerContentType()` | `(format) → string` | Maps StickerFormatType to a MIME type |
| `resolveStickerUrl()` | `(sticker) → string` | Resolves a sticker to its CDN URL |
| `extractCustomEmojiTokens()` | `(text) → object[]` | Extracts custom emoji tokens from Discord text |
| `getUnicodeEmojiRegex()` | `() → RegExp\|null` | Returns a cached regex for Unicode emoji matching |
| `extractUnicodeEmojiTokens()` | `(text, limit) → string[]` | Extracts unique Unicode emoji from text |
| `trimAttachmentTextForPrompt()` | `(text, limit) → string` | Trims attachment text to a char limit |
| `buildAttachmentContext()` | `(message, options) → Promise<object>` | Builds full context from attachments, stickers, and emoji |
| `fetchReplyChain()` | `(message, maxDepth) → Promise<Message[]>` | Fetches the reply chain up to maxDepth |
| `buildReplyChainImageContext()` | `(messages, options) → Promise<string[]>` | Builds image context lines from reply chain messages |
| `fetchRecentChannelMessages()` | `(message, limit) → Promise<Message[]>` | Fetches recent messages from the channel |
| `getEmbedContextBits()` | `(message) → string[]` | Extracts text bits from message embeds |
| `getMessageTextForContext()` | `(msg) → string` | Builds a full text representation of a message for context |
| `tokenizeForContextRelevance()` | `(text) → string[]` | Tokenizes text for relevance scoring |
| `scoreContextRelevance()` | `(candidateMsg, anchorMsg, options) → number` | Scores how relevant a candidate message is to an anchor |
| `selectAdaptiveFallbackContext()` | `(candidates, anchorMsg, options) → Message[]` | Selects the most relevant context messages |
| `detectContextTopicMix()` | `(contextMessages, anchorMsg) → object` | Detects if context messages are mixed-topic |
| `normalizeMemberLookupName()` | `(value) → string` | Normalizes a member name for lookup |
| `normalizeMemberLookupNameCompact()` | `(value) → string` | Compact version of member name normalization |
| `buildMemberFactsCacheKey()` | `(guildId, userId) → string` | Builds a cache key for member facts |
| `readMemberFactsCacheLine()` | `(guildId, userId) → string` | Reads a cached member fact line |
| `writeMemberFactsCacheLine()` | `(guildId, userId, line) → void` | Writes a member fact line to cache |
| `pruneMemberFactsCache()` | `() → void` | Removes expired entries from the member facts cache |
| `isMemberFactsRequestText()` | `(text) → boolean` | Detects if text asks about roles/permissions/user info |
| `isLikelyModerationCommandText()` | `(text) → boolean` | Detects moderation command prefixes in text |

### Inside `createBot()`

| Function | Signature | Description |
|----------|-----------|-------------|
| `getProviderOutageEntry()` | `(guildId) → object` | Gets or creates a provider outage tracking entry |
| `recordProviderOutageReply()` | `(message, options) → Promise<boolean>` | Records and sends a provider outage reply |
| `notifyProviderOutageRecovered()` | `(options) → void` | Notifies guilds that a provider has recovered |
| `resetProviderOutageReplies()` | `() → void` | Resets all provider outage tracking state |
| `setNextPresence()` | `() → void` | Sets the next rotating presence; reports server count and uses idle during maintenance |
| `trackBotMessage()` | `(msg, source) → void` | Tracks a sent bot message for reply tracking |
| `safeReplyTracked()` | `(message, payload, source) → Promise<Message\|null>` | Sends a tracked reply with fallback |
| `fetchReferenceMessage()` | `(message) → Promise<Message\|null>` | Fetches the referenced message for a reply |
| `addGroqApiKey()` | `(keyRaw) → object` | Adds a Groq API key to the config |
| `processExpiredTempBans()` | `() → Promise<void>` | Processes expired temporary bans and unbans users |
| `buildInviteUrl()` | `(code) → string` | Builds a Discord invite URL from a code |
| `pickMostUsedInvite()` | `(invites) → object\|null` | Picks the most-used invite from a collection |
| `getGuildInviteUrl()` | `(guild) → Promise<string>` | Gets or creates an invite URL for a guild |
| `mapWithConcurrency()` | `(items, limit, mapper) → Promise<any[]>` | Maps over items with concurrency limit |
| `buildServerInventory()` | `(options) → Promise<object[]>` | Builds a list of all servers the bot is in |
| `deliverServerInventory()` | `(options) → Promise<void>` | Delivers server inventory via DM or channel |
| `pruneRateLimitBuckets()` | `(buckets, maxAgeMs) → void` | Purges expired rate limit timestamps and deletes empty user buckets |
| `pruneProviderOutages()` | `(outages, maxAgeMs) → void` | Cleans up stale guild outage records |
| `onGuildCreate()` | `(guild) → void` | Handles guild join events |
| `uploadAiDebugLoadstring()` | `(payload) → void` | Stub for debug loadstring upload |

### Exported

| Export | Description |
|--------|-------------|
| `createBot()` | Main factory: creates Discord client, wires subsystems, returns `{ start, client, addGroqApiKey }` |
| `_private` | Internal helpers exposed for testing |

---

## AI Pipeline (`src/ai/`)

### `aiPipeline.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `buildLanguageLockSystemPrompt()` | `(guildConfig, timeZone, locale) → string` | Builds system prompt with language lock for non-English servers |
| `buildRawAiSystemPrompt()` | `(options) → string` | Builds the raw AI system prompt (no language lock) |
| `buildStrictSystemPrompt()` | `(guildConfig, timeZone, locale) → string` | Builds a strict system prompt (moderation-enforced) |
| `buildAiSystemPrompt()` | `(options) → string` | Builds the full AI system prompt with all rules and context |
| `buildRawAiSystemPrompt()` | `(options) → string` | Builds the raw AI system prompt for raw mode |
| `computeDynamicTemperature()` | `(message, context) → number` | Computes dynamic temperature based on message complexity |

### `aiConfig.js`

| Export | Description |
|--------|-------------|
| `AI_COMPLEXITY_SCORING` | Frozen config for message complexity scoring weights |
| `AI_TEMPERATURE_TUNING` | Frozen config for dynamic temperature tuning parameters |

### `triggerDetector.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `isDmChatTrigger()` | `(text, options) → boolean` | Checks if DM text should trigger AI chat |
| `detectAiTrigger()` | `(text, guildConfig, options) → object` | Detects if text triggers AI (mentions, keywords, etc.) |

### `outputGuard.js` / `outputSanitizer.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `stripZeroWidth()` | `(text) → string` | Strips zero-width characters from text |
| `stripModelThinking()` | `(text) → string` | Strips `<thinking>...</thinking>` tags |
| `stripLeakedPromptLines()` | `(text) → string` | Strips lines that look like leaked prompt content |
| `stripOutputControlChars()` | `(text) → string` | Strips control characters from AI output |
| `looksLikeNoResponseNeeded()` | `(text) → boolean` | Detects silence markers and (no response needed) indicators |
| `looksLikePromptLeak()` | `(text) → boolean` | Checks if output contains leaked prompt patterns |
| `looksLikeReasoningLeak()` | `(text) → boolean` | Checks if output contains leaked reasoning |
| `sanitizeAiOutput()` | `(text, options) → object` | Main sanitization pipeline for AI output |
| `collapseRepetitiveLines()` | `(text) → string[]` | Collapses repetitive consecutive lines |
| `looksLikeCorruptedModelOutput()` | `(text) → boolean` | Detects corrupted/garbled model output |
| `looksLikeMemberFactsLeak()` | `(text) → boolean` | Detects leaked member facts in AI output |

### `memberFacts.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `formatMemberFactLine()` | `(guild, targetId, target, member) → string` | Formats a member fact line for AI context |
| `buildMemberFactsBlock()` | `(guild, targets, options) → string` | Builds the full member facts block |
| `parseMemberFactLines()` | `(block) → string[]` | Parses member fact lines from a block |
| `stripMemberFactBullet()` | `(line) → string` | Strips the bullet prefix from a member fact line |
| `normalizeLooseText()` | `(text) → string` | Normalizes text for loose comparison |
| `normalizeWhitespace()` | `(value) → string` | Normalizes whitespace |
| `memberFactIdentityHints()` | `(line) → object` | Extracts identity hints (name, id) from a fact line |
| `memberFactLineAnswered()` | `(answer, line, options) → boolean` | Checks if an answer addresses a specific fact line |
| `isMemberFactsAnswerConfident()` | `(aiText, block) → boolean` | Checks if the AI's member facts answer is confident |
| `isExplicitMemberFactsRequestText()` | `(text) → boolean` | Checks if text explicitly requests member facts |
| `isExplicitMemberPermissionRequestText()` | `(text) → boolean` | Checks if text explicitly asks about permissions |
| `shouldIncludeAuthorFactsTarget()` | `() → boolean` | Whether to include author facts target |
| `buildMemberFactsFallbackText()` | `() → string` | Returns fallback text for member facts |
| `looksLikeMemberInfoDisclosureText()` | `(text) → boolean` | Detects member info disclosure patterns |

### `languageGuard.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `shouldRetryForLocaleMismatch()` | `(aiText, userText, guildConfig) → boolean` | Checks if a locale mismatch warrants retry |
| `detectReplyLanguage()` | `(text) → string` | Detects the language of a reply text |

### `quickReplies.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `normalizeQuickText()` | `(text) → string` | Normalizes text for quick reply matching |
| `getExactQuickReply()` | `(text, guildConfig) → string\|null` | Gets an exact quick reply match |

### `replySender.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `sendAiReplyGuaranteed()` | `(message, options) → Promise<Message\|null>` | Sends an AI reply with guaranteed delivery (retries) |

### `replyTargetTracker.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createReplyTargetTracker()` | `(options) → object` | Creates a TTL-based tracker for bot message IDs |

### `chatOrchestrator.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createChatOrchestrator()` | `(options) → object` | Creates an orchestrator that serializes AI chat requests per channel |

### `noticeI18n.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `detectReplyLanguage()` | `(text) → string` | Detects the language of a reply |
| `getLocalizedAttachmentNotice()` | `(attachment, timeZone) → string` | Gets a localized notice for an attachment |
| `detectLocale()` | `(text) → string` | Detects the locale of text |
| `isLatinScriptLocale()` | `(locale) → boolean` | Checks if a locale uses Latin script |

### `sanitizedFallback.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `buildSanitizedFallbackText()` | `(text) → string` | Builds sanitized fallback text for guard blocks |

### `timeoutPolicy.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `computeAiChatTimeoutMs()` | `(message, context) → number` | Computes the AI chat timeout in milliseconds |

### `createAiChatHandler.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createAiChatHandler()` | `(options) → Function` | Main factory: returns the `handleAiChat` function (core AI pipeline) |
| `buildAttachmentContext()` | `(attachments, maxChars) → object` | Builds text context from attachments |
| `classifyMediaKind()` | `(attachment) → object` | Classifies attachments as pdf/gif/image/video/audio/other |
| `splitMediaCaptionOcr()` | `(text) → object` | Splits Gemini media output into caption and OCR blocks |
| `fetchRecentChannelMessages()` | `(channel, limit, excludeId) → Promise<Message[]>` | Fetches recent channel messages |
| `fetchAllExploits()` | `() → Promise<object>` | Fetches executor status data |
| `performWebSearch()` | `(query, options) → Promise<object>` | Performs DuckDuckGo web search |
| `fetchWebPageText()` | `(url, options) → Promise<string>` | Fetches page text |
| `extractWebSearchQuery()` | `(text) → string` | Extracts search query from text |
| `extractUrls()` | `(text) → string[]` | Extracts URLs from text |
| `extractCodeForEdit()` | `(text) → string` | Extracts code from edit-intent messages |
| `extractCustomEmojiTokens()` | `(text) → object[]` | Extracts custom emoji tokens |
| `extractUnicodeEmojiTokens()` | `(text) → string[]` | Extracts Unicode emoji tokens |
| `buildReplyChainImageContext()` | `(repliedMessage, maxDepth) → string[]` | Builds image context from reply chain |
| `fetchReplyChain()` | `(message, maxDepth) → Message[]` | Fetches reply chain |
| `buildCurrentDateTimeContext()` | `(timeZone, locale) → string` | Builds date/time context string |
| `hasMediaAttachment()` | `(message) → boolean` | Checks for media attachments |
| `isLikelyModerationCommandText()` | `(text) → boolean` | Checks for moderation commands |
| `isMemberFactsRequestText()` | `(text) → boolean` | Checks for member facts requests |
| `isExplicitMemberFactsRequestText()` | `(text) → boolean` | Checks for explicit member facts requests |
| `isExplicitMemberPermissionRequestText()` | `(text) → boolean` | Checks for explicit permission requests |
| `isBotFactsRequestText()` | `(text) → boolean` | Checks for bot facts requests |
| `isIdentityLookupIntentText()` | `(text) → boolean` | Checks for identity lookup intent |
| `hasMentionOrReplyTarget()` | `(message, context) → boolean` | Checks for mention or reply targets |
| `shouldBuildMemberFactsContext()` | `(message, context) → boolean` | Determines if member facts context should be built |
| `extractAskedMemberTargets()` | `(message, context) → string[]` | Extracts member targets from a message |
| `buildAuthorMemberFactsTarget()` | `(message) → object` | Builds member facts target for message author |
| `resolveMemberByPlainName()` | `(guild, candidate) → Member\|null` | Resolves a member by plain text name |
| `extractPlainMemberNameCandidates()` | `(text) → string[]` | Extracts plain name candidates from text |
| `extractQuotedMemberNameCandidates()` | `(text) → string[]` | Extracts quoted name candidates |
| `extractAtHandleCandidates()` | `(text) → string[]` | Extracts @handle candidates |
| `extractUserIdCandidatesFromText()` | `(text) → string[]` | Extracts user ID candidates from text |
| `sanitizePlainMemberNameCandidate()` | `(value) → string` | Sanitizes a plain name candidate |
| `buildMemberFactsBlock()` | `(guild, targets, options) → string` | Builds member facts block |
| `formatMemberFactsLine()` | `(guild, targetId, target, member) → string` | Formats a member fact line |
| `isMemberFactsAnswerConfident()` | `(aiText, block) → boolean` | Checks answer confidence |
| `buildMemberFactsFallbackText()` | `() → string` | Returns member facts fallback text |
| `looksLikeMemberInfoDisclosureText()` | `(text) → boolean` | Detects member info disclosure |
| `buildVisibleChannelsBlock()` | `(guild) → string` | Builds visible channels context block |
| `formatMessageForContext()` | `(msg) → string` | Formats a message for AI context |
| `buildAiMentionTargetMap()` | `(message, context) → Map` | Builds mention target map |
| `convertKnownUsernamesToMentions()` | `(text, mentionTargetMap) → string` | Converts usernames to Discord mentions |
| `isUserAiBlacklisted()` | `(config, guildCfg, userId) → boolean` | Checks if user is AI blacklisted and removes expired timed entries |
| `addToUserBucket()` | `(bucketMap, userId, nowMs, options) → boolean` | Adds to user rate limit bucket |
| `replaceRoleMentionsWithNames()` | `(text, guild) → string` | Replaces role mentions with names |
| `normalizeAiStyle()` | `(text) → string` | Normalizes AI output style |
| `detectDangerousMentions()` | `(content) → object` | Detects dangerous mentions (@everyone, @here, roles) |
| `allowedMentionsSafe()` | `() → object` | Returns safe allowed mentions (users only) |
| `allowedMentionsAiSafe()` | `() → object` | Returns AI-safe allowed mentions (none) |
| `allowedMentionsAiReplyPing()` | `(userIds) → object` | Returns allowed mentions for AI reply pings |
| `allowedMentionsApproved()` | `(options) → object` | Returns approved allowed mentions |
| `buildMentionReviewEmbed()` | `(options) → object` | Builds mention review embed |
| `buildMentionReviewEmbedForScope()` | `(options) → object` | Builds mention review embed with scope |
| `buildMentionReviewRow()` | `(id) → object` | Builds mention review action row with buttons |
| `withStatus()` | `(embed, statusText, color) → object` | Adds footer/status to an embed |
| `isExecutorQuestion()` | `(text) → boolean` | Checks for executor questions |
| `isExecutorStatusFactRequestText()` | `(text) → boolean` | Checks for executor status requests |
| `executorTrackerQueryIsBroad()` | `(query) → boolean` | Checks if executor tracker query is broad |
| `extractExecutorTrackerEntryLines()` | `(block) → string[]` | Extracts entry lines from tracker block |
| `extractRelevantExecutorTrackerEntryLines()` | `(block, query) → string[]` | Extracts relevant entry lines |
| `extractRelevantExecutorTrackerEntryNames()` | `(block, query) → string[]` | Extracts relevant entry names |
| `executorTrackerRequestedFields()` | `(query) → string[]` | Determines which fields are requested |
| `isExecutorStatusAnswerConfident()` | `(aiText, block, error, query) → boolean` | Checks executor answer confidence |
| `buildExecutorStatusFallbackText()` | `(block, error, query) → string` | Builds executor status fallback text |
| `buildServerInventory()` | `(options) → Promise<object[]>` | Builds server inventory |
| `deliverServerInventory()` | `(options) → Promise<void>` | Delivers server inventory |
| `onGuildCreate()` | `(guild) → void` | Handles guild join |
| `addGroqApiKey()` | `(keyRaw) → object` | Adds Groq API key |
| `processExpiredTempBans()` | `() → Promise<void>` | Processes expired temp bans |
| `buildInviteUrl()` | `(code) → string` | Builds invite URL |
| `pickMostUsedInvite()` | `(invites) → object\|null` | Picks most used invite |
| `getGuildInviteUrl()` | `(guild) → Promise<string>` | Gets guild invite URL |
| `mapWithConcurrency()` | `(items, limit, mapper) → Promise<any[]>` | Maps with concurrency |
| `getProviderOutageEntry()` | `(guildId) → object` | Gets provider outage entry |
| `recordProviderOutageReply()` | `(message, options) → Promise<boolean>` | Records outage reply |
| `notifyProviderOutageRecovered()` | `(options) → void` | Notifies recovery |
| `resetProviderOutageReplies()` | `() → void` | Resets outage replies |
| `setNextPresence()` | `() → void` | Sets next presence |
| `trackBotMessage()` | `(msg, source) → void` | Tracks bot message |
| `safeReplyTracked()` | `(message, payload, source) → Promise<Message\|null>` | Safe tracked reply |
| `fetchReferenceMessage()` | `(message) → Promise<Message\|null>` | Fetches reference message |
| `handleGroqQueueDebugCommand()` | `(message) → void` | Handles Groq queue debug command |
| `uploadAiDebugLoadstring()` | `(payload) → void` | Stub for debug loadstring |

### `attachmentContext.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createAttachmentContextBuilder()` | `(options) → Function` | Factory: returns async `(context, opts) → Promise<object>` building attachment context lines (allowed/blocked/emojis/stickers); accepts `extraAttachments` for media linked from message URLs; videos pass through uncaptioned (`[attachment video: name]`) without analysis |
| `classifyAttachmentType()` | `(attachment) → string` | Returns `text`, `media`, or `other` based on MIME/extension |
| `fetchAttachmentBuffer()` | `(options) → Promise<object\|null>` | Fetches an attachment buffer as `{ buffer, mimeType }` with url/mimeType overrides |
| `detectMediaMimeType()` | `(buf) → string\|null` | Sniffs real media MIME type (gif/png/jpeg/webp/pdf/mp4) from magic bytes |

### `geminiMediaService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `geminiMediaAnalyze()` | `(options) → Promise<string>` | Sends media parts to the official Gemini API (`generateContent`) and returns extracted text |
| `extractGeminiMediaText()` | `(payload) → string` | Extracts concatenated text from a Gemini API response payload |
| `GEMINI_MEDIA_BASE_URL` | `string` | Official API base URL (`https://generativelanguage.googleapis.com/v1beta`) |
| `DEFAULT_GEMINI_MEDIA_MODEL` | `string` | Default media model (`gemini-3.6-flash`) |

### AI Skills Framework (`src/ai/skills/`)

| Function / Class | Signature | Description |
|------------------|-----------|-------------|
| `BaseSkill` | `constructor(options)` | Base class defining standard tool signature, OpenAI schema conversion, and abstract execution |
| `DiscordContextSkill` | `execute(args, context) → Promise<object\|string>` | Inspects Discord channel details, member roles/profile, or recent messages |
| `WeaoSkill` | `execute(args) → Promise<string>` | Queries live WEAO Roblox executor status, detection state, and update telemetry |
| `WebSearchSkill` | `execute(args) → Promise<string>` | Executes on-demand web search and direct page text fetching with private IP blocking |
| `SkillRegistry` | `register(skill)`, `execute(name, args, context, options)` | Registers skills and executes with strict permission checks, timeout, and output bounds |
| `runSkillLoop()` | `(options) → Promise<{ text, steps, toolCallsExecuted, messages }>` | Coordinates multi-turn model tool execution loop with function-calling providers |
| `createDefaultSkillRegistry()` | `(deps) → SkillRegistry` | Factory that registers all default built-in bot skills |

---

## Commands (`src/commands/`)

### `autorespondIgnore.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `normalizeAutoRespondText()` | `(text) → string` | Normalizes text for autorespond matching |
| `normalizeAutoRespondMessages()` | `(messages) → object[]` | Normalizes autorespond messages list |
| `addAutoRespondMessage()` | `(messages, trigger, response) → object[]` | Adds a new autorespond entry |
| `removeAutoRespondMessage()` | `(messages, trigger) → object[]` | Removes an autorespond entry |
| `findAutoRespondMatch()` | `(text, messages) → object\|null` | Finds a matching autorespond entry |
| `getAutoRespondMessages()` | `(guildConfig) → object[]` | Gets autorespond messages from guild config |
| `formatAutoRespondTriggerList()` | `(messages) → string` | Formats autorespond triggers as a list |
| `syncAutoRespondConfig()` | `(guildConfig, messages) → void` | Syncs autorespond config |

### `moderationCommands.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `isModerationPrefixCommand()` | `(text, guildConfig) → boolean` | Checks if text is a moderation prefix command |
| `isModerationSlashCommand()` | `(interaction) → boolean` | Checks if interaction is a moderation slash command |

### `moderationSlashCommands.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `handleModerationSlashCommand()` | `(interaction, options) → Promise<void>` | Handles all moderation slash commands |

### `moderationMessageCommands.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `handleModerationPrefixCommand()` | `(message, options) → Promise<void>` | Handles all moderation prefix commands |

### `commandDisable.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `normalizeCommandName()` | `(name) → string` | Normalizes a command name |
| `normalizeDisabledCommands()` | `(commands) → string[]` | Normalizes the disabled commands list |
| `isCommandDisabled()` | `(name, guildConfig) → boolean` | Checks if a command is disabled |
| `formatDisabledCommands()` | `(commands) → string` | Formats disabled commands for display |

### `translateCommand.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `handleTranslateCommand()` | `(options) → Promise<void>` | Handles prefix and slash translation command with reply and slang note support |

### `byokCommands.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `validateApiKeyFormat()` | `(provider, key) → { ok, reason }` | Validates custom API key format by provider |
| `handleSetKeySlash()` | `(interaction) → Promise<void>` | Sets server-specific BYOK custom API key |
| `handleRemoveKeySlash()` | `(interaction) → Promise<void>` | Removes server-specific BYOK custom API key |
| `handleKeyStatusSlash()` | `(interaction) → Promise<void>` | Checks active BYOK key configuration status for a server |

### `updateCommand.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `handleUpdateCommand()` | `(options) → Promise<boolean>` | Handles `botupdate`, `gitpull`, and `reload` developer commands with progress and reload reporting |

---

## Discord Integration (`src/discord/`)

### `messageCreateHandler.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createMessageCreateHandler()` | `(options) → Function` | Creates the messageCreate event handler (routing, autorespond, AI triggers, etc.) |

### `interactionCreateHandler.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createInteractionCreateHandler()` | `(options) → Function` | Creates the interactionCreate event handler (slash commands, buttons, selects) |

### `mentionReviewSubsystem.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createMentionReviewSubsystem()` | `(options) → object` | Creates the mention review subsystem (approve/deny dangerous @mentions) |

### `slashRegistry.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `buildSlashCommands()` | `({ includeAdminCommands }) → object[]` | Builds main bot slash commands, optionally with admin commands |
| `registerSlashCommands()` | `({ token, client, commands }) → Promise<void>` | Registers global slash commands with Discord |
| `registerGuildSlashCommands()` | `({ token, client, guildId, commands }) → Promise<boolean>` | Registers commands into one guild |

### `adminBot.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createAdminBot()` | `({ token, onInteraction }) → object\|null` | Creates the admin bot client and registers its commands |
| `createAdminInteractionHandler()` | `(options) → Function` | Restricts admin commands to creator/whitelist users and routes them |

### `readyLifecycle.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createReadyHandler()` | `(options) → Function` | Creates the ready event handler (watchdog, temp bans, leaderboards, key queue) |

### `registerClientEvents.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `registerClientEvents()` | `(options) → void` | Registers all Discord client event handlers |

### `sayDraftSubsystem.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createSayDraftSubsystem()` | `(options) → object` | Creates the say draft subsystem (draft/modal/preview/confirm flow) |

### `messageReference.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `parseSnowflakeToken()` | `(text) → string` | Parses a snowflake token from text |
| `parseDiscordMessageReferenceToken()` | `(text) → string` | Parses a Discord message reference token |

---

## Services (`src/services/`)

### `configService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `loadConfig()` | `() → object` | Loads config.json |
| `saveConfig()` | `(config) → void` | Saves config.json |
| `atomicWriteJsonSync()` | `(filePath, data) → void` | Writes JSON atomically via temporary file and rename to prevent corruption |
| `getGuildConfig()` | `(config, guildId) → object` | Gets guild-specific config |
| `setGuildConfig()` | `(config, guildId, updates) → void` | Sets guild-specific config |
| `addGroqApiKey()` | `(config, key) → object` | Adds a Groq API key |
| `listGroqKeys()` | `(config) → object[]` | Lists all Groq keys |
| `hasUserAgreedTerms()` | `(config, userId) → boolean` | Checks if a user has agreed to the Terms of Service |
| `recordUserTermsAgreement()` | `(config, userId) → boolean` | Records user acceptance of Terms of Service to configuration |

### `inferenceProviderSubsystem.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createInferenceProviderSubsystem()` | `(options) → object` | Creates the inference provider subsystem (provider selection, model listing, key management) |

### `groqService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `groqChatCompletion()` | `(options) → Promise<object>` | Performs Groq chat completion |
| `groqImageCaption()` | `(options) → Promise<string>` | Performs Groq image captioning |
| `groqImageOcr()` | `(options) → Promise<string>` | Performs Groq image OCR |
| `listGroqModels()` | `(options) → Promise<object[]>` | Lists available Groq models |

### `aiServerLimitService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createAiServerLimitService()` | `({ config, saveConfig }) → object` | Factory for per-server AI usage limits |
| `ensureLimits()` | `() → object` | Ensures `config.aiServerLimits` exists with defaults |
| `getUsage()` | `(guildId) → object` | Returns per-server usage `{ count, startedAt, periodMs }` |
| `isUnlimited()` | `(guildId) → boolean` | Whether the guild is on the unlimited list |
| `getEffectiveLimit()` | `(guildId) → number` | Returns Infinity for unlimited, else the limit |
| `getLimitForGuild()` | `(guildId) → number` | Returns the per-guild or default limit |
| `setLimitForGuild()` | `(guildId, limit) → object` | Sets a per-guild limit override |
| `setDefaultLimit()` | `(limit) → object` | Sets the global default daily limit |
| `setResetPeriodMs()` | `(ms) → object` | Sets the usage reset period |
| `setUnlimited()` | `(guildId, value) → object` | Adds/removes a guild from the unlimited list |
| `resetUsage()` | `(guildId) → object` | Zeros a guild usage count |
| `reserveSlot()` | `(guildId) → object` | Atomic check-and-increment; returns `{ allowed, limitReached, unlimited, count, remaining, limit, periodMs, dumbNoticeReady }` |
| `readStatus()` | `(guildId) → object` | Admin-facing usage status with reset countdown |

### `huggingfaceService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `huggingfaceChatCompletion()` | `(options) → Promise<object>` | Performs HuggingFace chat completion |
| `huggingfaceImageCaption()` | `(options) → Promise<string>` | Performs HuggingFace image captioning |
| `huggingfaceImageOcr()` | `(options) → Promise<string>` | Performs HuggingFace image OCR |
| `listHuggingFaceModels()` | `(options) → Promise<object[]>` | Lists available HuggingFace models |

### `groqKeyQueueService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `peekGroqKey()` | `(options) → object\|null` | Peeks at the next Groq key |
| `peekGroqKeysBatch()` | `(options) → object[]` | Peeks at a batch of Groq keys |
| `removeGroqKeyById()` | `(id, options) → boolean` | Removes a Groq key by ID |
| `checkGroqQueueConnectivity()` | `(options) → Promise<boolean>` | Checks Groq queue connectivity |
| `getGroqQueueDebugInfo()` | `(options) → object` | Gets Groq queue debug info |

### `hfKeyQueueService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `peekHfKey()` | `(options) → object\|null` | Peeks at the next HuggingFace key |
| `peekHfKeysBatch()` | `(options) → object[]` | Peeks at a batch of HuggingFace keys |
| `removeHfKeyById()` | `(id, options) → boolean` | Removes a HuggingFace key by ID |

### `weaoService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `fetchAllExploits()` | `() → Promise<object>` | Fetches executor status data from the WEAO API |
| `refreshExecutorNameCache()` | `() → Promise<void>` | Refreshes the executor name cache |
| `isExecutorQuestion()` | `(text) → boolean` | Checks if text is about executor/exploit status |
| `buildExecutorTrackerSummary()` | `(data) → string` | Builds a summary from executor tracker data |

### `runtimeConfig.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `readString()` | `(key, fallback) → string` | Reads a string config value from env |
| `readNumber()` | `(key, fallback) → number` | Reads a numeric config value from env |
| `readBoolean()` | `(key, fallback) → boolean` | Reads a boolean config value from env |

All config constants are also exported (e.g. `DISCORD_TOKEN`, `GROQ_API_KEY`, `AI_CALL_TIMEOUT_MS`, etc.)

### `responseLeaderboardService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createResponseLeaderboardService()` | `(options) → object` | Creates the response leaderboard service (live updating leaderboard) |

### `logService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `buildModLogEmbed()` | `(options) → object` | Builds a moderation log embed |
| `sendLogEmbed()` | `(ctx, embed) → Promise<void>` | Sends a log embed to the log channel |
| `resolveGlobalLogChannelId()` | `(config) → string` | Resolves the global log channel ID |
| `stripSnowflakeIds()` | `(text) → string` | Strips snowflake IDs from text |
| `sanitizeEmbedFields()` | `(fields) → object[]` | Sanitizes embed fields |

### `translateService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `stripEmojis()` | `(text, options) → string` | Strips emoji pictographs with optional preservation for goose emoji (🪿) and newlines |
| `buildTranslatePrompt()` | `(options) → object` | Builds system and user prompts for slang-aware natural translation |
| `parseTranslateResponse()` | `(rawText, defaultTargetLang) → object` | Parses structured JSON translation output with fallback |
| `executeTranslation()` | `(options) → Promise<object>` | Executes AI translation via inference provider |

### `searchCommand.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createSearchCommand()` | `(options) → object` | Handles `/search`: web results, short AI answer, source links |

### `mediaDescriber.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createMediaDescriber()` | `(options) → Function` | Turns attachments into text for `/ai` and Ask-Goose (text files, image captions, Gemini media) |

### `summarizeService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `executeSummarize()` | `(options) → Promise<object>` | Summarizes recent channel messages and DMs the result |
| `pruneSummarizeCooldownStore()` | `(nowMs) → number` | Removes expired summarize cooldowns |

### `aiRoutingPanelService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `buildAiRoutingPanelPayload()` | `(config) → object` | Builds the AI routing panel |
| `buildWordThresholdModal()` | `(current) → ModalBuilder` | Builds the word threshold text box |
| `parseWordThreshold()` | `(raw) → number\|null` | Validates a threshold from 1 to 1000 |

### `serverInventoryPanelService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `sortGuilds()` | `(guilds, sortMode) → object[]` | Sorts guild array by recently joined, oldest joined, member count (desc/asc), or alphabetical (A-Z/Z-A) |
| `filterGuilds()` | `(guilds, query) → object[]` | Filters guild array by partial name match or snowflake ID |
| `buildServerInventoryPanelPayload()` | `(options) → object` | Builds Discord Components V2 container payload for interactive server inventory with pagination, search, and sorting |

### `termsService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `buildTermsAgreementPayload()` | `(userId) → object` | Builds Discord Components V2 container payload for Terms of Service agreement with Acceptable Use reminders and Agree button |
| `buildTermsAgreedSuccessPayload()` | `() → object` | Builds Discord Components V2 confirmation payload acknowledging Terms of Service agreement |

### `autoUpdateService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createAutoUpdateService()` | `(options) → object` | Creates auto update service with git pull and module cache invalidation |
| `performGitPull()` | `(projectRoot) → Promise<object>` | Executes git pull and gathers commit and change statistics |
| `purgeProjectModuleCache()` | `(srcDirPath) → string[]` | Purges require.cache entries for all modules inside src/ |
| `runShellCommand()` | `(command, options) → Promise<object>` | Executes a shell command asynchronously |

### `aiDebugStateService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `extractThinking()` | `(text) → string` | Extracts `<think>`, `<analysis>`, or leading reasoning blocks from model output |
| `recordServerAiDebug()` | `(guildId, data) → void` | Records server AI debug state in memory (thinking, skills, duration, error) |
| `getServerAiDebug()` | `(guildId) → object\|null` | Retrieves recorded AI debug state for a server |
| `clearServerAiDebug()` | `(guildId) → void` | Clears recorded AI debug state for a server |
| `formatServerDebugOutput()` | `(guildId, guildCfg) → string` | Formats current server AI debug information, reasoning, and skills for Discord reply |

### `realEnvironmentTestService.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `checkBotGuildPermissions()` | `(guild, botUserId) → object` | Verifies bot has all required permissions in the guild (ViewChannel, SendMessages, ReadMessageHistory, AddReactions, EmbedLinks) |
| `runRealEnvironmentSuite()` | `(options) → Promise<object>` | Executes full probe test suite on a guild: gateway check, channel resolution, test message send, reaction add/remove, message edit, and clean deletion |
| `runTestBotEnvironment()` | `(options) → Promise<object>` | Authenticates temporary client with provided token, handles intent failover, and runs the real environment test suite |
| `formatEnvironmentTestReport()` | `(report) → string` | Formats the real environment test suite report into a clean, structured Discord message |
| `runStandaloneRealEnvironmentTest()` | `(options) → Promise<object>` | Standalone runner reading credentials from environment variables to test a live guild |

---

## Utilities (`src/utils/`)

### `permissions.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `getPermissions()` | `(member) → PermissionsBitField` | Gets permission flags for a member |
| `hasBanPermission()` | `(member) → boolean` | Checks if member can ban |
| `hasModPermission()` | `(member) → boolean` | Checks if member has mod permissions |
| `hasAdministratorPermission()` | `(member) → boolean` | Checks if member is admin |

### `sanitize.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `normalizeStringList()` | `(value) → string[]` | Normalizes a string list |
| `normalizeSnowflakeList()` | `(value) → string[]` | Normalizes a snowflake ID list |
| `neutralizeMentions()` | `(text) → string` | Neutralizes Discord mentions in text |

### `time.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `parseDurationToMs()` | `(text) → number` | Parses duration text (e.g. `30m`, `1mo`, `1y`) to milliseconds; months are 28 days and years are 365 days |
| `parseDurationToSeconds()` | `(text) → number` | Parses duration text to seconds |
| `normalizeBanDeleteSeconds()` | `(value) → number` | Normalizes ban delete seconds |
| `formatDuration()` | `(ms) → string` | Formats milliseconds as human-readable duration |
| `buildCurrentDateTimeContext()` | `(timeZone, locale) → string` | Builds a date/time context string for AI |
| `sleep()` | `(ms) → Promise<void>` | Sleeps for specified milliseconds |

### `text.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `escapeRegex()` | `(text) → string` | Escapes regex special characters |
| `truncateForLog()` | `(text, maxLen) → string` | Truncates text for log output |

### `discord.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `defaultCommandAllowedMentions()` | `() → object` | Returns default allowed mentions for commands |

### `retry.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `computeRetryDelayMs()` | `(attempt, baseMs, maxMs) → number` | Computes exponential backoff delay |

### `openai.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `parseOpenAiText()` | `(response) → string` | Parses text from an OpenAI-style response |

### `i18n.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `detectScriptLocale()` | `(text) → string` | Detects the script locale of text |

### `providerOrder.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `normalizeInferenceProviderOrder()` | `(providers, supported) → string[]` | Normalizes inference provider order |

### `debug.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `createDebugLogger()` | `(namespace) → Function` | Creates a debug logger with a namespace |

### `url.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `buildInternalUrl()` | `(path) → string` | Builds an internal URL from a path |

### `retryAfter.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `parseRetryAfterMsFromHeaders()` | `(headers) → number` | Parses retry-after from response headers |
| `parseRetryAfterMsFromBody()` | `(body) → number` | Parses retry-after from response body |
| `extractRetryAfterMs()` | `(response) → number` | Extracts retry-after from a response |

### `webSearch.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `extractWebSearchQuery()` | `(text) → string` | Extracts a web search query from natural language |
| `extractUrls()` | `(text) → string[]` | Extracts URLs from text |
| `fetchWebPageText()` | `(url, options) → Promise<string>` | Fetches and extracts text from a web page |
| `performWebSearch()` | `(query, options) → Promise<object>` | Performs a web search using DuckDuckGo |
| `duckDuckGoSearch()` | `(query, options) → Promise<object>` | Performs DuckDuckGo search |
| `fetchPageText()` | `(url, options) → Promise<string>` | Fetches and extracts text from a page |
| `isPrivateIpv4()` | `(hostname) → boolean` | Checks if hostname resolves to private IPv4 |
| `isBlockedIp()` | `(ip) → boolean` | Checks if IP is blocked |
| `isBlockedHostname()` | `(hostname) → boolean` | Checks if hostname is blocked |
| `isSafeFetchUrl()` | `(url) → boolean` | Checks if a URL is safe to fetch |
| `resolveUrls()` | `(urls, options) → Promise<string[]>` | Resolves and filters URLs |

### `autorespond.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `normalizeAutoRespondText()` | `(text) → string` | Normalizes text for autorespond |
| `normalizeAutoRespondMessages()` | `(messages) → object[]` | Normalizes autorespond messages |
| `addAutoRespondMessage()` | `(messages, trigger, response) → object[]` | Adds an autorespond message |
| `removeAutoRespondMessage()` | `(messages, trigger) → object[]` | Removes an autorespond message |
| `findAutoRespondMatch()` | `(text, messages) → object\|null` | Finds a matching autorespond |
| `getAutoRespondMessages()` | `(guildConfig) → object[]` | Gets autorespond messages |
| `formatAutoRespondTriggerList()` | `(messages) → string` | Formats trigger list |
| `syncAutoRespondConfig()` | `(guildConfig, messages) → void` | Syncs config |

### `creatorBypass.js`

| Function | Signature | Description |
|----------|-----------|-------------|
| `isCreatorBypassUser()` | `(userId, config) → boolean` | Checks if a user is the creator/bypass user |

---

*Total: ~250+ functions across 40+ source files.*
