# Privacy controls for operators

The [Goose privacy policy](https://goose.afkar.fyi/privacy/) covers the official deployment. A fork needs an accurate policy, contact route and matching Discord Developer Portal listing.

## Before enabling inference

1. Check each provider, downstream model host and service tier. Obtain written terms covering inference-only processing, no training, no prompt retention, deletion and access. Check regional and age restrictions. A key, paid plan or dashboard toggle alone does not establish compliance.
2. Leave `AI_INFERENCE_ONLY_PROVIDERS` empty unless the above checks pass. Use a comma-separated list of reviewed providers from `groq`, `huggingface` and `gemini`. This controls text, image and media inference, including server keys. For example, setting it to `groq` allows only Groq inference. Restart after changing settings. Check the deployment's disclosure before adding a provider.
3. [Google's Gemini terms](https://ai.google.dev/gemini-api/terms) restrict applications likely to be accessed by minors. Keep Gemini disabled for such audiences. Review [Discord's Developer Terms](https://support-dev.discord.com/hc/en-us/articles/8562894815383-Discord-Developer-Terms-of-Service) and all service provider agreements.
4. Test with synthetic content on a dedicated server. Confirm no request goes to an unapproved provider. Web search, status queries and user-supplied URLs use separate external services. Review their access and logs too.

## Storage and deletion

- Use encrypted volumes and backups with service-account-only access. Disable capture of request bodies, Discord payloads, AI responses and credentials in infrastructure logs. Rotate operational logs and restrict Discord moderation channels.
- Set a strong private `BYOK_ENCRYPTION_KEY` before accepting server keys. Existing plaintext guild keys are encrypted on config load when the secret is configured and otherwise remain unusable. Retain the secret securely. Remove obsolete keys and rotate any exposed keys. Operator-managed credentials and usage records still require encrypted host storage.
- Historic memory files and runtime backups are excluded from Git. The bot does not load these files. Restrict access while arranging controlled deletion, including old revisions and backups. Changes to the checkout do not erase prior copies.
- The bot keeps no persistent personal memory or local transcript. Discord retains posted messages. A Reply interaction can use the visible previous bot response. A server administrator with bot admin access can enable diagnostics. Debugging is disabled by default and holds only operational metadata for up to 120 seconds. Pending drafts expire after two minutes. Configure a restricted server moderation channel for mention review. Review content stays in that server.
- Presence counts use recent updates within a 110-second window. The dashboard excludes opted-out accounts and shows counts only. The opt-out preference persists across guilds. Absence from the window does not indicate offline status.
- A permanent guild removal event clears guild settings, quota usage, leaderboard state, welcome state, reply sessions and diagnostics. Check missed removals after downtime. Global moderation controls and individual preferences have separate purposes.
- For a deletion request, verify the requester privately, identify affected guilds and accounts, and remove related configuration, moderation records and retained copies when no longer required. Check Discord channels, backups, host logs and service providers. Record completion without copying message contents.
