/**
 * js/dispersed-chart.js
 *
 * Bar chart of the dispersed-dose ratio by phantom age (Chart.js 4.x, the
 * global `Chart` loaded from vendor/chart.umd.js).
 *
 * Rules:
 * - Bars, not a line: there is no interpolation between phantom ages.
 * - Only the points passed in are drawn. Missing ages are not filled.
 * - Colours come from CSS variables on :root (via readChartColors).
 * - No user-facing text lives here: axis titles, age labels and status
 *   labels are passed in by the caller (translated through js/i18n.js).
 */

import { readChartColors } from './pdd-chart.js';

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ labels: { xAxis: string, yAxis: string } }} options
 * @returns {{ update: Function, destroy: Function }}
 */
export function createDispersedChart(canvas, { labels }) {
  const ChartJS = globalThis.Chart;
  if (!ChartJS) {
    throw new Error('Chart.js is not loaded (vendor/chart.umd.js).');
  }

  const colors = readChartColors();
  const reduceMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const isRtl = document.documentElement.dir === 'rtl';

  const tickStyle = { color: colors.muted, font: { family: colors.font, size: 12 } };
  const titleStyle = {
    display: true,
    color: colors.text,
    font: { family: colors.font, size: 13, weight: '500' },
  };

  // documented -> series 1; computed / read from a graph -> series 3.
  const barColor = (status) =>
    status === 'documented' ? colors.series[0] : colors.series[2];

  const chart = new ChartJS(canvas, {
    type: 'bar',
    data: { labels: [], datasets: [{ data: [] }] },
    options: {
      locale: 'en', // Latin digits for scientific numbers
      responsive: true,
      maintainAspectRatio: false, // height comes from .chart-box
      animation: reduceMotion ? false : { duration: 200 },
      scales: {
        x: {
          title: { ...titleStyle, text: labels.xAxis },
          grid: { display: false },
          ticks: tickStyle,
        },
        y: {
          min: 0,
          max: 100,
          title: { ...titleStyle, text: labels.yAxis },
          grid: { color: colors.grid },
          ticks: { ...tickStyle, stepSize: 20 },
        },
      },
      plugins: {
        legend: { display: false }, // the legend is HTML (.chart-legend) under the chart
        tooltip: {
          rtl: isRtl,
          titleFont: { family: colors.font },
          bodyFont: { family: colors.font },
          callbacks: {
            label: (item) => {
              const status = item.dataset.statusLabels?.[item.dataIndex] ?? '';
              const value = `${item.parsed.y.toFixed(2)} %`;
              return status === '' ? value : `${value} (${status})`;
            },
          },
        },
      },
    },
  });

  return {
    /**
     * @param {{
     *   points: Array<{ label: string, value: number,
     *                   status: string, statusLabel: string }>
     * }} state
     *   One entry per phantom age, in display order. `label` is the
     *   translated age, `status` is the data.js status
     *   (documented / computed / read_from_graph ...), `statusLabel` is
     *   its translated name for the tooltip.
     */
    update({ points }) {
      chart.data.labels = points.map((p) => p.label);
      chart.data.datasets = [
        {
          data: points.map((p) => p.value),
          backgroundColor: points.map((p) => barColor(p.status)),
          borderRadius: 4,
          maxBarThickness: 56,
          statusLabels: points.map((p) => p.statusLabel),
        },
      ];
      chart.update();
    },

    destroy() {
      chart.destroy();
    },
  };
}

// end of dispersed-chart.js