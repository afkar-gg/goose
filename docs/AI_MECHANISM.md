# AI Mechanism Overview
-- ew
This document explains how the AI flow works in this bot: trigger, context assembly, prompt building, sanitization, and fallback behavior.

## Triggering
- The bot responds when it is mentioned, when a user replies to a bot message, or via a small random trigger.
- Random triggers are blocked if the message includes mass mentions or media attachments.

## Context Assembly
- Reply chain context is collected when a user replies to a message. The chain is capped to a configured depth (default 5 hops).
- Reply chain context is always checked and fetched whenever a reply reference or replied message is present, regardless of prompt length.
- When a reply chain is present, it is preserved under `Chat context` as temporary conversational memory across multiple turns, attributing author tags and text to maintain multi-turn continuity.
- If no reply chain is available and the trigger is random, the bot treats it as a standalone ambient jump-in using recent channel messages.
- Context lines are formatted with author tag and text content.
- Attachment context can include text attachments, still-image caption/OCR, Gemini media analysis for gif/video/audio/pdf when a Gemini key is available, non-GIF sticker caption/OCR, sticker metadata, and emoji context.
- GIF attachments, GIF stickers, and other non-still media are unsupported when no Gemini key is available, and then do not enter the image caption/OCR pipeline.

### Metadata Block
The bot includes a metadata block containing:
- Server name
- Current date/time and UTC time
- Attachment and media flags
- Trigger mode (direct/random)
- Context availability status (member facts and WEAO tracker)
- Optional: attachments, web results, executor tracker, and visible channels list

## Member Facts (Roles, Permissions, IDs)
- Member facts are only collected when the user explicitly asks for member info and provides a target.
- Explicit targets include: mentions, replies, explicit user IDs, quoted names, or @handles.
- Self and bot lookups are treated as explicit targets when the user asks for their own or the bot's info.
- If member lookup is explicitly requested and cannot be resolved, the bot asks for an @mention or a valid ID instead of guessing.

## Web Search and Executor Tracker
  - The model can proactively call the `web_search` skill when a question needs current, latest, changing, or otherwise uncertain information; uh so ?? users do not need to say "search" first. its basically grat feature
  - The model is instructed to search itself and never to tell the user to google something. When a search returns nothing dated, it must say the figure is unverified instead of answering from memory.
  - Search is backed by the Serper API when `WEB_SEARCH_API_KEY` is set. Its `/search` hits carry no date, so results are merged with `/news` hits and the top pages are read to recover publication dates. Without a key it falls back to scraping DuckDuckGo HTML.
  - Automatic web search fires without any prefix when the message contains a volatile noun (price, player count, CCU, analytics, score, weather, version, patch notes, status) or a recency word inside a real question. `search:`, `web:`, and `lookup:` prefixes are still supported.
  - Search results shown to the model always carry a publication date, or an explicit "UNKNOWN, treat as possibly outdated" marker so stale figures are not presented as fact.
  - Automatic web search is enabled by default for every server. Administrators can use `/websearch enable`, `/websearch disable`, or `/websearch status` to control it for their server.
- Explicit web search and URL fetching also respect the server setting.
- The WEAO tracker is included only when executor status intent is detected.
- If WEAO is unavailable, the bot will not invent live status.

## Prompt Building
- System prompts are composed from JSON rule files in `src/ai/prompts/`.
- Personality baseline is medium-snark Gen Z (playful ragebait, less abrasive), with frequent emoji usage that prefers `💀`, explicit `🙏` avoidance, and minimal punctuation style.
- Runtime rules and mode rules (edit mode, attachments, web results) are appended to the system prompt.
- A detected reply language is injected as runtime context; the model is instructed to stay in that language unless the user switches.
- The final user payload is a combination of context text, metadata, and the user's message.

## Output Processing
- Raw model output is stripped of any `<think>` or `<analysis>` blocks.
- Output is sanitized to prevent prompt leaks, reasoning leaks, member-facts leaks, or gibberish.
- If the output is blocked, the bot retries once with a strict system prompt.
- If language detection says non-English and model output drifts into English, the bot retries once with a language-lock system prompt.

## Fallback Behavior
- If sanitization fails, the bot returns a context-specific fallback message:
  - Member facts leak: asks for @mention or ID
  - Prompt leak: asks to rephrase
  - Reasoning leak: refuses internal reasoning
  - Gibberish/empty: asks to try again
- A general fallback is used if no reason is identified.

