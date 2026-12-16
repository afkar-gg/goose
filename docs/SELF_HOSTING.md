# Self-hosting Goose

## Discord setup

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications). Open its Bot settings and keep the bot token private.
2. Enable Message Content, Server Members and Presence intents. The client requests all three at login.
3. Install the application in a test server with the `bot` and `applications.commands` scopes. Start with View Channels, Send Messages, Read Message History, Embed Links and Add Reactions. Grant other permissions only for enabled features, such as Attach Files for graphs or Manage Messages for moderation.
4. Follow the [quick start](../README.md#run-locally). Check the bot can answer `/ping` in a channel it can read and write.

## Configuration

Follow the [privacy checklist](PRIVACY.md) before enabling inference or accepting server keys.

Choose one source per setting. The runtime reader checks root `config.json` first, then the process environment. Node loads missing environment variables from `.env` on `npm start`. Omit unused JSON properties because blank strings can shadow environment values. Restart after editing. [The JSON example](../config.example.json) lists settings.

| Setting | Purpose |
| --- | --- |
| `DISCORD_TOKEN` | Required token for your bot |
| `CREATOR_USER_ID` | Optional Discord user ID for the owner. This account can pull code and reload the bot. Leave blank to grant nobody this role. |
| `EXEMPT_USER_ID` | Optional account exempt from applicable moderation checks |
| `ADMIN_BOT_TOKEN` | Optional second bot for admin commands. Otherwise those commands register on the main bot. |
| `TERMS_URL`, `PRIVACY_URL` | Your deployment's public HTTPS policy pages. Without links, the agreement shows the built-in rules. |
| `AI_INFERENCE_ONLY_PROVIDERS` | Empty by default. Comma-separated providers reviewed for inference-only use. |
| `GROQ_API_KEY`, `HUGGINGFACE_API_KEY` | Optional chat providers. Pick supported models using the corresponding chat model settings. |
| `GEMINI_API_KEY`, `GEMINI_CHAT_MODEL` | Chat and media use Google's Gemini API directly. Review [Google’s terms](https://ai.google.dev/gemini-api/terms), including age and data use restrictions, before enabling it. |
| `WEB_SEARCH_API_KEY` | Optional Serper integration |
| `BYOK_ENCRYPTION_KEY` | Private encryption secret for guild provider keys. Back it up before enabling server keys. |

Set the matching queue URL and token only if you operate a Groq or Hugging Face key queue. Each requires its own token. For a separate admin bot, install it only in trusted spaces. Treat whitelisted users as privileged operators. Avoid posting keys in Discord messages or pasting them into issue reports.

## Data and privacy

Give the bot a private, writable `data/` directory. It creates runtime configuration, guild settings, usage records, graph statistics and logs there. Managed keys can appear in plain text. Keep this directory, environment files and backups outside Git, restrict access to the service account and encrypt backups. The tracked data example is illustrative.

Review AI, search, external status checks, logs and retention before deployment. AI can forward message context, member information and attachments to providers. Tell members which services you use and how to request removal. Fork operators provide their own policies and support.

## Verification and updates

Run `npm test` locally. For an optional live check, set `DISCORD_TOKEN`, `TEST_GUILD_ID` and preferably `TEST_CHANNEL_ID` in a test installation's `.env` and run `npm run test:real`. This logs in and sends, reacts to, edits and removes a probe message. Use a dedicated test server.

Deploy from a clean clone of public main or a release tag. Stop the service, back up private data, run `git pull --ff-only` on main and `npm ci`, then restart. Restore the previous revision and matching backup if migration or startup fails. Never merge private repository history into the public clone.

The owner can run `s.botupdate` or `s.reload` for code-only changes. Use a restart for new dependencies or settings. Only point the checkout at a trusted upstream.

## Troubleshooting

- **Missing token**. Run from the project directory and check the spelling of `DISCORD_TOKEN`.
- **Disallowed intents**. Check all three privileged intents on the application that owns the token.
- **Missing commands**. Verify installation scopes, registration logs and channel permissions.
- **No AI reply**. Check the provider allowlist, configuration, model access, limits and server routing with `/airouting`.
