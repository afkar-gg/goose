# How Goose handles a message

1. `index.js` calls `createBot()` in `src/bot.js`. It loads settings, constructs the Discord clients and connects the services.
2. `src/discord/` registers commands and routes messages, interactions and lifecycle events. The admin client is optional.
3. `src/commands/` implements commands and help. Some slash commands map to the same handlers as text commands.
4. `src/ai/` selects conversation context, coordinates model requests and skills, and prepares replies. Provider adapters, routing and rate limits live in `src/services/`.
5. `runtimeConfig.js` reads startup settings. `configService.js` maintains the separate mutable guild and provider state. Tests use a temporary data directory per test process.

Start with [AI behavior](AI_MECHANISM.md), [inference inputs](ai-inference-input.md) or the [function reference](FUNCTIONS.md) when tracing a specific feature. The command registry and implementation define current behavior.