## Per-Server AI Usage Limits
- Every Discord server has a daily AI request limit (configurable via `aiServerLimits` in `data/config.json`, default 100 requests per 24h).
- While a server is below its limit, once 10 or fewer replies remain the bot appends a small footer notice below the reply: `-# we got {remaining} ai replies left for this server` (no notice is shown above 10 remaining).
- Once a server reaches its limit, the provider order is reordered to prefer Hugging Face for that request and the footer becomes `-# currently using dumb model`. The dumb notice is shown only once per reset period. Hugging Face is preferred first, but other providers remain as fallbacks if Hugging Face has no available keys.
- The usage count, limit, and reset period (1 day) reset automatically after the period elapses, so the server returns to its normal providers.
- Servers on the unlimited list never consume usage and are never switched to the dumb model.
- Usage is tracked per-server in `config.aiServerLimits.usage` and persists across bot restarts through `saveConfig`.
- Admin commands: `/ai-usage`, `/ai-limit set|reset|view <server>`, `/ai-unlimited add|remove|check <server>`.

## Final Reply
- Role mentions are converted to readable names without pinging.
- Mentions like @everyone and @here are neutralized to prevent pings.
- Replies are sent through a moderation review system when enabled.
- Exact quick-reply rule: message text `yo` returns `gurt` without an LLM call.
- If a message only contains unsupported media (for example GIF attachments/stickers when no Gemini key is available), the bot sends the localized unsupported-media notice instead of calling the model.

## Dedicated AI Task Pipelines

In addition to ambient and direct conversational chat, Goose includes dedicated AI micro-services for targeted tasks:

### 1. AI Translation Pipeline (`src/services/translateService.js`, `src/commands/translateCommand.js`)
- Specializes in informal internet slang, idioms, local dialects, and natural phrasing.
- Uses a strict JSON schema returning `sourceLanguage`, `sourceLangCode`, `targetLanguage`, `targetLangCode`, `langPair`, `translatedText`, and `slangNotes`.
- Automatically strips decorative emojis from translation outputs while preserving meaning and nuance.
- Supports translating directly supplied text or referenced/replied Discord messages.

### 2. `/ai` Slash Conversation (`src/commands/aiSlashCommand.js`)
- Uses the normal system prompt and `callAiInference`.
- The **Reply** button opens a modal that continues the same session.
- An optional attachment is read first: text files directly, images through a vision model.
- **Ask-Goose** starts the same kind of session about a selected message.
- Skills run here too, through `callAiInference` with tools.
- Up to 500 reply buttons can be active. Each session holds only an ID, guild ID and creation time for up to 120 seconds. A follow-up uses the bot message supplied by Discord with the modal. The original attachment and earlier turns are not cached.

### 3. Channel Summarize (`src/services/summarizeService.js`)
- `/summarize [limit]` reads up to 200 recent messages and DMs a summary. Server only, 60 minute cooldown.
- Uses the summarize route from `/airouting`.

### Provider Routing
- `/airouting` sets a primary and secondary provider for short chat, long chat, summarize, and translate.
- Picked providers with ready keys are the only ones tried. Others are only tried when none of the picked ones has a ready key.
- Images skip Gemini captioning unless Gemini is picked for chat. Video, audio, and PDF still need Gemini.

### 4. `/search` (`src/commands/searchCommand.js`)
- Runs a web search, then asks the AI for a short answer from those results only, followed by up to 3 source links.
- Follows the server `/websearch` setting.

## AI Skills & Custom Tools Framework (`src/ai/skills/`)

The bot features an extensible, on-demand AI Skills and Tool Calling framework:
- **Modular Registry (`src/ai/skills/skillRegistry.js`)**: Registers tools, generates standard OpenAI `tools` definitions, validates argument schemas, strictly checks Discord caller and bot permissions before execution, enforces timeouts, and truncates outputs to safe character limits.
- **Agent Execution Loop (`src/ai/skills/skillRunner.js`)**: Orchestrates multi-turn tool calling with tool-compatible inference providers (Groq, Google Gemini). Capped at a safe maximum of 3 turns with automatic typing indicator persistence.
- **Tool Use Policy**: when tools are offered, the runner adds rules to the system prompt telling the model to call them on its own (current info, executor names, server questions) and never ask the user to request it. Hugging Face models are not offered tools.
- **Built-in Skills**:
  1. `discord_inspect`: Queries channel topics/metadata, member roles/profiles, or recent message history (with caller permission checks for `ViewChannel` and `ReadMessageHistory`).
  2. `weao_executor_status`: Dynamically queries live Roblox executor status, versions, update dates, and detection states on demand.
  3. `web_search`: Conducts real-time web searches or fetches web page text with built-in SSRF and private-network protection.
