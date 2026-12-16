const { getDailySeries, getAllTimeTotal, DEFAULT_WINDOW_DAYS } = require("../services/graphStatsService");
const { isRendererAvailable, renderBarChart } = require("../utils/graphRenderer");

const GRAPH_JOIN_COLOR = 0x4c8dff;
const GRAPH_REPLY_COLOR = 0x7c5cff;

function buildGraphEmbed({ kind, stats }) {
  const isReplies = kind === "replies";
  const peak = stats.peak?.value || 0;
  const allTime = getAllTimeTotal(kind);

  return [
    {
      color: isReplies ? GRAPH_REPLY_COLOR : GRAPH_JOIN_COLOR,
      title: isReplies ? "Successful replies per day" : "Servers joined per day",
      description: [
        isReplies
          ? "Counted when goose actually sends a reply in a server."
          : "Counted the first time goose is welcomed into a server.",
        "",
        `Last ${stats.windowDays} days: **${stats.total}**`,
        `Best day: **${peak}**`,
        `All time tracked: **${allTime}**`,
      ].join("\n"),
      footer: { text: "creator only analytics" },
    },
  ];
}

function buildGraphTextFallback({ kind, stats }) {
  const isReplies = kind === "replies";
  const lines = stats.series.map((point) => `${point.day}: ${point.value}`);
  return [
    isReplies ? "Successful replies per day" : "Servers joined per day",
    ...lines,
    `total: ${stats.total} over ${stats.windowDays} days`,
  ].join("\n");
}

function buildGraphAttachment({ kind, stats, days = DEFAULT_WINDOW_DAYS }) {
  const isReplies = kind === "replies";
  const title = isReplies ? "Successful replies per day" : "Servers joined per day";

  return {
    file: {
      attachment: renderBarChart({
        kind,
        series: stats.series,
        title,
        total: stats.total,
        windowDays: stats.windowDays,
      }),
      name: isReplies ? "goose-replies.png" : "goose-joins.png",
      description: `${title}, last ${stats.windowDays} days`,
    },
    embeds: buildGraphEmbed({ kind, stats }),
  };
}

function describeError(err) {
  if (!err) return "unknown error";
  const raw = err.rawError ? JSON.stringify(err.rawError) : "";
  return `${err.message || err}${raw ? ` ${raw}` : ""}`;
}

async function handleGraphSlash({ interaction, days = DEFAULT_WINDOW_DAYS }) {
  const kind = interaction.options?.getString?.("kind") === "replies" ? "replies" : "joins";
  const requestedDays = interaction.options?.getInteger?.("days");
  const windowDays = Number.isFinite(requestedDays) && requestedDays > 0 ? requestedDays : days;
  const stats = getDailySeries(kind, windowDays);
  const textFallback = `\`\`\`\n${buildGraphTextFallback({ kind, stats })}\n\`\`\``;

  if (!isRendererAvailable()) {
    const sent = await interaction
      .reply({ content: `I could not render the chart image here.\n\n${textFallback}` })
      .then(() => true)
      .catch((err) => {
        console.error(`[graph] text fallback reply failed: ${describeError(err)}`);
        return false;
      });
    return { kind, stats, rendered: false, sent };
  }

  let payload = null;
  try {
    payload = buildGraphAttachment({ kind, stats, days: windowDays });
  } catch (err) {
    console.error(`[graph] render failed: ${describeError(err)}`);
  }

  if (payload) {
    const sent = await interaction
      .reply({
        content: "",
        embeds: payload.embeds,
        files: [payload.file],
      })
      .then(() => true)
      .catch((err) => {
        console.error(`[graph] chart reply failed: ${describeError(err)}`);
        return false;
      });

    if (sent) return { kind, stats, rendered: true, sent: true };
  }

  // Never leave the interaction unanswered, that shows up as "did not respond".
  const sent = await interaction
    .reply({ content: `Chart could not be drawn here.\n\n${textFallback}` })
    .then(() => true)
    .catch((err) => {
      console.error(`[graph] embed-free fallback reply failed: ${describeError(err)}`);
      return false;
    });

  if (!sent) {
    await interaction
      .followUp({ content: "I could not answer that interaction at all, check the bot logs." })
      .catch((err) => console.error(`[graph] followUp failed: ${describeError(err)}`));
  }

  return { kind, stats, rendered: false, sent };
}

module.exports = {
  handleGraphSlash,
  buildGraphEmbed,
  buildGraphAttachment,
  buildGraphTextFallback,
  GRAPH_JOIN_COLOR,
  GRAPH_REPLY_COLOR,
};
