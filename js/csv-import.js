// js/csv-import.js: parse a user CSV into a PDD dataset (browser memory only).
import { LinearInterpolator } from './interpolation.js';

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;

function fail(code) {
  return { ok: false, code };
}

function clean(cell) {
  return cell.trim().replace(/^"|"$/g, '').trim();
}

/** Parse CSV text with columns depth_cm and pdd_percent. Returns { ok, points } or { ok: false, code }. */
export function parsePddCsv(text) {
  if (typeof text !== 'string') return fail('csv_failed');
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\n|\r/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return fail('csv_failed');

  const delimiter = lines[0].includes(';') ? ';' : ',';
  const header = lines[0].split(delimiter).map((cell) => clean(cell).toLowerCase());
  const depthIndex = header.indexOf('depth_cm');
  const pddIndex = header.indexOf('pdd_percent');
  if (depthIndex < 0 || pddIndex < 0) return fail('csv_failed');

  const points = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(delimiter);
    if (cells.length <= Math.max(depthIndex, pddIndex)) return fail('csv_failed');
    const raw = [cells[depthIndex], cells[pddIndex]].map((cell) => {
      const value = clean(cell);
      return delimiter === ';' ? value.replace(',', '.') : value;
    });
    if (!raw.every((value) => NUMBER.test(value))) return fail('csv_not_numeric');
    points.push({ depth_cm: Number(raw[0]), pdd_percent: Number(raw[1]) });
  }

  if (points.length < 2) return fail('csv_min_points');
  if (points.some((pt) => pt.depth_cm < 0 || pt.pdd_percent < 0 || pt.pdd_percent > 100)) {
    return fail('csv_range');
  }
  points.sort((a, b) => a.depth_cm - b.depth_cm);
  for (let i = 1; i < points.length; i++) {
    if (points[i].depth_cm === points[i - 1].depth_cm) return fail('csv_duplicate');
  }
  return { ok: true, points };
}

/** Build a dataset object the app can use like a loaded one. Always experimental. */
export function buildImportedDataset(points, fileName, id) {
  return {
    id,
    name: fileName,
    type: 'pdd',
    radiation_type: 'unknown',
    energy_mv: null,
    field_size_cm: null,
    ssd_cm: null,
    device: null,
    institution: null,
    status: 'experimental',
    reference_id: 'CSV',
    notes: '',
    imported: true,
    points: points.map((pt) => ({
      depth_cm: pt.depth_cm,
      pdd_percent: pt.pdd_percent,
      acquisition: 'table',
      status: 'experimental',
    })),
    interpolator: new LinearInterpolator(points.map((pt) => [pt.depth_cm, pt.pdd_percent])),
    reference: { id: 'CSV', citation: fileName, verification: { status: 'needs_check' } },
  };
}

// end of csv-import.js
