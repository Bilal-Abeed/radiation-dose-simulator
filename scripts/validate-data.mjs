// scripts/validate-data.mjs
// Validates data/*.json before publishing. Exit code 1 if any error is found.
// Usage: node scripts/validate-data.mjs

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const errors = [];
const warnings = [];
const fail = (file, msg) => errors.push(`${file}: ${msg}`);
const warn = (file, msg) => warnings.push(`${file}: ${msg}`);

const REF_STATUS = new Set([
  'read_fully', 'excerpt_only', 'needs_check',
  'unconfirmed', 'not_found', 'secondary_only',
]);
const BLOCKED_REF_STATUS = new Set(['unconfirmed', 'not_found']);
const WARN_REF_STATUS = new Set(['excerpt_only', 'needs_check', 'secondary_only']);

const VALUE_STATUS = new Set(['documented', 'read_from_graph', 'computed', 'experimental']);
const ACQUISITION = new Set(['text', 'table', 'text_or_table', 'graph', 'computed']);
const AGE_IDS = ['under-1', '1-5', '5-10', '10-15', 'adult'];
const MIN_POINTS_NO_WARNING = 4;

// The index lists dataset ids; it is not a dataset itself.
const DATASET_INDEX_NAME = 'index.json';
// Ids become part of a fetch URL in the browser, so keep them to a safe charset.
const SAFE_DATASET_ID = /^[a-z0-9-]+$/;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function loadJson(relPath) {
  try {
    return JSON.parse(readFileSync(join(ROOT, relPath), 'utf8'));
  } catch (e) {
    fail(relPath, `cannot read or parse (${e.message})`);
    return null;
  }
}

// ---------- references ----------
const refsFile = 'data/references.json';
const refsData = loadJson(refsFile);
const refs = new Map();

if (refsData && Array.isArray(refsData.references)) {
  for (const r of refsData.references) {
    if (!r.id || typeof r.id !== 'string') {
      fail(refsFile, 'reference without a string id');
      continue;
    }
    if (refs.has(r.id)) fail(refsFile, `duplicate reference id: ${r.id}`);
    if (!r.citation || typeof r.citation !== 'string') {
      fail(refsFile, `${r.id}: missing citation`);
    }
    const status = r.verification && r.verification.status;
    if (!REF_STATUS.has(status)) {
      fail(refsFile, `${r.id}: unknown verification status "${status}"`);
    }
    refs.set(r.id, r);
  }
} else if (refsData) {
  fail(refsFile, 'missing "references" array');
}

// Returns the reference status after checking the id exists and is usable.
function checkReference(file, refId) {
  if (!refId) {
    fail(file, 'missing reference_id (every published value needs a source)');
    return;
  }
  const ref = refs.get(refId);
  if (!ref) {
    fail(file, `reference_id "${refId}" does not exist in references.json`);
    return;
  }
  const status = ref.verification && ref.verification.status;
  if (BLOCKED_REF_STATUS.has(status)) {
    fail(file, `reference "${refId}" is "${status}" and cannot be used as a source`);
  } else if (WARN_REF_STATUS.has(status)) {
    warn(file, `reference "${refId}" is "${status}" (verify before publishing)`);
  }
}

// ---------- datasets ----------
const REQUIRED_DATASET_KEYS = [
  'id', 'name', 'type', 'radiation_type', 'energy_mv', 'field_size_cm',
  'ssd_cm', 'device', 'institution', 'status', 'reference_id', 'points',
];

let datasetFiles = [];
try {
  datasetFiles = readdirSync(join(ROOT, 'data', 'datasets'))
    .filter((f) => f.endsWith('.json') && f !== DATASET_INDEX_NAME);
} catch (e) {
  fail('data/datasets', `cannot list folder (${e.message})`);
}

