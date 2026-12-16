# Goose

Goose is a self-hosted Discord bot for AI conversations, translation, moderation and server management. You can run basic commands with a Discord bot token and add AI providers as needed.

## Run locally

Use Node.js 24 or 22.9+ on the 22.x line, with npm. [Create a Discord bot](docs/SELF_HOSTING.md#discord-setup) and invite it to a test server.

```sh
git clone https://github.com/afkar-gg/goose.git
cd goose
npm ci
cp .env.example .env
```

Set `DISCORD_TOKEN` in `.env`, then run `npm start`. Try `/ping` and `/help`. The default text prefix is `s.`.

## What you can do

| Task | Commands |
| --- | --- |
| Chat with AI | `/ai`, Ask-Goose from the message menu, mentions and replies |
| Read and translate | `/summarize`, `/translate`, Translate-Message |
| Find information | `/search`, `/knowledge` |
| Manage a server | `/autorespond`, `/honeypot`, `/setlogchannel`, `/disable` |
| Check the bot | `/ping`, `/version`, `/stats` |

AI features may send messages and attachments to configured providers. Review [self-hosting and data handling](docs/SELF_HOSTING.md) before enabling them in a community.

## Development

Run `npm test` without Discord credentials. See [Contributing](CONTRIBUTING.md) for the fork workflow, [Architecture](docs/ARCHITECTURE.md) for the code layout, and [Changelog](CHANGELOG.md) for release notes. Report sensitive issues through the [security policy](SECURITY.md).

## Credits and license

Created and maintained by [afkar-gg](https://github.com/afkar-gg), with contributions from **dadsadadsad1**.

Goose is available under the [MIT License](LICENSE). Keep the copyright and license notices in copies and substantial portions of the software.


## Privacy defaults

External AI inference is off until the operator configures `AI_INFERENCE_ONLY_PROVIDERS`. Review the [operator checklist](docs/PRIVACY.md) before enabling a provider. A key alone cannot enable inference.

Goose no longer saves personal memories. The Reply button uses the visible bot response supplied by Discord and expires after two minutes. Use `/presence dashboard` to see recent aggregate status counts and `/presence optout` to be excluded.
