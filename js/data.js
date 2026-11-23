/**
 * js/data.js
 *
 * Loads and validates the project's JSON data files in the browser:
 *   data/datasets/index.json   (list of dataset ids)
 *   data/datasets/<id>.json    (one PDD dataset each)
 *   data/dispersed/index.json  (list of dispersed-ratio set ids, optional)
 *   data/dispersed/<id>.json   (one dispersed-ratio set each)
 *   data/references.json
 *   data/anthropometry.json
 *
 * Rules:
 * - A broken dataset is rejected with a clear error; it is never "repaired"
 *   and no number is guessed.
 * - Errors and warnings are returned as stable codes plus params, so the UI
 *   can translate them with js/i18n.js. No user-facing text lives here.
 * - Interpolation is done by LinearInterpolator (js/interpolation.js).
 *   There is no extrapolation: out-of-range depths return an error.
 * - Dispersed-ratio sets (dose to a non-target organ as a percentage of the
 *   target dose) are never mixed with PDD datasets and are never interpolated.
 *   Phantom ages are the source studies' point ages, not the app's age
 *   categories.
 */

import { LinearInterpolator } from './interpolation.js';

export const AGE_IDS = ['under-1', '1-5', '5-10', '10-15', 'adult'];

// Phantom ages as published in the source studies (point ages, in display
// order). Deliberately separate from AGE_IDS: they are not mapped to the
// app's age categories.
export const PHANTOM_AGES = ['newborn', '1', '5', '10', '15', 'adult'];

const ACQUISITION = new Set(['text', 'table', 'text_or_table', 'graph', 'computed']);
const POINT_STATUS = new Set(['documented', 'read_from_graph', 'computed', 'experimental']);
const VERIFICATION = new Set([
  'read_fully',
  'excerpt_only',
  'needs_check',
  'unconfirmed',
  'not_found',
  'secondary_only',
]);
const REJECTED_REFERENCE = new Set(['unconfirmed', 'not_found']);
const CAUTION_REFERENCE = new Set(['needs_check', 'excerpt_only', 'secondary_only']);
const SAFE_ID = /^[a-z0-9-]+$/;
const FEW_POINTS = 4;

