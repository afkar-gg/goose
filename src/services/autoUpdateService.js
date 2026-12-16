const { exec } = require('child_process');
const path = require('path');

/**
 * Execute a shell command wrapped in a Promise.
 */
function runShellCommand(command, options = {}) {
  return new Promise((resolve, reject) => {
    exec(command, { timeout: 60000, ...options }, (error, stdout, stderr) => {
      if (error) {
        return reject({ error, stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

/**
 * Performs a git pull in the project root and collects repository metadata.
 */
async function performGitPull(projectRoot = path.resolve(__dirname, '../..')) {
  try {
    const { stdout, stderr } = await runShellCommand('git pull', { cwd: projectRoot });
    const output = (stdout + '\n' + stderr).trim();
    const isAlreadyUpToDate = /Already up to date/i.test(output);

    let latestCommit = '';
    let changedSummary = '';

    try {
      const commitRes = await runShellCommand('git log -1 --pretty=format:"%h - %s (%an)"', { cwd: projectRoot });
      latestCommit = commitRes.stdout.trim();
    } catch {
      // Ignore git log retrieval failure
    }

    if (!isAlreadyUpToDate) {
      // Look for standard git pull change summary e.g. "3 files changed, 20 insertions(+), 5 deletions(-)"
      const match = output.match(/(\d+\s+files?\s+changed[^\n\r]*)/i);
      if (match) {
        changedSummary = match[1].trim();
      } else {
        try {
          const diffRes = await runShellCommand('git diff --stat HEAD@{1} HEAD', { cwd: projectRoot });
          const diffLines = diffRes.stdout.trim().split('\n');
          const lastLine = diffLines[diffLines.length - 1];
          if (lastLine && /changed/i.test(lastLine)) {
            changedSummary = lastLine.trim();
          }
        } catch {
          // Ignore diff stat failure
        }
      }
    }

    return {
      success: true,
      updated: !isAlreadyUpToDate,
      rawOutput: output,
      latestCommit,
      changedSummary,
    };
  } catch (err) {
    return {
      success: false,
      updated: false,
      error: err.error?.message || err.stderr || String(err),
      rawOutput: err.stdout || '',
      latestCommit: '',
      changedSummary: '',
    };
  }
}

/**
 * Invalidate require.cache for all modules inside the project src/ directory.
 */
function purgeProjectModuleCache(srcDirPath = path.resolve(__dirname, '..')) {
  const normalizedSrc = path.normalize(srcDirPath);
  const purged = [];

  for (const modulePath of Object.keys(require.cache)) {
    const normalized = path.normalize(modulePath);
    if (normalized.startsWith(normalizedSrc)) {
      delete require.cache[modulePath];
      purged.push(normalized);
    }
  }

  return purged;
}

/**
 * Creates the AutoUpdateService instance.
 */
function createAutoUpdateService({
  projectRoot = path.resolve(__dirname, '../..'),
  srcDir = path.resolve(__dirname, '..'),
  onReload,
  logger = console,
} = {}) {
  let isUpdating = false;

  async function reloadModules() {
    logger.log('[auto-updater] Purging src/ module cache...');
    const purged = purgeProjectModuleCache(srcDir);
    logger.log(`[auto-updater] Purged ${purged.length} cached modules.`);

    if (typeof onReload === 'function') {
      logger.log('[auto-updater] Triggering bot subsystem reload...');
      await onReload();
      logger.log('[auto-updater] Bot subsystems successfully reloaded.');
    }

    return { success: true, purgedCount: purged.length };
  }

  async function updateAndReload({ pull = true, onProgress = () => {} } = {}) {
    if (isUpdating) {
      return { success: false, message: 'An update or reload is already in progress.' };
    }

    isUpdating = true;
    const startTime = Date.now();

    try {
      let pullResult = null;
      if (pull) {
        logger.log('[auto-updater] Executing git pull...');
        if (typeof onProgress === 'function') {
          try { await onProgress('pulling'); } catch {}
        }
        pullResult = await performGitPull(projectRoot);
        if (!pullResult.success) {
          return {
            success: false,
            stage: 'git_pull',
            message: `Git pull failed: ${pullResult.error}`,
            pullResult,
            durationMs: Date.now() - startTime,
          };
        }
      }

      if (typeof onProgress === 'function') {
        try { await onProgress('reloading'); } catch {}
      }

      const reloadResult = await reloadModules();
      const durationMs = Date.now() - startTime;

      return {
        success: true,
        pullResult,
        reloadResult,
        durationMs,
        message: pull
          ? (pullResult.updated ? `Updated successfully: ${pullResult.latestCommit}` : 'Already up to date. Modules reloaded.')
          : 'Modules reloaded from local disk.',
      };
    } catch (err) {
      logger.error('[auto-updater] Update/reload failed:', err);
      return {
        success: false,
        stage: 'reload',
        message: `Reload failed: ${err.message || err}`,
        error: err,
        durationMs: Date.now() - startTime,
      };
    } finally {
      isUpdating = false;
    }
  }

  return {
    performGitPull,
    purgeProjectModuleCache,
    reloadModules,
    updateAndReload,
    isUpdating: () => isUpdating,
  };
}

module.exports = {
  createAutoUpdateService,
  performGitPull,
  purgeProjectModuleCache,
  runShellCommand,
};
