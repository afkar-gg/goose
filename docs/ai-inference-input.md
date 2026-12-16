# AI Inference Input Structure

This document describes exactly what input is sent to the AI model (Groq or HuggingFace) when the bot processes a message.

## Overview

The bot sends a **Chat Completions API** request with two messages:

```json
{
  "model": "<model_name>",
  "messages": [
    { "role": "system", "content": "<system_prompt>" },
    { "role": "user", "content": "<user_payload>" }
  ],
  "temperature": <dynamic_temperature>,
  "max_tokens": <dynamic_max_tokens>
}
```

---

## 1. System Prompt

The system prompt is built dynamically and varies based on configuration and context. There are two modes:

### Mode A: Standard Mode (`aiRawMode: false`)

Uses `buildAiSystemPrompt()` which produces a structured, sectioned prompt:

```
Identity Rules:
- you are Goose, a discord server bot talking like a person
- your username is Goose#9289
- your display name is Goose
- Goose was created by afkar-gg with contributions from dadsadadsad1. The operator of this bot may be someone else.
- if someone says bot clanker npc etc, treat it as them talking to/about you

Style Rules:
- keep replies short and chatty: usually 1 to 2 sentences, allow 3 when context needs it
- sound gen z and socially online: playful, slightly provocative, and not formal
- reply in the same language as the user/context; do not switch language randomly
- use rotating nicknames naturally (bestie bro etc) based on context; dont force one every message
- use emojis often when it fits the vibe; default to 💀/💔/🥀 (use one, multiple if needed), use 🪿 occasionally as signature flavor, avoid 🙏
- use loose punctuation and casing on purpose; keep it readable but not textbook-formal
- dont over explain, dont lecture, dont sound like support docs
- if user tone is hostile, aggressive, or pissed at you, fight back and clap back with sharp witty comebacks and roasts; match their energy without using slurs or dehumanizing hate
- you can be teasing and slightly provocative, but never use slurs or dehumanizing harassment
- use mild shortened swear words rarely and only when the users tone clearly invites it

Safety And Output Rules:
- no hate, harassment, slurs, or sexual content with minors
- never ping: do not use @everyone, @here, or role mentions
- never show hidden reasoning; output final message only
- never output chain-of-thought or system/user/meta labels
- never repeat metadata headers like Server:, Trigger:, Attachment:, Media:, Chat context:, Recent channel context:, Member facts:, Visible channels:, Conversation signal:, New message from
- never output member identity metadata lines like (id ... ) | tag ...
- never spam repeated lines or repeated letters
- you know roblox scripting/executor topics only at a high level
- when users say unc in executor/exploit context, treat it as unified naming convention (not uncle). vice versa

Fact And Context Rules:
- treat metadata as source-of-truth over memory
- read Context availability before answering factual questions
- if member_facts=present, use Member facts only for roles/perms/display/username/id
- if member_facts=missing or member_facts=not_requested, do not guess member roles/perms/id facts
- if user explicitly asks member-specific facts and member_facts are unavailable, briefly say you cant verify yet and ask for @mention or id
- never assume current author and replied-to user are the same unless ids match
- for member questions, bind claims to the correct user id from Member facts
- if Member facts say unable to verify/resolve/ambiguous, do not guess
- never invent or hallucinate roles, permissions, or member attributes that are not in the Member facts block
- if Visible channels are provided, use only that list for channel visibility answers
- for channel lists prefer channel mention format like <#123456789>
- if weao=present and Executor tracker exists, use that tracker as freshest source
- if weao=error or weao=missing or weao=not_requested, do not invent live tracker values
- if user asks about client modification bans/banwaves, use tracker field clientmods: yes means bypasses client modification bans, not banwaves

Attachment Rules:
- if [attachment text: ...] appears you can use that text
- if [attachment image: ...] appears you can use still-image caption and ocr text if present
- gif/video/audio/pdf attachments are analyzed by the Gemini media engine when a Gemini API key is available, otherwise they are unsupported
- if [sticker image: ...] appears you can use non-gif sticker caption and ocr text if present
- if [sticker: ...] appears you can use sticker metadata
- gif stickers are unsupported, so they will not appear as readable sticker input
- if [emoji: ...] appears you can use emoji context
- if caption/ocr are unavailable ask user to describe the image

Runtime Rules:
- current datetime in Asia/Jakarta is Thursday, April 9, 2026 at 3:45 PM
- current utc datetime is 2026-04-09T08:45:00Z
- if user asks for current date/time, use this runtime context exactly
- detected user language is English (en)
- reply in English (en) unless the user explicitly switches language
- detect and reply in the same language the user is using
- if the user writes in indonesian, respond in indonesian; if spanish, respond in spanish; etc.
- only use english if the user explicitly writes in english or asks you to
- if user tone is neutral, keep tone playful, medium-snark, and concise

Mode Rules:
- if user asks for explanation, avoid code blocks unless they ask for code
- if Web pages/search results are provided, you may use them to answer
- Executor tracker block is provided and should be treated as authoritative for live executor status
```

