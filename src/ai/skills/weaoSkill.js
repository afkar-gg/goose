const { BaseSkill } = require('./baseSkill');
const { fetchAllExploits, buildExecutorTrackerSummary } = require('../../services/weaoService');

class WeaoSkill extends BaseSkill {
  constructor(deps = {}) {
    super({
      name: 'weao_executor_status',
      description: 'Check live Roblox executor status, detection state, update dates, and compatibility from WEAO.',
      parameters: {
        type: 'object',
        properties: {
          executor_name: {
            type: 'string',
            description: "Name of the executor to check (e.g. 'solara', 'wave', 'hydrogen', 'celery', or leave empty for overall tracker summary).",
          },
        },
      },
    });
    this.fetchAllExploitsFn = deps.fetchAllExploits || fetchAllExploits;
    this.buildExecutorTrackerSummaryFn = deps.buildExecutorTrackerSummary || buildExecutorTrackerSummary;
  }

  normalizeEntry(item = {}) {
    const updated = item.updated ?? item.updateStatus ?? item.active ?? false;
    const detected = item.detected ?? item.isDetected ?? false;
    const unc = Number.isFinite(Number(item.unc))
      ? Number(item.unc)
      : Number.isFinite(Number(item.uncPercentage))
        ? Number(item.uncPercentage)
        : null;
    const extype = String(item.extype || item.executorType || '').toLowerCase();
    return {
      ...item,
      updated: !!updated,
      detected: !!detected,
      unc,
      extype: extype || (item.platform === 'Windows' ? 'wexecutor' : ''),
      title: String(item.title || '').trim(),
      version: String(item.version || '').trim(),
      updatedDate: String(item.updatedDate || '').trim(),
      url: String(item.url || item.website || item.websitelink || '').trim(),
      platform: String(item.platform || item.device || 'Windows').trim(),
    };
  }

  formatRecommendationLine(item) {
    const row = this.normalizeEntry(item);
    const title = row.title || 'Unknown';
    const kind = row.extype === 'wexecutor'
      ? 'Windows internal'
      : row.extype === 'wexternal'
        ? 'Windows external'
        : row.platform || 'Windows';
    const status = row.updated ? 'active' : 'stale';
    const detection = row.detected ? 'detected' : 'not detected';
    const unc = Number.isFinite(row.unc) ? `UNC ${row.unc}%` : 'UNC n/a';
    const updated = row.updatedDate ? `updated ${row.updatedDate}` : 'updated n/a';
    const url = row.url ? `, ${row.url}` : '';
    return `${title} — ${kind}, ${status}, ${detection}, ${unc}, ${updated}${url}`;
  }

  scoreRecommendation(item) {
    const row = this.normalizeEntry(item);
    const updatedBoost = row.updated ? 40 : 0;
    const detectedBoost = row.detected ? 30 : 0;
    const mobileBoost = ['aexecutor', 'mexecutor', 'iexecutor'].includes(row.extype) ? 18 : 0;
    const internalBoost = row.extype === 'wexecutor' ? 25 : row.extype === 'wexternal' ? 10 : 0;
    const uncBoost = Number.isFinite(row.unc) ? Number(row.unc) : 0;
    return updatedBoost + detectedBoost + mobileBoost + internalBoost + uncBoost;
  }

