const { isCreatorBypassUser } = require('../utils/creatorBypass');

/**
 * Handles developer prefix update and reload commands.
 * Commands: !botupdate / !gitpull / !pull (git pull + hot reload), !reload (local hot reload only)
 */
async function handleUpdateCommand({
  message,
  command,
  args = [],
  CREATOR_USER_ID,
  autoUpdateService,
  safeReply,
  allowedMentionsSafe,
} = {}) {
  const userId = message?.author?.id;
  const isCreator = isCreatorBypassUser(userId, CREATOR_USER_ID);

  if (!isCreator) {
    if (safeReply) {
      await safeReply(message, {
        content: 'Unauthorized: only the bot creator can run update commands.',
        allowedMentions: allowedMentionsSafe ? allowedMentionsSafe() : { parse: [] },
      });
    }
    return true;
  }

  const isPull = command === 'botupdate' || command === 'gitpull' || command === 'pull' || command === 'bu' || command === 'update';
  const initialContent = isPull
    ? 'Updating bot... [1/2] Fetching changes from git repository...'
    : 'Reloading bot... Purging module cache and re-initializing subsystems...';

  let statusMsg = null;
  if (safeReply) {
    statusMsg = await safeReply(message, {
      content: initialContent,
      allowedMentions: allowedMentionsSafe ? allowedMentionsSafe() : { parse: [] },
    });
  }

  async function updateProgress(stage) {
    if (!statusMsg || typeof statusMsg.edit !== 'function') return;
    let content = '';
    if (stage === 'pulling') {
      content = 'Updating bot... [1/2] Fetching changes from git repository...';
    } else if (stage === 'reloading') {
      content = isPull
        ? 'Updating bot... [2/2] Reloading modules and re-initializing subsystems...'
        : 'Reloading bot... Re-initializing subsystems...';
    }
    if (content) {
      await statusMsg.edit({
        content,
        allowedMentions: allowedMentionsSafe ? allowedMentionsSafe() : { parse: [] },
      }).catch(() => null);
    }
  }

  const result = await autoUpdateService.updateAndReload({
    pull: isPull,
    onProgress: updateProgress,
  });

  let replyText = '';
  if (result.success) {
    const lines = [];
    if (isPull) {
      lines.push('**Bot Update Completed**', '');
      lines.push('**Repository Status:**');
      if (result.pullResult?.updated) {
        lines.push('• Status: Updated');
        if (result.pullResult?.latestCommit) {
          lines.push(`• Latest Commit: \`${result.pullResult.latestCommit}\``);
        }
        if (result.pullResult?.changedSummary) {
          lines.push(`• Changes: \`${result.pullResult.changedSummary}\``);
        }
      } else {
        lines.push('• Status: Already up to date');
        if (result.pullResult?.latestCommit) {
          lines.push(`• Current Commit: \`${result.pullResult.latestCommit}\``);
        }
      }
      lines.push('');
      lines.push('**Hot Reload Status:**');
      lines.push(`• Modules Reloaded: \`${result.reloadResult?.purgedCount ?? 0} modules\``);
      lines.push('• Subsystems: Re-initialized');
      if (Number.isFinite(result.durationMs)) {
        lines.push(`• Execution Time: \`${result.durationMs}ms\``);
      }
    } else {
      lines.push('**Hot Reload Completed**', '');
      lines.push('**Hot Reload Status:**');
      lines.push(`• Modules Reloaded: \`${result.reloadResult?.purgedCount ?? 0} modules\``);
      lines.push('• Subsystems: Re-initialized');
      if (Number.isFinite(result.durationMs)) {
        lines.push(`• Execution Time: \`${result.durationMs}ms\``);
      }
    }
    replyText = lines.join('\n');
  } else {
    const stageLabel = result.stage === 'git_pull' ? 'Git Pull' : 'Module Reload';
    const lines = [
      '**Bot Update Failed**',
      '',
      `**Failure Stage:** ${stageLabel}`,
      `**Error Details:**`,
      '```',
      String(result.message || 'Unknown error').trim().slice(0, 1500),
      '```',
    ];
    if (Number.isFinite(result.durationMs)) {
      lines.push(`• Execution Time: \`${result.durationMs}ms\``);
    }
    replyText = lines.join('\n');
  }

  if (statusMsg && typeof statusMsg.edit === 'function') {
    await statusMsg.edit({
      content: replyText,
      allowedMentions: allowedMentionsSafe ? allowedMentionsSafe() : { parse: [] },
    }).catch(() => null);
  } else if (safeReply) {
    await safeReply(message, {
      content: replyText,
      allowedMentions: allowedMentionsSafe ? allowedMentionsSafe() : { parse: [] },
    });
  }

  return true;
}

module.exports = {
  handleUpdateCommand,
};