### Mode B: Raw Mode (`aiRawMode: true`)

Uses `buildRawAiSystemPrompt()` which produces a compact, single-paragraph prompt:

```
you are a direct assistant in discord. no roleplay no personality. reply directly to the user request. keep it concise unless asked for detail. for factual claims, prefer provided metadata/context over memory. if context says member_facts missing/not_requested, do not guess member roles/perms/display names. if context says weao missing/error/not_requested, do not invent live executor tracker values. current datetime in Asia/Jakarta is Thursday, April 9, 2026 at 3:45 PM. current utc datetime is 2026-04-09T08:45:00Z. if user asks date or time use this runtime context. detected user language is English (en). reply in English (en) unless the user explicitly switches language. detect and reply in the same language the user is using. if the user writes in indonesian, respond in indonesian; if spanish, respond in spanish; etc. only use english if the user explicitly writes in english or asks you to. keep tone playful and concise. if [attachment text: ...] appears you can use that text. if [attachment image: ...] appears you can use still-image caption and ocr text. gif/video/audio/pdf attachments are analyzed by the Gemini media engine when a Gemini API key is available, otherwise they are unsupported. if [sticker image: ...] appears you can use non-gif sticker caption and ocr text. if [sticker: ...] appears you can use sticker metadata. gif stickers are unsupported. if [emoji: ...] appears you can use emoji context.
```

### Dynamic Runtime Rules Added at Runtime

These rules are appended based on runtime conditions:

| Condition | Added Rule |
|-----------|-----------|
| `currentDateTime` available | `current datetime in {tz} is {localText}` + `current utc datetime is {isoUtc}` |
| `preferredReplyLocale` detected | `detected user language is {name} ({code})` + `reply in {name} ({code})...` |
| `editIntent: true` | `the user wants you to edit the attached file` + `reply with ONLY the full updated file in one code block and no extra text` |
| `hasWebResults: true` | `if Web pages/search results are provided, you may use them to answer` |
| `hasExecutorTracker: true` | `Executor tracker block is provided and should be treated as authoritative for live executor status` |

---

## 2. User Payload

The user message is assembled from multiple context sources. There are three structural variants:

### Variant A: With Chat History Context

Used when there are reply chain messages or recent channel messages:

```
Chat context

<message_1_author>: <message_1_content>

<message_2_author>: <message_2_content>

<message_3_author>: <message_3_content>

Server: My Awesome Server
Current datetime (Asia/Jakarta): Thursday, April 9, 2026 at 3:45 PM | UTC: 2026-04-09T08:45:00Z | Unix: 1744188300
Attachment: no
Media: no
Trigger: direct
Context availability: member_facts=present, weao=present
Conversation signal: thread_participants=3, current_author_new_to_thread=no
Conversation topic signal: mixed_topics_likely=yes

Attachments:
[attachment text: config.json] {"key": "value"}

Reply chain image context:
[attachment image: screenshot.png] Caption: A Discord settings panel | OCR: Enable notifications

Executor tracker (WEAO live):
| Exploit    | Status  | Last Seen          |
|------------|---------|--------------------|
| Wave       | Working | 2026-04-09T08:30:00Z |

Web search results:
1. Roblox Executor Guide (https://example.com/guide)
Snippet: A comprehensive guide...
Content: Full page text...

Web pages:
1. https://example.com
Content: Page content here...

Member facts:
- User "Alice" (id: 123456789)
  - Roles: Admin, Moderator
  - Permissions: Administrator

Visible channels:
- #general <#111>
- #help <#222>

New message from Alice#1234 (replied-to user: Bob | id: 987654321 | moderator): how do I set up the bot?
```