for (const fileName of datasetFiles) {
  const rel = `data/datasets/${fileName}`;
  const ds = loadJson(rel);
  if (!ds) continue;

  for (const key of REQUIRED_DATASET_KEYS) {
    if (ds[key] === undefined) fail(rel, `missing field "${key}"`);
  }
  if (ds.id !== undefined && `${ds.id}.json` !== fileName) {
    fail(rel, `id "${ds.id}" does not match the file name`);
  }
  if (ds.type !== undefined && ds.type !== 'pdd') {
    fail(rel, `unsupported type "${ds.type}" (only "pdd" for now)`);
  }
  if (ds.status !== undefined && !VALUE_STATUS.has(ds.status)) {
    fail(rel, `unknown dataset status "${ds.status}"`);
  }

  checkReference(rel, ds.reference_id);

  if (!Array.isArray(ds.points)) {
    if (ds.points !== undefined) fail(rel, '"points" must be an array');
    continue;
  }
  if (ds.points.length < 2) {
    fail(rel, 'at least two points are required');
  } else if (ds.points.length < MIN_POINTS_NO_WARNING) {
    warn(rel, `only ${ds.points.length} points: interpolation between them is approximate`);
  }

  let prevDepth = null;
  ds.points.forEach((p, i) => {
    const where = `point #${i + 1}`;
    if (!isNum(p.depth_cm) || p.depth_cm < 0) {
      fail(rel, `${where}: depth_cm must be a number >= 0`);
    } else {
      if (prevDepth !== null && p.depth_cm <= prevDepth) {
        fail(rel, `${where}: depth_cm must be strictly increasing (no duplicates)`);
      }
      prevDepth = p.depth_cm;
    }
    if (!isNum(p.pdd_percent) || p.pdd_percent < 0 || p.pdd_percent > 100) {
      fail(rel, `${where}: pdd_percent must be a number between 0 and 100`);
    }
    if (!ACQUISITION.has(p.acquisition)) {
      fail(rel, `${where}: unknown acquisition "${p.acquisition}"`);
    }
    if (!VALUE_STATUS.has(p.status)) {
      fail(rel, `${where}: unknown status "${p.status}"`);
    } else if (ds.status === 'documented' && p.status !== 'documented') {
      fail(rel, `${where}: dataset is "documented" but the point is "${p.status}"`);
    }
  });
}

// ---------- dataset index ----------
// The browser cannot list folders, so data/datasets/index.json is the single
// source of truth for which datasets the app loads. It must match the files.
const indexFile = `data/datasets/${DATASET_INDEX_NAME}`;
const indexData = loadJson(indexFile);

if (indexData && Array.isArray(indexData.datasets)) {
  const listed = new Set();
  for (const id of indexData.datasets) {
    if (typeof id !== 'string' || !SAFE_DATASET_ID.test(id)) {
      fail(indexFile, `invalid dataset id ${JSON.stringify(id)} (use a-z, 0-9 and "-" only)`);
      continue;
    }
    if (listed.has(id)) fail(indexFile, `duplicate id "${id}"`);
    listed.add(id);
    if (!datasetFiles.includes(`${id}.json`)) {
      fail(indexFile, `"${id}" is listed but data/datasets/${id}.json does not exist`);
    }
  }
  for (const fileName of datasetFiles) {
    const id = fileName.slice(0, -'.json'.length);
    if (!listed.has(id)) {
      fail(indexFile, `${fileName} exists but is not listed in the index`);
    }
  }
} else if (indexData) {
  fail(indexFile, 'missing "datasets" array');
}

// ---------- anthropometry ----------
const anthroFile = 'data/anthropometry.json';
const anthro = loadJson(anthroFile);

if (anthro && Array.isArray(anthro.categories)) {
  const seen = new Set();
  for (const c of anthro.categories) {
    seen.add(c.id);
    const label = `category "${c.id}"`;
    if (!AGE_IDS.includes(c.id)) fail(anthroFile, `${label}: unknown id`);

    const hasRange = isNum(c.ap_min_cm) && isNum(c.ap_max_cm);
    if (c.status === 'documented') {
      if (!hasRange) fail(anthroFile, `${label}: documented but AP range is missing`);
      checkReference(anthroFile, c.reference_id);
    } else if (c.status === 'unavailable') {
      if (c.ap_min_cm !== null || c.ap_max_cm !== null) {
        fail(anthroFile, `${label}: unavailable but a range is given`);
      }
    } else {
      fail(anthroFile, `${label}: unknown status "${c.status}"`);
    }
    if (hasRange && c.ap_min_cm > c.ap_max_cm) {
      fail(anthroFile, `${label}: ap_min_cm is larger than ap_max_cm`);
    }
    if (isNum(c.weight_min_kg) && isNum(c.weight_max_kg) && c.weight_min_kg > c.weight_max_kg) {
      fail(anthroFile, `${label}: weight_min_kg is larger than weight_max_kg`);
    }
  }
  for (const id of AGE_IDS) {
    if (!seen.has(id)) fail(anthroFile, `missing age category "${id}"`);
  }
} else if (anthro) {
  fail(anthroFile, 'missing "categories" array');
}

// ---------- report ----------
console.log(`References: ${refs.size}, datasets: ${datasetFiles.length}`);
for (const w of warnings) console.log(`WARNING  ${w}`);
for (const e of errors) console.log(`ERROR    ${e}`);
console.log(`\nResult: ${errors.length} error(s), ${warnings.length} warning(s)`);
process.exit(errors.length > 0 ? 1 : 0);