/** Error with a stable machine-readable code and params for the UI. */
export class DataError extends Error {
  constructor(code, params = {}) {
    super(`${code}: ${JSON.stringify(params)}`);
    this.name = 'DataError';
    this.code = code;
    this.params = params;
  }
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isString = (v) => typeof v === 'string' && v.trim() !== '';

/* ------------------------------------------------------------------ */
/* Validation (pure functions, testable in Node)                       */
/* ------------------------------------------------------------------ */

/** @returns {string[]} dataset ids */
export function validateIndex(raw) {
  if (!isObject(raw) || !Array.isArray(raw.datasets)) {
    throw new DataError('index_invalid', { detail: 'datasets must be an array' });
  }
  const seen = new Set();
  for (const id of raw.datasets) {
    if (typeof id !== 'string' || !SAFE_ID.test(id)) {
      throw new DataError('index_bad_id', { id: String(id) });
    }
    if (seen.has(id)) {
      throw new DataError('index_duplicate', { id });
    }
    seen.add(id);
  }
  return [...raw.datasets];
}

/** @returns {object[]} references */
export function validateReferences(raw) {
  const fail = (detail) => {
    throw new DataError('references_invalid', { detail });
  };
  if (!isObject(raw) || !Array.isArray(raw.references)) {
    fail('references must be an array');
  }
  const seen = new Set();
  raw.references.forEach((ref, i) => {
    if (!isObject(ref)) fail(`reference #${i} is not an object`);
    if (!isString(ref.id)) fail(`reference #${i} has no id`);
    if (seen.has(ref.id)) fail(`duplicate reference id "${ref.id}"`);
    seen.add(ref.id);
    if (!isString(ref.citation)) fail(`reference "${ref.id}" has no citation`);
    if (!isObject(ref.verification) || !VERIFICATION.has(ref.verification.status)) {
      fail(`reference "${ref.id}" has an unknown verification status`);
    }
  });
  return raw.references;
}

/** @returns {object} the dataset object itself, once it passes all checks */
export function validateDataset(raw, expectedId) {
  const fail = (detail) => {
    throw new DataError('dataset_invalid', { id: expectedId, detail });
  };
  if (!isObject(raw)) fail('not an object');
  for (const key of ['id', 'name', 'type', 'reference_id']) {
    if (!isString(raw[key])) fail(`missing "${key}"`);
  }
  if (raw.id !== expectedId) fail(`id "${raw.id}" does not match the file name`);
  if (raw.type !== 'pdd') fail(`unsupported type "${raw.type}"`);
  if (!Array.isArray(raw.points) || raw.points.length < 2) {
    fail('at least two points are required');
  }
  raw.points.forEach((p, i) => {
    if (!isObject(p)) fail(`point #${i} is not an object`);
    if (!isNumber(p.depth_cm) || p.depth_cm < 0) {
      fail(`point #${i}: depth_cm must be a number >= 0`);
    }
    if (!isNumber(p.pdd_percent) || p.pdd_percent < 0 || p.pdd_percent > 100) {
      fail(`point #${i}: pdd_percent must be a number between 0 and 100`);
    }
    if (!ACQUISITION.has(p.acquisition)) fail(`point #${i}: unknown acquisition`);
    if (!POINT_STATUS.has(p.status)) fail(`point #${i}: unknown status`);
    if (i > 0 && p.depth_cm <= raw.points[i - 1].depth_cm) {
      fail(`point #${i}: depth must increase strictly`);
    }
  });
  if (raw.status === 'documented' && raw.points.some((p) => p.status !== 'documented')) {
    fail('dataset is marked documented but has non-documented points');
  }
  return raw;
}

/**
 * Validate one dispersed-ratio set (dose to a non-target organ as a
 * percentage of the target dose). Mirrors scripts/validate-data.mjs.
 *
 * @returns {object} the set object itself, once it passes all checks
 */
export function validateDispersed(raw, expectedId) {
  const fail = (detail) => {
    throw new DataError('dispersed_invalid', { id: expectedId, detail });
  };
  if (!isObject(raw)) fail('not an object');
  for (const key of ['id', 'name', 'type', 'radiation_type', 'model', 'target']) {
    if (!isString(raw[key])) fail(`missing "${key}"`);
  }
  if (raw.id !== expectedId) fail(`id "${raw.id}" does not match the file name`);
  if (raw.type !== 'dispersed_ratio') fail(`unsupported type "${raw.type}"`);
  if (!isNumber(raw.energy_mv)) fail('energy_mv must be a number');
  if (!POINT_STATUS.has(raw.status)) fail(`unknown dataset status "${raw.status}"`);
  if (!Array.isArray(raw.points) || raw.points.length < 1) {
    fail('at least one point is required');
  }

  const seenPairs = new Set();
  raw.points.forEach((p, i) => {
    if (!isObject(p)) fail(`point #${i} is not an object`);
    if (!PHANTOM_AGES.includes(p.phantom_age)) {
      fail(`point #${i}: unknown phantom_age "${p.phantom_age}"`);
    }
    if (!isString(p.organ)) fail(`point #${i}: organ must be a non-empty string`);
    const pair = `${p.phantom_age}|${p.organ}`;
    if (seenPairs.has(pair)) fail(`point #${i}: duplicate (phantom_age, organ) "${pair}"`);
    seenPairs.add(pair);
    if (!isNumber(p.ratio_percent) || p.ratio_percent < 0 || p.ratio_percent > 100) {
      fail(`point #${i}: ratio_percent must be a number between 0 and 100`);
    }
    if (!ACQUISITION.has(p.acquisition)) fail(`point #${i}: unknown acquisition`);
    if (!POINT_STATUS.has(p.status)) fail(`point #${i}: unknown status`);
    if (p.acquisition === 'computed' && p.status !== 'computed') {
      fail(`point #${i}: acquisition is "computed" but status is "${p.status}"`);
    }
    if (raw.status === 'documented' && p.status !== 'documented') {
      fail(`point #${i}: dataset is "documented" but the point is "${p.status}"`);
    }
    if (!isString(p.reference_id)) fail(`point #${i}: missing reference_id`);
  });
  return raw;
}

/** @returns {object} the anthropometry object plus a `byId` lookup */
export function validateAnthropometry(raw) {
  const fail = (detail) => {
    throw new DataError('anthropometry_invalid', { detail });
  };
  if (!isObject(raw) || !Array.isArray(raw.categories)) {
    fail('categories must be an array');
  }
  const byId = {};
  for (const c of raw.categories) {
    if (isObject(c) && isString(c.id)) byId[c.id] = c;
  }
  const limits = ['ap_min_cm', 'ap_max_cm', 'weight_min_kg', 'weight_max_kg'];
  for (const id of AGE_IDS) {
    const c = byId[id];
    if (!c) fail(`category "${id}" is missing`);
    for (const key of limits) {
      if (c[key] !== null && !isNumber(c[key])) {
        fail(`${id}.${key} must be a number or null`);
      }
    }
    if (c.ap_min_cm !== null && c.ap_max_cm !== null && c.ap_min_cm > c.ap_max_cm) {
      fail(`${id}: ap_min_cm is greater than ap_max_cm`);
    }
    if (
      c.weight_min_kg !== null &&
      c.weight_max_kg !== null &&
      c.weight_min_kg > c.weight_max_kg
    ) {
      fail(`${id}: weight_min_kg is greater than weight_max_kg`);
    }
    if (c.status === 'documented') {
      if (limits.some((key) => c[key] === null) || !isString(c.reference_id)) {
        fail(`${id}: a documented category needs numbers and a reference_id`);
      }
    }
  }
  return { ...raw, byId };
}

/* ------------------------------------------------------------------ */
/* Loading                                                             */
/* ------------------------------------------------------------------ */

async function defaultFetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function load(fetchJson, url) {
  try {
    return await fetchJson(url);
  } catch (error) {
    throw new DataError('file_load_failed', { file: url, detail: error.message });
  }
}

/**
 * Load everything. Core files failing is fatal (throws DataError).
 * A broken dataset is skipped and reported in `problems`.
 *
 * @param {{ fetchJson?: (url: string) => Promise<any>, base?: string }} [options]
 */
export async function loadAll({ fetchJson = defaultFetchJson, base = 'data/' } = {}) {
  const index = validateIndex(await load(fetchJson, `${base}datasets/index.json`));
  const references = validateReferences(await load(fetchJson, `${base}references.json`));
  const anthropometry = validateAnthropometry(await load(fetchJson, `${base}anthropometry.json`));
  const referencesById = new Map(references.map((r) => [r.id, r]));

  const datasets = [];
  const problems = [];

  for (const id of index) {
    const file = `${base}datasets/${id}.json`;
    try {
      const dataset = validateDataset(await load(fetchJson, file), id);

      const reference = referencesById.get(dataset.reference_id);
      if (!reference) {
        throw new DataError('dataset_reference_missing', {
          id,
          reference_id: dataset.reference_id,
        });
      }
      const status = reference.verification.status;
      if (REJECTED_REFERENCE.has(status)) {
        throw new DataError('dataset_reference_rejected', {
          id,
          reference_id: reference.id,
          status,
        });
      }

      const interpolator = new LinearInterpolator(
        dataset.points.map((p) => [p.depth_cm, p.pdd_percent]),
      );
      datasets.push({ ...dataset, interpolator, reference });
    } catch (error) {
      const err =
        error instanceof DataError
          ? error
          : new DataError('dataset_load_failed', { id, detail: error.message });
      problems.push({ level: 'error', file, code: err.code, params: err.params });
    }
  }

  return { index, references, referencesById, anthropometry, datasets, problems };
}

/**
 * Load the dispersed-ratio sets. This feature is optional: if its index
 * cannot be loaded or is invalid, an empty result with a problem is returned
 * (never a throw), so PDD simulation keeps working. A broken set, or a set
 * with a missing or rejected reference, is skipped and reported in `problems`.
 *
 * @param {{ fetchJson?: (url: string) => Promise<any>, base?: string,
 *           referencesById: Map<string, object> }} options
 * @returns {Promise<{ index: string[], sets: object[], problems: object[] }>}
 */
export async function loadDispersed({
  fetchJson = defaultFetchJson,
  base = 'data/',
  referencesById,
} = {}) {
  const indexFile = `${base}dispersed/index.json`;
  let index;
  try {
    index = validateIndex(await load(fetchJson, indexFile));
  } catch (error) {
    const err =
      error instanceof DataError
        ? error
        : new DataError('file_load_failed', { file: indexFile, detail: error.message });
    return {
      index: [],
      sets: [],
      problems: [{ level: 'error', file: indexFile, code: err.code, params: err.params }],
    };
  }

  const sets = [];
  const problems = [];

  for (const id of index) {
    const file = `${base}dispersed/${id}.json`;
    try {
      const set = validateDispersed(await load(fetchJson, file), id);

      const points = set.points.map((p) => {
        const reference = referencesById.get(p.reference_id);
        if (!reference) {
          throw new DataError('dispersed_reference_missing', {
            id,
            reference_id: p.reference_id,
          });
        }
        const status = reference.verification.status;
        if (REJECTED_REFERENCE.has(status)) {
          throw new DataError('dispersed_reference_rejected', {
            id,
            reference_id: reference.id,
            status,
          });
        }
        return { ...p, reference };
      });

      const organs = [...new Set(points.map((p) => p.organ))];
      sets.push({ ...set, points, organs });
    } catch (error) {
      const err =
        error instanceof DataError
          ? error
          : new DataError('dispersed_load_failed', { id, detail: error.message });
      problems.push({ level: 'error', file, code: err.code, params: err.params });
    }
  }

  return { index, sets, problems };
}

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

/** @returns {object|null} the age category, or null if the id is unknown */
export function getCategory(anthropometry, id) {
  return anthropometry.byId[id] ?? null;
}

/**
 * Points of one organ in a dispersed-ratio set, in phantom-age order.
 * No interpolation and no filling of missing ages.
 *
 * @returns {object[]} points (empty if the organ has none)
 */
export function getDispersedSeries(set, organ) {
  return set.points
    .filter((p) => p.organ === organ)
    .sort((a, b) => PHANTOM_AGES.indexOf(a.phantom_age) - PHANTOM_AGES.indexOf(b.phantom_age));
}

/**
 * Compute PDD at a depth for one dataset and age category.
 * Never extrapolates and never guesses.
 *
 * @returns {{ ok: true, depth: number, pdd: number, exact: boolean,
 *             warnings: Array<{code: string, params: object}> }
 *         | { ok: false, error: { code: string, params: object } }}
 */
export function evaluate({ dataset, category, depth }) {
  if (!category) {
    return { ok: false, error: { code: 'invalid_category', params: {} } };
  }
  if (!isNumber(depth) || depth < 0) {
    return { ok: false, error: { code: 'invalid_depth', params: {} } };
  }

  const { interpolator } = dataset;
  if (!interpolator.contains(depth)) {
    return {
      ok: false,
      error: {
        code: 'out_of_range',
        params: { depth, min: interpolator.minX, max: interpolator.maxX },
      },
    };
  }

  const pdd = interpolator.interpolate(depth);
  const exact = dataset.points.some((p) => p.depth_cm === depth);
  const warnings = [];

  const statuses = new Set(dataset.points.map((p) => p.status));
  if (dataset.status === 'experimental' || statuses.has('experimental')) {
    warnings.push({ code: 'experimental', params: {} });
  }
  const estimated = ['read_from_graph', 'computed'].filter((s) => statuses.has(s));
  if (estimated.length > 0) {
    warnings.push({ code: 'estimated_points', params: { statuses: estimated } });
  }
  if (dataset.points.length < FEW_POINTS) {
    warnings.push({ code: 'few_points', params: { count: dataset.points.length } });
  }
  if (!exact) {
    warnings.push({ code: 'approximate_interpolation', params: {} });
  }
  if (category.status === 'unavailable' || category.ap_max_cm === null) {
    warnings.push({ code: 'chest_unavailable', params: {} });
  } else if (depth > category.ap_max_cm) {
    warnings.push({ code: 'beyond_chest', params: { depth, max: category.ap_max_cm } });
  }
  const refStatus = dataset.reference.verification.status;
  if (CAUTION_REFERENCE.has(refStatus)) {
    warnings.push({
      code: 'reference_caution',
      params: { reference: dataset.reference.id, status: refStatus },
    });
  }

  return { ok: true, depth, pdd, exact, warnings };
}

// end of data.js