  async execute(args = {}) {
    const rawQuery = String(args.executor_name || '').trim();
    const query = rawQuery.toLowerCase();

    try {
      const exploits = await this.fetchAllExploitsFn();
      if (!Array.isArray(exploits) || exploits.length === 0) {
        return 'WEAO returned no active executor rows currently.';
      }

      const normalized = exploits.map((entry) => this.normalizeEntry(entry));

      if (!query) {
        return this.buildExecutorTrackerSummaryFn(normalized, '', { maxRows: 6 });
      }

      const wantsRecommendation = /(recommend|best|top|good|popular|pick|suggest|which.*executor|windows internal|windows external|mobile|android|ios)/i.test(rawQuery);
      if (wantsRecommendation) {
        const preferredPlatform = /ios/i.test(rawQuery)
          ? 'ios'
          : /android/i.test(rawQuery)
            ? 'android'
            : /mobile/i.test(rawQuery)
              ? 'mobile'
              : /windows internal|internal/i.test(rawQuery)
                ? 'wexecutor'
                : /windows external|external/i.test(rawQuery)
                  ? 'wexternal'
                  : null;

        let filtered = normalized.filter((row) => {
          const extype = String(row.extype || '').toLowerCase();
          const platformText = String(row.platform || '').toLowerCase();
          const isWindowsInternal = extype === 'wexecutor';
          const isWindowsExternal = extype === 'wexternal';
          const isAndroidLike = ['aexecutor'].includes(extype) || /android/.test(platformText) || /android/.test(extype);
          const isIosLike = ['iexecutor'].includes(extype) || /ios/.test(platformText) || /ios/.test(extype);
          const isMobileLike = isAndroidLike || isIosLike || /mobile/.test(platformText) || /mobile/.test(extype);
          const isActive = !!row.updated;
          const isDetected = !!row.detected;

          if (preferredPlatform === 'android') {
            return isActive && isDetected && isAndroidLike;
          }

          if (preferredPlatform === 'ios') {
            return isActive && isDetected && isIosLike;
          }

          if (preferredPlatform === 'mobile') {
            return isActive && isDetected && isMobileLike;
          }

          if (preferredPlatform === 'wexecutor') {
            return isActive && isDetected && isWindowsInternal;
          }

          if (preferredPlatform === 'wexternal') {
            return isActive && isDetected && isWindowsExternal;
          }

          return isActive && isDetected && (isWindowsInternal || isWindowsExternal || isMobileLike);
        });

        if ((preferredPlatform === 'android' || preferredPlatform === 'ios' || preferredPlatform === 'mobile') && filtered.length === 0) {
          const platformName = preferredPlatform === 'android' ? 'Android' : preferredPlatform === 'ios' ? 'iOS' : 'Android or iOS';
          return `I don't see any live ${platformName} executor rows on WEAO right now. If you want, I can recommend the strongest active Windows internal executors instead.`;
        }

        if (preferredPlatform === 'mobile' && filtered.length === 0) {
          return 'I don\'t see any live Android or iOS executor rows on WEAO right now. If you want, I can suggest the strongest active Android or iOS picks once the tracker has them.';
        }

        if (filtered.length === 0) {
          filtered = normalized.filter((row) => !!row.updated && !!row.detected);
        }

        if (filtered.length === 0) {
          filtered = normalized;
        }

        const ranked = filtered
          .map((row) => ({
            row,
            score: this.scoreRecommendation(row),
            updatedMs: Date.parse(row.updatedDate || '1970-01-01'),
          }))
          .sort((a, b) => b.score - a.score || (Number(b.row.unc ?? 0) - Number(a.row.unc ?? 0)) || (Number(b.updatedMs || 0) - Number(a.updatedMs || 0)) || (String(a.row.title || '').localeCompare(String(b.row.title || ''))))
          .map((entry) => entry.row)
          .slice(0, 3);

        if (ranked.length === 0) {
          return `No live executor recommendations matched "${rawQuery}" right now. Try asking for a specific executor or a broader status overview.`;
        }

        const intro = /ios/i.test(rawQuery)
          ? 'Best current iOS picks:'
          : /android/i.test(rawQuery)
            ? 'Best current Android picks:'
            : /mobile/i.test(rawQuery)
              ? 'Best current mobile picks:'
              : 'Best current picks:';

        return `${intro}\n${ranked.map((entry, index) => `${index + 1}. ${this.formatRecommendationLine(entry)}`).join('\n')}`;
      }

      const matched = normalized.filter((row) => {
        const title = String(row.title || '').toLowerCase();
        return title.includes(query) || query.includes(title);
      });

      if (matched.length === 0) {
        return `No executor matching "${rawQuery}" was found on WEAO. Available summary: ${this.buildExecutorTrackerSummaryFn(normalized, '', { maxRows: 4 })}`;
      }

      const summaries = matched.slice(0, 3).map((item) => {
        const row = this.normalizeEntry(item);
        const title = row.title || 'Unknown';
        const status = row.updated ? 'Updated' : 'Outdated';
        const priceText = row.free ? 'Free' : (row.price || 'Paid');
        const unc = Number.isFinite(row.unc) ? `${row.unc}% UNC` : 'UNC n/a';
        const version = row.version ? `v${row.version}` : '';
        const updated = row.updatedDate ? `updated ${row.updatedDate}` : '';
        const parts = [status, version, priceText, unc, updated].filter(Boolean);
        return `${title}: ${parts.join(', ')}`;
      });

      return summaries.join('\n');
    } catch (err) {
      return `Failed to fetch WEAO executor status: ${err.message || err}`;
    }
  }
}

module.exports = {
  WeaoSkill,
};
