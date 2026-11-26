/**
 * js/pdd-chart.js
 *
 * PDD-vs-depth chart built on Chart.js 4.x (local UMD build in vendor/,
 * loaded by index.html as the global `Chart`).
 *
 * Rules:
 * - Only the real points of each dataset are drawn, joined by straight lines
 *   (this matches the linear interpolation in js/interpolation.js).
 *   No curve is invented where there is no data.
 * - Colours are read from CSS variables on :root, so css/tokens.css stays
 *   the single source of colours.
 * - No user-facing text lives here: axis titles and similar strings are
 *   passed in by the caller (translated through js/i18n.js).
 */

const COLOR_VARS = {
  series: ['--chart-1', '--chart-2', '--chart-3', '--chart-4'],
  grid: '--chart-grid',
  rangeFill: '--chart-range-fill',
  text: '--color-text',
  muted: '--color-text-muted',
  marker: '--color-primary-deep',
  surface: '--color-surface',
  font: '--font-sans',
};

/** Read the chart colours and font from :root. */
export function readChartColors() {
  const style = getComputedStyle(document.documentElement);
  const read = (name) => {
    const value = style.getPropertyValue(name).trim();
    if (value === '') console.warn(`pdd-chart: CSS variable ${name} is empty`);
    return value;
  };
  return {
    series: COLOR_VARS.series.map(read),
    grid: read(COLOR_VARS.grid),
    rangeFill: read(COLOR_VARS.rangeFill),
    text: read(COLOR_VARS.text),
    muted: read(COLOR_VARS.muted),
    marker: read(COLOR_VARS.marker),
    surface: read(COLOR_VARS.surface),
    font: read(COLOR_VARS.font),
  };
}

/**
 * Draws the chest-thickness band behind the curves, and the chosen-depth
 * marker (dashed vertical line plus a dot on the curve) above them.
 * Its state lives in chart.options.plugins.pddOverlay.
 */
const overlayPlugin = {
  id: 'pddOverlay',

  beforeDatasetsDraw(chart, _args, opts) {
    if (!opts || !opts.range) return;
    const { ctx, chartArea, scales } = chart;
    const left = Math.max(scales.x.getPixelForValue(opts.range.min), chartArea.left);
    const right = Math.min(scales.x.getPixelForValue(opts.range.max), chartArea.right);
    if (right <= left) return;
    ctx.save();
    ctx.fillStyle = opts.colors.rangeFill;
    ctx.fillRect(left, chartArea.top, right - left, chartArea.height);
    ctx.restore();
  },

  afterDatasetsDraw(chart, _args, opts) {
    if (!opts || !opts.marker) return;
    const { ctx, chartArea, scales } = chart;
    const { depth, pdd } = opts.marker;
    const px = scales.x.getPixelForValue(depth);
    if (px < chartArea.left || px > chartArea.right) return;

    ctx.save();
    ctx.strokeStyle = opts.colors.marker;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(px, chartArea.top);
    ctx.lineTo(px, chartArea.bottom);
    ctx.stroke();

    if (typeof pdd === 'number' && Number.isFinite(pdd)) {
      const py = scales.y.getPixelForValue(pdd);
      ctx.setLineDash([]);
      ctx.fillStyle = opts.colors.marker;
      ctx.strokeStyle = opts.colors.surface;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Value label beside the dot, on the side that has room.
      const label = pdd.toFixed(2) + '%';
      ctx.font = '500 13px ' + opts.colors.font;
      ctx.textBaseline = 'middle';
      const padX = 6;
      const boxW = ctx.measureText(label).width + padX * 2;
      const boxH = 22;
      const onLeft = px > (chartArea.left + chartArea.right) / 2;
      let bx = onLeft ? px - 12 - boxW : px + 12;
      bx = Math.max(chartArea.left, Math.min(bx, chartArea.right - boxW));
      const by = Math.max(chartArea.top, Math.min(py - boxH / 2, chartArea.bottom - boxH));
      ctx.fillStyle = opts.colors.surface;
      ctx.strokeStyle = opts.colors.marker;
      ctx.lineWidth = 1;
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeRect(bx, by, boxW, boxH);
      ctx.fillStyle = opts.colors.marker;
      ctx.textAlign = 'left';
      ctx.fillText(label, bx + padX, by + boxH / 2);
    }
    ctx.restore();
  },
};

/**
 * Create a PDD chart on a canvas.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {{ labels: { xAxis: string, yAxis: string } }} options
 *        labels come from i18n (e.g. "Depth (cm)" and "PDD (%)").
 * @returns {{ update: Function, destroy: Function }}
 */
export function createPddChart(canvas, { labels }) {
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

  const chart = new ChartJS(canvas, {
    type: 'scatter',
    data: { datasets: [] },
    options: {
      locale: 'en', // Latin digits for scientific numbers
      responsive: true,
      maintainAspectRatio: false, // height comes from .chart-box
      animation: reduceMotion ? false : { duration: 200 },
      interaction: { mode: 'nearest', intersect: false },
      scales: {
        x: {
          type: 'linear',
          min: 0,
          max: 10,
          title: { ...titleStyle, text: labels.xAxis },
          grid: { color: colors.grid },
          ticks: tickStyle,
        },
        y: {
          type: 'linear',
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
            title: (items) => `${items[0].parsed.x} cm`,
            label: (item) => `${item.dataset.label}: ${item.parsed.y.toFixed(2)} %`,
          },
        },
        pddOverlay: { range: null, marker: null, colors },
      },
    },
    plugins: [overlayPlugin],
  });

  return {
    /**
     * @param {{
     *   datasets: Array<{ name: string, status?: string,
     *                     points: Array<{ depth_cm: number, pdd_percent: number }> }>,
     *   range?: { min: number, max: number } | null,
     *   marker?: { depth: number, pdd?: number } | null,
     * }} state
     *   `datasets` are the objects produced by js/data.js. `range` is the
     *   chest-thickness band (null for the adult category). `marker` is the
     *   chosen depth and, if known, its computed PDD.
     */
    update({ datasets, range = null, marker = null }) {
      chart.data.datasets = datasets.map((dataset, i) => {
        const color = colors.series[i % colors.series.length];
        return {
          label: dataset.name,
          data: dataset.points.map((p) => ({ x: p.depth_cm, y: p.pdd_percent })),
          showLine: true,
          tension: 0, // straight lines: same as linear interpolation
          borderColor: color,
          backgroundColor: color,
          borderWidth: 2,
          borderDash: dataset.status === 'experimental' ? [6, 4] : [],
          pointRadius: dataset.points.length > 30 ? 2 : 4,
          pointHoverRadius: 6,
        };
      });

      // The depth axis covers the data, the chest band and the chosen depth.
      let maxX = 1;
      for (const dataset of datasets) {
        const last = dataset.points[dataset.points.length - 1];
        maxX = Math.max(maxX, last.depth_cm);
      }
      if (range) maxX = Math.max(maxX, range.max);
      if (marker) maxX = Math.max(maxX, marker.depth);
      chart.options.scales.x.max = Math.ceil(maxX);

      chart.options.plugins.pddOverlay.range = range;
      chart.options.plugins.pddOverlay.marker = marker;
      chart.update();
    },

    destroy() {
      chart.destroy();
    },
  };
}

// end of pdd-chart.js