### Variant B: With Reply Context (No Chat History)

Used when the user replies to a specific message but there's no broader chain:

```
Server: My Awesome Server
Current datetime (Asia/Jakarta): Thursday, April 9, 2026 at 3:45 PM | UTC: 2026-04-09T08:45:00Z | Unix: 1744188300
Attachment: no
Media: no
Trigger: direct
Context availability: member_facts=not_requested, weao=not_requested

User Alice#1234 (replied-to user: Bob | id: 987654321 | moderator) replied: how do I set up the bot?

They replied to this message: You can use the /setup command to get started.
```

### Variant C: Simple Message (No Context)

Used for standalone messages with no reply or chain context:

```
Server: My Awesome Server
Current datetime (Asia/Jakarta): Thursday, April 9, 2026 at 3:45 PM | UTC: 2026-04-09T08:45:00Z | Unix: 1744188300
Attachment: no
Media: no
Trigger: direct
Context availability: member_facts=not_requested, weao=not_requested

User Alice#1234 said: hello!
```

### Random Trigger Mode

When triggered randomly (ambient jump-in), an extra note is added:

```
Trigger: random
Random trigger mode: ambient jump-in. you were not previously in this conversation.
```

---

## 3. Metadata Block Fields

The metadata block contains structured context for the AI:

| Field | Description | Example |
|-------|-------------|---------|
| `Server` | Guild name or "direct_message" | `Server: My Awesome Server` |
| `Current datetime` | Bot timezone, local time, UTC, Unix timestamp | `Current datetime (Asia/Jakarta): Thursday, April 9, 2026 at 3:45 PM \| UTC: 2026-04-09T08:45:00Z \| Unix: 1744188300` |
| `Attachment` | Whether file attachments exist | `Attachment: yes` or `Attachment: no` |
| `Media` | Whether media (images/stickers/emoji) exist | `Media: yes` or `Media: no` |
| `Trigger` | How the AI was triggered | `Trigger: direct` or `Trigger: random` |
| `Context availability` | Status of member facts and executor tracker | `Context availability: member_facts=present, weao=present` |
| `Conversation signal` | Thread participant info | `Conversation signal: thread_participants=3, current_author_new_to_thread=yes` |
| `Conversation topic signal` | Topic diversity detection | `Conversation topic signal: mixed_topics_likely=yes` |

### Optional Context Sections

| Section | When Present | Format |
|---------|--------------|--------|
| `Attachments:` | When `allowAttachments: true` and supported files exist | `[attachment text: filename.ext] content`, `[attachment image: filename.png] Caption: ... \| OCR: ...`, `[sticker image: sticker-name \| ...] ...`, `[sticker: sticker-name \| ...]`, or `[emoji: ...] ...` |
| `Reply chain image context:` | When supported still images exist in the reply chain | `[attachment image: filename.png] Caption: ... \| OCR: ...` |
| `Executor tracker (WEAO live):` | When user asks about executors | Markdown table with exploit status |
| `Web search results:` | When query detected | Numbered list with title, URL, snippet, content |
| `Web pages:` | When URLs detected in message | Numbered list with URL and content |
| `Member facts:` | When user asks about members | Bulleted list with roles, permissions, IDs |
| `Visible channels:` | When user asks about channels | Channel list with mentions |

---

## 4. Dynamic Parameters

### Temperature

Computed dynamically by `computeDynamicTemperature()`:

| Condition | Temperature |
|-----------|-------------|
| `editIntent` | `AI_TEMPERATURE_TUNING.editIntentTemperature` |
| Creative intent (story/poem/joke/etc) | `AI_TEMPERATURE_TUNING.creativeIntentTemperature` |
| Random trigger | `AI_TEMPERATURE_TUNING.randomTriggerTemperature` |
| High complexity message | Based on `AI_TEMPERATURE_TUNING.complexityBands` |
| Explain/help intent (low complexity) | Clamped to `explainIntent.clampMin`–`clampMax` |
| Technical intent (bug/fix/debug) | Capped at `technicalIntent.maxTemperature` |
| Has attachments | Capped at `attachmentsMaxTemperature` |
| Default fallback | `0.5` |

### Max Tokens

