const WIDTH = 960;
const HEIGHT = 440;

const SERIES_COLORS = {
  joins: "#4c8dff",
  replies: "#7c5cff",
};

function isRendererAvailable() {
  try {
    require.resolve("@napi-rs/canvas");
    require.resolve("chart.js");
    return true;
  } catch {
    return false;
  }
}

function shortDay(day) {
  const parts = String(day || "").split("-");
  if (parts.length !== 3) return String(day || "");
  return `${parts[1]}/${parts[2]}`;
}

// Plain flat bar chart: solid bars, thin axes, no gradients or glow, so the
// image reads like a normal report instead of a generated graphic.
function renderBarChart({ kind, series, title, total, windowDays }) {
  const { createCanvas } = require("@napi-rs/canvas");
  const {
    Chart,
    BarController,
    BarElement,
    CategoryScale,
    LinearScale,
    Tooltip,
    Legend,
  } = require("chart.js");

  Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend);
  Chart.defaults.font.family = "Arial, Helvetica, sans-serif";
  Chart.defaults.font.size = 12;

  const canvas = createCanvas(WIDTH, HEIGHT);
  const values = (series || []).map((point) => Number(point.value) || 0);

  const chart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: (series || []).map((point) => shortDay(point.day)),
      datasets: [
        {
          label: title,
          data: values,
          backgroundColor: SERIES_COLORS[kind] || SERIES_COLORS.joins,
          borderWidth: 0,
          borderRadius: 0,
          maxBarThickness: 46,
        },
      ],
    },
    options: {
      responsive: false,
      animation: false,
      layout: { padding: { top: 8, right: 12, bottom: 4, left: 4 } },
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false },
        title: {
          display: true,
          text: `${title}  |  total ${total} over ${windowDays} days`,
          color: "#111111",
          font: { size: 17, weight: "normal" },
          padding: { bottom: 14 },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: "#cccccc" },
          ticks: {
            color: "#555555",
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 14,
          },
        },
        y: {
          beginAtZero: true,
          grid: { color: "#eeeeee" },
          border: { display: false },
          ticks: { color: "#555555", precision: 0, maxTicksLimit: 6 },
        },
      },
    },
  });

  const buffer = canvas.toBuffer("image/png");
  chart.destroy();
  return buffer;
}

module.exports = {
  isRendererAvailable,
  renderBarChart,
  WIDTH,
  HEIGHT,
};
