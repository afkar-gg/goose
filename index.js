const { createBot } = require('./src/bot');
const { logErrorToGlobalLog } = require('./src/services/logService');

let activeBot = null;

process.on('unhandledRejection', (reason) => {
  console.error('[process] Unhandled promise rejection:', reason);
  if (activeBot?.client) {
    logErrorToGlobalLog({
      client: activeBot.client,
      error: reason instanceof Error ? reason : new Error(String(reason || 'Unhandled rejection')),
      context: 'unhandledRejection',
      source: 'process',
    }).catch(() => {});
  }
});

process.on('uncaughtException', (err) => {
  console.error('[process] Uncaught exception:', err);
  if (activeBot?.client) {
    logErrorToGlobalLog({
      client: activeBot.client,
      error: err,
      context: 'uncaughtException',
      source: 'process',
    }).catch(() => {});
  }
});

async function bootstrap() {
  const bot = createBot();
  activeBot = bot;

  if (process.stdin.isTTY) {
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      const text = String(chunk || '').trim();
      if (!text) return;

      const matches = [...text.matchAll(/\bgsk_[a-zA-Z0-9_-]{16,}\b/g)].map((m) => m[0]);
      if (matches.length === 0) return;

      for (const key of matches) {
        const res = bot.addGroqApiKey(key);
        if (res.ok) {
          const verb = res.added ? 'added' : 'already saved';
          console.log(`[groq key] ${verb}: ${res.masked} (total ${res.total})`);
        } else {
          console.log(`[groq key] rejected: ${res.error || 'invalid'}`);
        }
      }
    });

    process.stdin.resume();
  }

  await bot.start();
}

bootstrap().catch((err) => {
  console.error('Bot failed to start:', err);
  process.exitCode = 1;
});