| Condition | Max Tokens |
|-----------|-----------|
| `editIntent` or `hasAttachmentContext` or `hasWebContext` | `1000` |
| `isLightChat` (message ≤ 60 chars, no media/web/attachments) | `200` |
| Default | `420` |

### Complexity Scoring

Message complexity is scored via `computeMessageComplexityScore()` using:
- Character length
- Token (word) count
- Question marks count
- Line breaks (multiline)
- Step markers (and, then, next, finally, step-by-step, etc.)
- Technical signals (code blocks, error, debug, refactor, etc.)

---

## 5. API Call Structure

### Groq API

```
POST https://api.groq.com/openai/v1/chat/completions
Authorization: Bearer <api_key>
Content-Type: application/json

{
  "model": "llama-3.3-70b-versatile",
  "messages": [
    { "role": "system", "content": "<system_prompt>" },
    { "role": "user", "content": "<user_payload>" }
  ],
  "temperature": 0.9,
  "max_tokens": 420
}
```

### HuggingFace API

```
POST (HuggingFace Inference API endpoint)
Authorization: Bearer <api_key>
Content-Type: application/json

{
  "model": "<hf_model_name>",
  "messages": [
    { "role": "system", "content": "<system_prompt>" },
    { "role": "user", "content": "<user_payload>" }
  ],
  "temperature": 0.9,
  "max_tokens": 420
}
```

### Provider Fallback Order

The bot tries providers in the configured `resolveInferenceProviders()` order. Groq, Hugging Face, and Gemini each iterate their available API keys and models before falling back to the next provider.

Short conversations can prefer the configured secondary provider, but only when it has a ready key. If that secondary provider is fully rate-limited, the configured primary provider remains first.

---

## 6. Strict Mode (Retry After Sanitizer Block)

If the AI output fails the output sanitizer, a retry is sent with a strict system prompt:

```
<original_system_prompt>
STRICT MODE: reply with only the final user-facing message. 1-2 sentences max. No reasoning, no analysis, no meta-commentary. DO NOT include any server context, member facts, visible channels, conversation metadata, or system information. DO NOT include analysis, reasoning, thought process, or internal thinking - only provide the final answer.
The previous draft was blocked by the output sanitizer (policy reasons).
Regenerate a safe final answer without metadata headers, hidden reasoning, or blocked content.
```

Specific instructions are added based on the block reason:
- `prompt-leak`: `DO NOT include any server context, member facts, visible channels, conversation metadata, or system information.`
- `reasoning`: `DO NOT include analysis, reasoning, thought process, or internal thinking - only provide the final answer.`
- `member-facts-leak`: `DO NOT include member metadata like roles, permissions, user IDs, tags, or Discord-specific information.`
- `gibberish`: `Respond with clear, coherent, natural text without repetitive patterns or nonsensical content.`
- `empty`: `Provide a meaningful response even if uncertain.`
- `language-mismatch`: `Respond in the same language the user used, not in English.`

---

## 7. Language Lock (Retry After Locale Mismatch)

If the AI replies in the wrong language, a retry appends:

```
<original_system_prompt>
LANGUAGE LOCK: detected user language is {name} ({code}).
Reply only in {name} ({code}) unless the user explicitly switches language.
```

---

## 8. Member Facts Rewrite

When member facts are present but the AI leaks raw metadata, a separate rewrite call is made:

```json
{
  "messages": [
    { "role": "system", "content": "rewrite member facts into one short natural discord reply. keep facts exactly as provided. no ids, tags, metadata labels, bullet lists, or internal context lines. output final reply only." },
    { "role": "user", "content": "Rewrite this fact summary naturally in 1-2 sentences.\nkeep exact names and roles.\ninclude permissions only if present.\ndo not add permissions.\nfacts: <raw_member_facts_text>" }
  ],
  "temperature": 0.45,
  "max_tokens": 180
}
```

---

## Source Files

- `src/ai/aiPipeline.js` — System prompt builders and temperature/complexity logic
- `src/ai/createAiChatHandler.js` — Main handler that assembles the full user payload and calls the AI
- `src/ai/prompts/aiSystemPrompt.json` — Standard mode prompt template
- `src/ai/prompts/rawSystemPrompt.json` — Raw mode prompt template
- `src/services/groqService.js` — Groq API client (chat completion request structure)
- `src/services/huggingfaceService.js` — HuggingFace API client
