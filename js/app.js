/**
 * js/app.js - application shell for the dose simulator.
 *
 * Covers: language (with switch buttons), data loading, hash navigation,
 * the "More" menu (phone/tablet), the collapsible side nav (desktop), the
 * simulation page (dataset list, beam data, age group, depth and the PDD
 * result) and the dispersed-dose card (organ chips, bar chart, table).
 * Warnings, the PDD chart and the source panel are added in later steps.
 */

import { setLanguage, DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES } from './i18n.js';
import {
  loadAll,
  loadDispersed,
  getDispersedSeries,
  getCategory,
  evaluate,
  PHANTOM_AGES,
} from './data.js';
import { createDispersedChart } from './dispersed-chart.js';
import { createPddChart } from './pdd-chart.js';

const PAGES = ['home', 'simulation', 'data', 'comparison', 'references', 'report'];
const DEFAULT_PAGE = 'home';
/** Pages reachable only through the "More" menu on phone/tablet. */
const MORE_PAGES = ['references', 'report'];
const SIDE_NAV_STORAGE_KEY = 'dose-simulator.sideNavCollapsed';
const LANGUAGE_STORAGE_KEY = 'dose-simulator.language';

const LANG_SWITCH_SELECTOR = '[data-lang-switch]';
const LANG_NAME_SELECTOR = '[data-lang-name]';

/**
 * What the switch shows: the language a click switches TO, written in that
 * language. These are names and a letter, not translated sentences, so they
 * stay here. ("\u0639" is the Arabic letter ain; the name is "Arabic" in Arabic.)
 */
const LANGUAGE_BADGE = { ar: '\u0639', en: 'E' };
const LANGUAGE_NAME = { ar: '\u0627\u0644\u0639\u0631\u0628\u064a\u0629', en: 'English' };

/** Shown where there is no value to show. */
const EMPTY_VALUE = '\u2014';
/** Left-to-right mark: keeps "87.55%" in order inside right-to-left text. */
const LRM = '\u200E';

/** Shared state, read by the simulation code added later. */
export const state = {
  t: (key) => key,
  data: null,
  dataError: null,
  datasetId: null,
  categoryId: null,
  /** All loaded dispersed-dose sets (one per tumour site). */
  dispersedSets: [],
  /** The dispersed-dose set shown in the card (null until loaded). */
  dispersed: null,
  /** The organ selected in the dispersed-dose card. */
  organ: 'spine',
};

/* ------------------------------------------------------------------ */
/* Language                                                            */
/* ------------------------------------------------------------------ */

let currentLanguage = DEFAULT_LANGUAGE;
let switchingLanguage = false;
const languageListeners = new Set();

/**
 * Register a function to run after the language changes, e.g. to redraw
 * the chart and warnings. It receives (t, lang).
 */
export function onLanguageChange(callback) {
  languageListeners.add(callback);
}

function readStoredLanguage() {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return SUPPORTED_LANGUAGES.includes(stored) ? stored : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

function storeLanguage(lang) {
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    /* storage unavailable: the choice just lasts for this visit */
  }
}

/** The other supported language (the one a click switches to). */
function getOtherLanguage() {
  return currentLanguage === 'ar' ? 'en' : 'ar';
}

function updateLanguageControls() {
  const other = getOtherLanguage();
  for (const button of document.querySelectorAll(LANG_SWITCH_SELECTOR)) {
    const badge = button.querySelector('.lang-badge');
    const name = button.querySelector(LANG_NAME_SELECTOR);
    if (badge) badge.textContent = LANGUAGE_BADGE[other];
    if (name) name.textContent = LANGUAGE_NAME[other];
  }
}

async function applyLanguage(lang) {
  state.t = await setLanguage(lang);
  currentLanguage = lang;
  updateLanguageControls();
  for (const callback of languageListeners) {
    callback(state.t, lang);
  }
}

async function handleLanguageClick() {
  if (switchingLanguage) return;
  switchingLanguage = true;
  const next = getOtherLanguage();
  try {
    await applyLanguage(next);
    storeLanguage(next);
  } catch (error) {
    console.error('[app] Could not switch the language.', error);
  } finally {
    switchingLanguage = false;
  }
}

function initLanguageSwitch() {
  for (const button of document.querySelectorAll(LANG_SWITCH_SELECTOR)) {
    button.addEventListener('click', handleLanguageClick);
  }
}

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

function getPageFromHash() {
  const name = window.location.hash.slice(1);
  return PAGES.includes(name) ? name : DEFAULT_PAGE;
}

/** Return the section for a page, creating a titled placeholder if it is not written yet. */
function getPageSection(name) {
  let section = document.querySelector(`[data-page="${name}"]`);
  if (section) return section;

  section = document.createElement('section');
  section.className = 'page';
  section.dataset.page = name;
  section.dataset.placeholder = 'true';
  section.hidden = true;

  const header = document.createElement('header');
  header.className = 'page-header';
  const title = document.createElement('h1');
  title.className = 'page-header__title';
  title.dataset.i18n = `pages.${name}`;
  title.textContent = state.t(`pages.${name}`);
  header.append(title);
  section.append(header);

  const main = document.getElementById('main');
  const footer = main.querySelector('.app-footer');
  if (footer) {
    main.insertBefore(section, footer);
  } else {
    main.append(section);
  }
  return section;
}

function updateCurrentMarkers(page) {
  const links = document.querySelectorAll(
    '.bottom-nav a[href^="#"], .more-menu a[href^="#"], .side-nav a[href^="#"]'
  );
  for (const link of links) {
    if (link.getAttribute('href') === `#${page}`) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  }

  // References and report live under "More" on phone/tablet: mark that button active.
  const moreButton = document.querySelector('.bottom-nav [aria-controls="more-menu"]');
  if (moreButton) {
    if (MORE_PAGES.includes(page)) {
      moreButton.setAttribute('aria-current', 'page');
    } else {
      moreButton.removeAttribute('aria-current');
    }
  }
}

function showPage(page, { moveFocus }) {
  for (const name of PAGES) {
    const section = name === page ? getPageSection(name) : document.querySelector(`[data-page="${name}"]`);
    if (section) section.hidden = name !== page;
  }
  updateCurrentMarkers(page);
  closeMoreMenu();

  if (moveFocus) {
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
  }
}

function initNavigation() {
  showPage(getPageFromHash(), { moveFocus: false });
  window.addEventListener('hashchange', () => {
    showPage(getPageFromHash(), { moveFocus: true });
  });
}

/* ------------------------------------------------------------------ */
/* "More" menu (phone/tablet)                                          */
/* ------------------------------------------------------------------ */

function getMoreElements() {
  return {
    button: document.querySelector('.bottom-nav [aria-controls="more-menu"]'),
    menu: document.getElementById('more-menu'),
  };
}

function closeMoreMenu() {
  const { button, menu } = getMoreElements();
  if (!button || !menu) return;
  menu.hidden = true;
  button.setAttribute('aria-expanded', 'false');
}

function initMoreMenu() {
  const { button, menu } = getMoreElements();
  if (!button || !menu) return;

  button.addEventListener('click', () => {
    const willOpen = menu.hidden;
    menu.hidden = !willOpen;
    button.setAttribute('aria-expanded', String(willOpen));
  });

  // Click outside closes it.
  document.addEventListener('click', (event) => {
    if (menu.hidden) return;
    if (menu.contains(event.target) || button.contains(event.target)) return;
    closeMoreMenu();
  });

  // Escape closes it and returns focus to the button.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) {
      closeMoreMenu();
      button.focus();
    }
  });

  // Choosing an item (a page link or the language switch) closes it.
  // Navigation itself happens through the hash.
  menu.addEventListener('click', (event) => {
    if (event.target.closest('a, button')) closeMoreMenu();
  });
}

/* ------------------------------------------------------------------ */
/* Collapsible side nav (desktop)                                      */
/* ------------------------------------------------------------------ */

function readStoredCollapsed() {
  try {
    return window.localStorage.getItem(SIDE_NAV_STORAGE_KEY) === 'true';
  } catch {
    return false; // default: open
  }
}

function storeCollapsed(collapsed) {
  try {
    window.localStorage.setItem(SIDE_NAV_STORAGE_KEY, String(collapsed));
  } catch {
    /* storage unavailable: the choice just lasts for this visit */
  }
}

function applySideNavState(collapsed) {
  const nav = document.getElementById('side-nav');
  const toggle = nav?.querySelector('.side-nav__toggle');
  const label = toggle?.querySelector('.side-nav__label');
  if (!nav || !toggle || !label) return;

  nav.classList.toggle('side-nav--collapsed', collapsed);
  toggle.setAttribute('aria-expanded', String(!collapsed));

  // Update data-i18n too, so a later applyTranslations() keeps the right text.
  const key = collapsed ? 'nav.expand' : 'nav.collapse';
  label.dataset.i18n = key;
  label.textContent = state.t(key);
}

function initSideNav() {
  const nav = document.getElementById('side-nav');
  const toggle = nav?.querySelector('.side-nav__toggle');
  if (!nav || !toggle) return;

  applySideNavState(readStoredCollapsed());

  toggle.addEventListener('click', () => {
    const collapsed = !nav.classList.contains('side-nav--collapsed');
    applySideNavState(collapsed);
    storeCollapsed(collapsed);
  });
}

/* ------------------------------------------------------------------ */
/* Simulation page                                                     */
/* ------------------------------------------------------------------ */

function setText(id, text) {
  const element = document.getElementById(id);
  if (element) element.textContent = text;
}

/** Datasets imported from CSV (browser memory only, never saved). */
const importedDatasets = [];

/** Find a dataset by id among the loaded and the imported ones. */
function findAnyDataset(id) {
  if (!id) return null;
  const loaded = (state.data && state.data.datasets) || [];
  return loaded.concat(importedDatasets).find((dataset) => dataset.id === id) ?? null;
}

/** The selected dataset object, or null when nothing is selected. */
function getSelectedDataset() {
  if (!state.data || !state.datasetId) return null;
  return findAnyDataset(state.datasetId);
}

/**
 * Fill the read-only beam list (#beam-*) from the selected dataset.
 * "MV" and "cm" are technical unit symbols, not translated sentences.
 * Device and institution come from the data file and are shown as they are.
 */
function renderBeam() {
  const dataset = getSelectedDataset();

  if (!dataset) {
    for (const id of [
      'beam-radiation-type',
      'beam-energy',
      'beam-field-size',
      'beam-ssd',
      'beam-device',
      'beam-institution',
    ]) {
      setText(id, EMPTY_VALUE);
    }
    return;
  }

  const typeKey = dataset.radiation_type === 'photon' ? 'beam.photon' : 'beam.unknown';
  setText('beam-radiation-type', state.t(typeKey));
  setText('beam-energy', dataset.energy_mv == null ? EMPTY_VALUE : `${dataset.energy_mv} MV`);
  setText('beam-field-size', dataset.field_size_cm == null ? EMPTY_VALUE : `${String(dataset.field_size_cm).replace('x', '\u00D7')} cm`);
  setText('beam-ssd', dataset.ssd_cm == null ? EMPTY_VALUE : `${dataset.ssd_cm} cm`);
  setText('beam-device', dataset.device || EMPTY_VALUE);
  setText('beam-institution', datasetInstitution(dataset) || EMPTY_VALUE);
}

/** Show or clear the message under the depth field. */
function setDepthError(message) {
  const field = document.getElementById('depth-field');
  setText('depth-error', message || '');
  if (field) field.classList.toggle('field--invalid', Boolean(message));
}

/** Result tile back to its empty state. */
function showNoResult() {
  setText('result-value', EMPTY_VALUE);
  setText('result-meta', '');
  const label = document.querySelector('.sim-result .result-tile__label');
  if (label) label.textContent = state.t('result.title');
}

/** Turn an error from evaluate() into the translated message. */
function describeEvaluateError(error) {
  switch (error.code) {
    case 'out_of_range':
      return state.t('warnings.out_of_range', error.params);
    case 'invalid_depth':
      return state.t('errors.depth_invalid');
    case 'invalid_category':
      return state.t('errors.age_required');
    default:
      return state.t('errors.depth_invalid');
  }
}

/**
 * evaluate() warning code -> message key under "warnings." and note tone.
 * Codes without a message key (approximate_interpolation, reference_caution)
 * are skipped on purpose.
 */
const WARNING_NOTES = {
  beyond_chest: { key: 'exceeds_thickness', tone: 'estimated' },
  chest_unavailable: { key: 'adult_no_range', tone: '' },
  few_points: { key: 'few_points', tone: 'estimated' },
  estimated_points: { key: 'read_from_graph', tone: 'estimated' },
  experimental: { key: 'experimental', tone: 'danger' },
};

/** Fill #warning-list from the warnings returned by evaluate(). */
function renderWarnings(warnings) {
  const list = document.getElementById('warning-list');
  if (!list) return;
  list.replaceChildren();
  for (const warning of warnings || []) {
    const note = WARNING_NOTES[warning.code];
    if (!note) continue;
    const item = document.createElement('li');
    item.className = note.tone ? `warning-note warning-note--${note.tone}` : 'warning-note';
    const title = document.createElement('span');
    title.className = 'warning-note__title';
    title.textContent = state.t(`warnings.${note.key}_title`);
    const body = document.createElement('div');
    body.append(title, state.t(`warnings.${note.key}`, warning.params));
    item.append(body);
    list.append(item);
  }
}

/** Badge tone for a data status (same mapping as the dispersed table). */
const STATUS_TONES = {
  documented: 'documented',
  computed: 'estimated',
  read_from_graph: 'estimated',
  experimental: 'danger',
};

/** "min–max unit", or "not available" when the category has no range. */
function formatRange(min, max, unit) {
  if (min === null || min === undefined || max === null || max === undefined) {
    return state.t('status.unavailable');
  }
  return `${LRM}${min}\u2013${max} ${unit}${LRM}`;
}

/**
 * Fill the source panel (#source-*) and the depth range hint from the
 * selected dataset and age category. Nothing is guessed: no selection
 * shows the empty value, and an adult has no thickness or weight range.
 */
function renderSource() {
  const dataset = getSelectedDataset();
  const category = state.data && state.categoryId
    ? getCategory(state.data.anthropometry, state.categoryId)
    : null;

  setText('source-dataset', dataset ? datasetName(dataset) : EMPTY_VALUE);
  setText(
    'source-reference',
    dataset ? (dataset.reference?.citation || dataset.reference_id) : EMPTY_VALUE
  );

  const statusCell = document.getElementById('source-status');
  if (statusCell) {
    if (dataset) {
      const badge = document.createElement('span');
      badge.className = `status-badge status-badge--${STATUS_TONES[dataset.status] || 'neutral'}`;
      badge.textContent = state.t(`status.${dataset.status}`);
      statusCell.replaceChildren(badge);
    } else {
      statusCell.textContent = EMPTY_VALUE;
    }
  }

  if (category) {
    setText('source-thickness', formatRange(category.ap_min_cm, category.ap_max_cm, state.t('source.unit_cm')));
    setText('source-weight', formatRange(category.weight_min_kg, category.weight_max_kg, state.t('source.unit_kg')));
  } else {
    setText('source-thickness', EMPTY_VALUE);
    setText('source-weight', EMPTY_VALUE);
  }

  setText(
    'depth-range-hint',
    dataset
      ? state.t('inputs.depth_range_hint', {
          min: dataset.interpolator.minX,
          max: dataset.interpolator.maxX,
        })
      : ''
  );
}

let pddChart = null;
let chartMarker = null;

/**
 * Draw the PDD curve of the selected dataset. With no dataset the chart is
 * destroyed and the empty state is shown. The chart is rebuilt on language
 * change because its axis titles are set when it is created.
 */
function renderChart({ rebuild = false } = {}) {
  const dataset = getSelectedDataset();
  const canvas = document.getElementById('pdd-canvas');
  const empty = document.getElementById('chart-empty');
  if (!canvas) return;

  if (empty) empty.hidden = Boolean(dataset);

  if (!dataset) {
    if (pddChart) {
      pddChart.destroy();
      pddChart = null;
    }
    return;
  }

  if (pddChart && rebuild) {
    pddChart.destroy();
    pddChart = null;
  }
  if (!pddChart) {
    pddChart = createPddChart(canvas, {
      labels: { xAxis: state.t('chart.x_axis'), yAxis: state.t('chart.y_axis') },
    });
  }
  const category = state.categoryId
    ? getCategory(state.data.anthropometry, state.categoryId)
    : null;
  const range =
    category && category.ap_min_cm != null && category.ap_max_cm != null
      ? { min: category.ap_min_cm, max: category.ap_max_cm }
      : null;
  pddChart.update({ datasets: [localizedDataset(dataset)], range, marker: chartMarker });
}

onLanguageChange(() => renderChart({ rebuild: true }));

/** Show the initial hint until age, dataset and depth are all given. */
function updateInitialState() {
  const element = document.getElementById('initial-state');
  if (!element) return;
  const input = document.getElementById('depth-input');
  const complete = Boolean(
    state.datasetId && state.categoryId && input && input.value.trim() !== ''
  );
  element.hidden = complete;
}

/**
 * Read the three inputs, compute the PDD and show it. Nothing is guessed:
 * with a missing input the result stays empty; a depth outside the dataset
 * range shows an error and no number.
 */
function updateSimulation() {
  setDepthError('');
  showNoResult();
  renderWarnings([]);
  updateInitialState();
  renderSource();
  chartMarker = null;
  state.lastResult = null;
  renderChart();

  const input = document.getElementById('depth-input');
  if (!input || !state.data) return;

  if (input.validity.badInput) {
    setDepthError(state.t('errors.depth_invalid'));
    return;
  }

  const raw = input.value.trim();
  if (raw === '') return;

  const depth = Number(raw);
  if (!Number.isFinite(depth)) {
    setDepthError(state.t('errors.depth_invalid'));
    return;
  }
  if (depth < 0) {
    setDepthError(state.t('errors.depth_negative'));
    return;
  }

  const dataset = getSelectedDataset();
  const category = state.categoryId
    ? getCategory(state.data.anthropometry, state.categoryId)
    : null;
  if (!dataset || !category) return;

  const result = evaluate({ dataset, category, depth });
  if (!result.ok) {
    setDepthError(describeEvaluateError(result.error));
    return;
  }

  renderWarnings(result.warnings);
  chartMarker = { depth: result.depth, pdd: result.pdd };
  state.lastResult = { depth: result.depth, pdd: result.pdd, datasetId: dataset.id, categoryId: state.categoryId, warnings: result.warnings };
  renderChart();
  const label = document.querySelector('.sim-result .result-tile__label');
  if (label) label.textContent = state.t('result.label', { depth: result.depth });
  setText(
    'result-value',
    `${LRM}${result.pdd.toFixed(2)}${state.t('result.unit')}${LRM}`
  );
  setText(
    'result-meta',
    `${state.t('result.method')} \u00B7 ${state.t('result.reference', { reference: dataset.reference_id })}`
  );
}

/** Wire the age pills and the depth field. */
function initSimulationInputs() {
  const pills = document.getElementById('age-pills');
  if (pills) {
    pills.addEventListener('click', (event) => {
      const pill = event.target.closest('.age-pill');
      if (!pill) return;
      state.categoryId = pill.dataset.age;
      for (const other of pills.querySelectorAll('.age-pill')) {
        other.setAttribute('aria-pressed', String(other === pill));
      }
      updateSimulation();
    });
  }

  const input = document.getElementById('depth-input');
  if (input) input.addEventListener('input', updateSimulation);
}

/**
 * Fill #dataset-select from the loaded datasets. The first option is the
 * placeholder written in index.html (translated by data-i18n), so it is kept.
 * Dataset names come from the data files and are shown as they are.
 */
function populateDatasets() {
  const select = document.getElementById('dataset-select');
  if (!select || !state.data) return;

  while (select.options.length > 1) select.remove(1);

  for (const dataset of state.data.datasets) {
    const option = document.createElement('option');
    option.value = dataset.id;
    option.textContent = datasetName(dataset);
    select.append(option);
  }

  select.addEventListener('change', () => {
    state.datasetId = select.value || null;
    renderBeam();
    updateSimulation();
  });
}

// Beam list, result label and messages contain translated text,
// so they are redrawn on language change.
onLanguageChange(renderBeam);
onLanguageChange(updateSimulation);

/* ------------------------------------------------------------------ */
/* Dispersed-dose card                                                 */
/* ------------------------------------------------------------------ */

/** data.js status -> status-badge modifier. */
const STATUS_BADGE_CLASS = {
  documented: 'status-badge--documented',
  computed: 'status-badge--estimated',
  read_from_graph: 'status-badge--estimated',
  experimental: 'status-badge--danger',
  unavailable: 'status-badge--neutral',
};

/** The site shown first in the dispersed-dose card. */
const DEFAULT_SITE_ID = 'left-lung-6mv-ornl';

let dispersedChart = null;

/** Build a status badge (the text label is always shown, not only the colour). */
function createStatusBadge(status) {
  const badge = document.createElement('span');
  badge.className = `status-badge ${STATUS_BADGE_CLASS[status] ?? 'status-badge--neutral'}`;
  badge.textContent = state.t(`status.${status}`);
  return badge;
}

/** One table row: age, ratio, status badge, reference id. */
function createDispersedRow(age, point) {
  const row = document.createElement('tr');

  const ageCell = document.createElement('td');
  ageCell.textContent = state.t(`dispersed.age_${age}`);

  const ratioCell = document.createElement('td');
  ratioCell.className = 'num';
  ratioCell.textContent = point ? String(point.ratio_percent) : EMPTY_VALUE;

  const statusCell = document.createElement('td');
  statusCell.append(createStatusBadge(point ? point.status : 'unavailable'));

  const referenceCell = document.createElement('td');
  referenceCell.className = 'ltr';
  referenceCell.textContent = point ? point.reference_id : EMPTY_VALUE;

  row.append(ageCell, ratioCell, statusCell, referenceCell);
  return row;
}

/** Only the card shows a message when the data is missing; the page keeps working. */
function showDispersedUnavailable() {
  const card = document.querySelector('.sim-dispersed');
  if (!card) return;
  for (const element of card.querySelectorAll(
    '#dispersed-site-field, #dispersed-organ-field, .chart-box, .chart-legend, .table-scroll, .warning-list'
  )) {
    element.hidden = true;
  }
  const empty = document.getElementById('dispersed-empty');
  if (empty) empty.hidden = false;
}

/**
 * Draw the chart, the table and the notes for the selected organ.
 * `rebuild` recreates the chart (needed after a language change because the
 * axis titles and tooltip direction are fixed when the chart is created).
 */
function renderDispersed({ rebuild = false } = {}) {
  if (!state.dispersed) return;
  populateSiteSelect();
  populateOrganSelect();

  const series = getDispersedSeries(state.dispersed, state.organ);
  const byAge = new Map(series.map((point) => [point.phantom_age, point]));

  // Table: one row per phantom age; a missing age shows "unavailable", no number.
  const tbody = document.getElementById('dispersed-rows');
  if (tbody) {
    tbody.replaceChildren(
      ...PHANTOM_AGES.map((age) => createDispersedRow(age, byAge.get(age)))
    );
  }

  // Chart: only the ages that have a value (no filling, no interpolation).
  const canvas = document.getElementById('dispersed-canvas');
  if (canvas) {
    try {
      if (rebuild && dispersedChart) {
        dispersedChart.destroy();
        dispersedChart = null;
      }
      if (!dispersedChart) {
        dispersedChart = createDispersedChart(canvas, {
          labels: {
            xAxis: state.t('dispersed.axis_age'),
            yAxis: state.t('dispersed.axis_ratio'),
          },
        });
      }
      dispersedChart.update({
        points: series.map((point) => ({
          label: state.t(`dispersed.age_${point.phantom_age}`),
          value: point.ratio_percent,
          status: point.status,
          statusLabel: state.t(`status.${point.status}`),
        })),
      });
    } catch (error) {
      console.error('[app] Could not draw the dispersed-dose chart.', error);
    }
  }

  // The "computed" legend item and note appear only if a point is computed.
  const hasComputed = series.some((point) => point.status === 'computed');
  const computedSwatch = document.querySelector('.sim-dispersed .chart-legend__swatch--computed');
  if (computedSwatch) computedSwatch.closest('li').hidden = !hasComputed;
  const computedNote = document.getElementById('dispersed-note-computed');
  if (computedNote) computedNote.hidden = !hasComputed;
}

/** i18n key suffix of a site, taken from the dataset id ("left-lung-6mv-ornl" -> "left_lung"). */
function siteKey(set) {
  return set.id.replace(/-\d+mv-.*$/, '').replace(/-/g, '_');
}

/** Fill the tumour-site dropdown from the loaded sets (a new data file appears here by itself). */
function populateSiteSelect() {
  const select = document.getElementById('dispersed-site');
  if (!select || state.dispersedSets.length === 0) return;
  select.replaceChildren(
    ...state.dispersedSets.map((set) => {
      const option = document.createElement('option');
      option.value = set.id;
      const key = `dispersed.site_${siteKey(set)}`;
      const label = state.t(key);
      option.textContent = label === key ? set.id : label;
      option.selected = set.id === state.dispersed.id;
      return option;
    })
  );
}

/** Fill the organ dropdown from the loaded set (a new organ in the data appears here by itself). */
function populateOrganSelect() {
  const select = document.getElementById('dispersed-organ');
  if (!select || !state.dispersed) return;
  const organs = state.dispersed.organs;
  if (!organs || organs.length === 0) return;
  if (!organs.includes(state.organ)) state.organ = organs[0];
  select.replaceChildren(
    ...organs.map((organ) => {
      const option = document.createElement('option');
      option.value = organ;
      const key = `dispersed.organ_${organ}`;
      const label = state.t(key);
      option.textContent = label === key ? organ : label;
      option.selected = organ === state.organ;
      return option;
    })
  );
}

/** Wire the tumour-site and organ dropdowns. */
function initDispersedControls() {
  const siteSelect = document.getElementById('dispersed-site');
  if (siteSelect) {
    siteSelect.addEventListener('change', () => {
      const set = state.dispersedSets.find((item) => item.id === siteSelect.value);
      if (!set) return;
      state.dispersed = set;
      renderDispersed();
    });
  }
  const select = document.getElementById('dispersed-organ');
  if (!select) return;
  select.addEventListener('change', () => {
    state.organ = select.value;
    renderDispersed();
  });
}

/**
 * Load the dispersed-dose data. The feature is optional: if it cannot be
 * loaded, only the card shows a message and the rest of the page works.
 */
async function initDispersed() {
  if (!state.data) {
    showDispersedUnavailable();
    return;
  }
  try {
    const result = await loadDispersed({ referencesById: state.data.referencesById });
    if (result.problems.length > 0) {
      console.warn('[app] Some dispersed-dose sets were skipped:', result.problems);
    }
    state.dispersedSets = result.sets;
    renderData();
    renderComparison();
    renderHome();
    state.dispersed =
      result.sets.find((set) => set.id === DEFAULT_SITE_ID) ?? result.sets[0] ?? null;
  } catch (error) {
    console.error('[app] Could not load the dispersed-dose data.', error);
    state.dispersed = null;
  }

  if (!state.dispersed) {
    showDispersedUnavailable();
    return;
  }
  initDispersedControls();
  renderDispersed({ rebuild: true });
}

// Age labels, badges and chart axis titles are translated text: redraw.
onLanguageChange(() => renderDispersed({ rebuild: true }));

/* ------------------------------------------------------------------ */
/* Start-up                                                            */
/* ------------------------------------------------------------------ */

/** Show or refresh the data message inside the inputs card. */
function renderDataStatus() {
  const box = document.getElementById('data-status');
  const title = document.getElementById('data-status-title');
  const text = document.getElementById('data-status-text');
  if (!box || !title || !text) return;
  const status = state.dataStatus;
  if (!status) {
    box.hidden = true;
    return;
  }
  title.hidden = !status.title;
  title.textContent = status.title ? state.t(status.title) : '';
  text.textContent = state.t(status.text);
  box.hidden = false;
}

/**
 * Remember which message to show (as keys, so it follows the language),
 * and disable the inputs that cannot work without data.
 */
function showDataStatus(status, disableAll) {
  state.dataStatus = status;
  renderDataStatus();
  const select = document.getElementById('dataset-select');
  if (select) select.disabled = true;
  if (disableAll) {
    const depth = document.getElementById('depth-input');
    if (depth) depth.disabled = true;
    document.querySelectorAll('#age-pills button').forEach((button) => {
      button.disabled = true;
    });
  }
}

/** Prefer the DOI; fall back to a plain http(s) URL; otherwise no link. */
function getReferenceLink(reference) {
  if (reference.doi) {
    return { href: 'https://doi.org/' + reference.doi, text: reference.doi };
  }
  if (reference.url && /^https?:\/\//i.test(reference.url)) {
    return { href: reference.url, text: reference.url };
  }
  return null;
}

/** Fill the references page from the loaded references (file order). */
function renderReferences() {
  const list = document.getElementById('reference-list');
  const status = document.getElementById('references-status');
  if (!list || !status) return;

  const references = state.data?.referencesById
    ? [...state.data.referencesById.values()].filter((r) => !['unconfirmed', 'not_found'].includes(r.verification?.status))
    : [];
  list.replaceChildren();

  if (references.length === 0) {
    if (!state.data && !state.dataError) {
      status.hidden = true;
      return;
    }
    setText('references-status-text', state.t('errors.data_load_failed'));
    status.hidden = false;
    return;
  }
  status.hidden = true;

  for (const reference of references) {
    const item = document.createElement('li');
    item.className = 'reference-item';

    const id = document.createElement('span');
    id.className = 'reference-item__id';
    id.textContent = reference.id;
    item.append(id);

    const citation = document.createElement('p');
    citation.className = 'reference-item__citation';
    citation.setAttribute('dir', 'auto');
    citation.textContent = reference.citation;
    item.append(citation);

    const link = getReferenceLink(reference);
    if (link) {
      const paragraph = document.createElement('p');
      const anchor = document.createElement('a');
      anchor.className = 'ltr';
      anchor.href = link.href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.textContent = link.text;
      paragraph.append(anchor);
      item.append(paragraph);
    }

    list.append(item);
  }
}
onLanguageChange(renderReferences);
onLanguageChange(renderData);
onLanguageChange(() => renderComparison({ rebuild: true }));

async function init() {
  // 1. Language first (the saved choice, else Arabic), so every later
  //    piece of text can use state.t.
  try {
    await applyLanguage(readStoredLanguage());
  } catch (error) {
    console.error('[app] Could not load the language file.', error);
  }
  initLanguageSwitch();

  // 2. Navigation works even if the data fails to load.
  initNavigation();
  initMoreMenu();
  initSideNav();
  initSimulationInputs();
  onLanguageChange(renderDataStatus);
  // 3. Data. A failure shows a message inside the inputs card.
  // 3. Data. The loading and error screens are added with the simulation page.
  try {
    state.data = await loadAll();
    if (state.data.problems.length > 0) {
      console.warn('[app] Some datasets were skipped:', state.data.problems);
    }
    populateDatasets();
    renderReferences();
    renderData();
    renderComparison();
    renderHome();
    if (state.data.datasets.length === 0) {
      showDataStatus({ title: 'states.no_data_title', text: 'states.no_data_text' }, false);
    }
  } catch (error) {
    state.dataError = error;
    console.error('[app] Could not load the data files.', error);
    showDataStatus({ text: 'errors.data_load_failed' }, true);
    renderReferences();
    renderData();
    renderComparison();
    renderHome();
  }

  // 4. Dispersed-dose card (optional; shows its own message if unavailable).
  await initDispersed();
}

init();

// ---- Data page (datasets and dispersed-dose sources) ----
function dataEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = text;
  return el;
}

function dataTone(status) {
  if (status === 'documented') return 'documented';
  if (status === 'computed' || status === 'read_from_graph') return 'estimated';
  if (status === 'experimental') return 'danger';
  return 'neutral';
}

function dataBadge(status) {
  return dataEl('span', 'status-badge status-badge--' + dataTone(status), state.t('status.' + status));
}

function dataMethodLabel(acquisition) {
  const known = ['text', 'table', 'text_or_table', 'graph', 'computed'];
  return known.includes(acquisition) ? state.t('data.method_' + acquisition) : String(acquisition);
}

function dataInfoRow(label, value, isLtr) {
  const row = dataEl('div', 'info-row');
  row.append(dataEl('dt', 'info-row__label', label));
  const dd = dataEl('dd', 'info-row__value');
  const span = dataEl('span', isLtr ? 'ltr' : '', String(value));
  if (!isLtr) span.dir = 'auto';
  dd.append(span);
  row.append(dd);
  return row;
}

function buildDatasetCard(ds) {
  const t = state.t;
  const card = dataEl('article', 'card stack');
  card.append(dataEl('h3', 'card__title', datasetName(ds)));
  const badgeLine = dataEl('p');
  badgeLine.append(dataBadge(ds.status));
  card.append(badgeLine);

  const list = dataEl('dl', 'info-list');
  list.append(dataInfoRow(t('beam.radiation_type'), ds.radiation_type === 'photon' ? t('beam.photon') : t('beam.unknown')));
  list.append(dataInfoRow(t('beam.energy'), ds.energy_mv + ' MV', true));
  list.append(dataInfoRow(t('beam.field_size'), String(ds.field_size_cm).replace(/x/i, '\u00d7') + ' cm', true));
  list.append(dataInfoRow(t('beam.ssd'), ds.ssd_cm + ' cm', true));
  list.append(dataInfoRow(t('beam.device'), ds.device || '\u2014'));
  list.append(dataInfoRow(t('beam.institution'), datasetInstitution(ds) || '\u2014'));
  const citation = ds.reference && ds.reference.citation ? ds.reference.citation : ds.reference_id;
  list.append(dataInfoRow(t('source.reference'), citation));
  card.append(list);

  if (ds.points.length < 4) {
    const warnings = dataEl('ul', 'warning-list');
    const note = dataEl('li', 'warning-note warning-note--estimated');
    const body = dataEl('div');
    body.append(dataEl('span', 'warning-note__title', t('warnings.few_points_title')));
    body.append(dataEl('span', '', t('warnings.few_points', { count: ds.points.length })));
    note.append(body);
    warnings.append(note);
    card.append(warnings);
  }

  const wrap = dataEl('div', 'table-scroll');
  const table = dataEl('table');
  table.append(dataEl('caption', 'sr-only', t('data.points_caption')));
  const headRow = dataEl('tr');
  ['data.col_depth', 'data.col_pdd', 'data.col_method', 'data.col_status'].forEach(function (key) {
    const th = dataEl('th', '', t(key));
    th.scope = 'col';
    headRow.append(th);
  });
  const thead = dataEl('thead');
  thead.append(headRow);
  table.append(thead);
  const tbody = dataEl('tbody');
  ds.points.forEach(function (p) {
    const tr = dataEl('tr');
    tr.append(dataEl('td', 'num', String(p.depth_cm)));
    tr.append(dataEl('td', 'num', String(p.pdd_percent)));
    tr.append(dataEl('td', '', dataMethodLabel(p.acquisition)));
    const td = dataEl('td');
    td.append(dataBadge(p.status));
    tr.append(td);
    tbody.append(tr);
  });
  table.append(tbody);
  wrap.append(table);
  card.append(wrap);
  return card;
}

function buildSiteCard(set) {
  const t = state.t;
  const card = dataEl('article', 'card stack col-4');
  const siteId = String(set.id).replace(/-6mv.*$/, '').replace(/-/g, '_');
  card.append(dataEl('h3', 'card__title', t('dispersed.site_' + siteId)));
  const badgeLine = dataEl('p');
  badgeLine.append(dataBadge(set.status));
  card.append(badgeLine);
  const refs = [];
  set.points.forEach(function (p) {
    if (!refs.includes(p.reference_id)) refs.push(p.reference_id);
  });
  const list = dataEl('dl', 'info-list');
  list.append(dataInfoRow(t('data.points_count'), set.points.length, true));
  list.append(dataInfoRow(t('data.refs_label'), refs.join(', '), true));
  card.append(list);
  return card;
}

function renderData() {
  const section = document.getElementById('page-data');
  if (!section || !state.t) return;
  const status = document.getElementById('data-page-status');
  const statusText = document.getElementById('data-page-status-text');
  const pddHeading = document.getElementById('data-pdd-heading');
  const pddList = document.getElementById('data-pdd-list');
  const siteHeading = document.getElementById('data-dispersed-heading');
  const siteList = document.getElementById('data-dispersed-list');
  pddList.replaceChildren();
  siteList.replaceChildren();
  pddHeading.hidden = true;
  siteHeading.hidden = true;
  status.hidden = true;
  if (!state.data) {
    if (state.dataError) {
      statusText.textContent = state.t('errors.data_load_failed');
      status.hidden = false;
    }
    return;
  }
  const datasets = state.data.datasets || [];
  if (datasets.length === 0) {
    statusText.textContent = state.t('states.no_data_text');
    status.hidden = false;
  } else {
    datasets.forEach(function (ds) { pddList.append(buildDatasetCard(ds)); });
    pddHeading.hidden = false;
  }
  const sets = state.dispersedSets || [];
  if (sets.length > 0) {
    sets.forEach(function (set) { siteList.append(buildSiteCard(set)); });
    siteHeading.hidden = false;
  }
}

// ---- Comparison page (PDD curves and dispersed dose by site) ----
var comparisonChart;
var comparisonOrgan = 'spine';
var comparisonBound = false;

function comparisonSiteKey(set) {
  return String(set.id).replace(/-6mv.*$/, '').replace(/-/g, '_');
}

function comparisonOrgans(sets) {
  const organs = [];
  sets.forEach(function (set) {
    (set.organs || []).forEach(function (organ) {
      if (!organs.includes(organ)) organs.push(organ);
    });
  });
  return organs;
}

function renderComparisonCurves(datasets, rebuild) {
  const t = state.t;
  const wrap = document.getElementById('comparison-curves-wrap');
  const note = document.getElementById('comparison-curves-note');
  const legend = document.getElementById('comparison-legend');
  const canvas = document.getElementById('comparison-canvas');
  legend.replaceChildren();
  if (datasets.length === 0) {
    if (comparisonChart) {
      comparisonChart.destroy();
      comparisonChart = null;
    }
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  note.hidden = datasets.length > 1;
  if (comparisonChart && rebuild) {
    comparisonChart.destroy();
    comparisonChart = null;
  }
  if (!comparisonChart) {
    try {
      comparisonChart = createPddChart(canvas, {
        labels: { xAxis: t('chart.x_axis'), yAxis: t('chart.y_axis') }
      });
    } catch (error) {
      console.error(error);
      return;
    }
  }
  comparisonChart.update({ datasets: datasets.map((d) => localizedDataset(d)) });
  datasets.forEach(function (ds, i) {
    const item = dataEl('li', 'chart-legend__item');
    const swatch = dataEl('span', 'chart-legend__swatch');
    swatch.style.backgroundColor = 'var(--chart-' + ((i % 4) + 1) + ')';
    item.append(swatch);
    item.append(document.createTextNode(datasetName(ds)));
    legend.append(item);
  });
}

function renderComparisonSites(sets) {
  const t = state.t;
  const wrap = document.getElementById('comparison-sites-wrap');
  const organs = comparisonOrgans(sets);
  if (sets.length === 0 || organs.length === 0) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  if (!organs.includes(comparisonOrgan)) comparisonOrgan = organs[0];

  const select = document.getElementById('comparison-organ');
  select.replaceChildren();
  organs.forEach(function (organ) {
    const option = document.createElement('option');
    const key = 'dispersed.organ_' + organ;
    const label = t(key);
    option.value = organ;
    option.textContent = label === key ? organ : label;
    option.selected = organ === comparisonOrgan;
    select.append(option);
  });
  if (!comparisonBound) {
    select.addEventListener('change', function () {
      comparisonOrgan = select.value;
      renderComparison();
    });
    comparisonBound = true;
  }

  const head = document.getElementById('comparison-head');
  const body = document.getElementById('comparison-rows');
  head.replaceChildren();
  body.replaceChildren();
  const corner = dataEl('th', '', t('dispersed.col_age'));
  corner.scope = 'col';
  head.append(corner);
  const byAge = sets.map(function (set) {
    const th = dataEl('th', '', t('dispersed.site_' + comparisonSiteKey(set)));
    th.scope = 'col';
    head.append(th);
    const map = {};
    getDispersedSeries(set, comparisonOrgan).forEach(function (p) {
      map[p.phantom_age] = p;
    });
    return map;
  });
  PHANTOM_AGES.forEach(function (age) {
    const tr = dataEl('tr');
    const rowHead = dataEl('th', '', t('dispersed.age_' + age));
    rowHead.scope = 'row';
    tr.append(rowHead);
    byAge.forEach(function (map) {
      const td = dataEl('td', 'num');
      const point = map[age];
      if (point) {
        td.append(document.createTextNode(String(point.ratio_percent)));
        if (point.status !== 'documented') {
          td.append(document.createTextNode(' '));
          td.append(dataBadge(point.status));
        }
      } else {
        td.append(dataBadge('unavailable'));
      }
      tr.append(td);
    });
    body.append(tr);
  });
}

function renderComparison({ rebuild = false } = {}) {
  const section = document.getElementById('page-comparison');
  if (!section || !state.t) return;
  const status = document.getElementById('comparison-status');
  const statusText = document.getElementById('comparison-status-text');
  status.hidden = true;
  if (!state.data) {
    document.getElementById('comparison-curves-wrap').hidden = true;
    document.getElementById('comparison-sites-wrap').hidden = true;
    if (state.dataError) {
      statusText.textContent = state.t('errors.data_load_failed');
      status.hidden = false;
    }
    return;
  }
  renderComparisonCurves(state.data.datasets || [], rebuild);
  renderComparisonSites(state.dispersedSets || []);
}

let homeChart = null;

function renderHome({ rebuild = false } = {}) {
  const statusWrap = document.getElementById('home-status');
  if (!statusWrap || !state.t) return;
  const t = state.t;
  const statusText = document.getElementById('home-status-text');
  if (!state.data) {
    if (state.dataError) {
      statusText.textContent = t('errors.data_load_failed');
      statusWrap.hidden = false;
    }
    return;
  }
  statusWrap.hidden = true;

  const datasets = state.data.datasets || [];
  const sets = state.dispersedSets || [];

  // PDD curve of the latest loaded dataset (no marker, no range)
  const canvas = document.getElementById('home-canvas');
  const chartEmpty = document.getElementById('home-chart-empty');
  const chartWrap = document.getElementById('home-chart-wrap');
  const caption = document.getElementById('home-chart-caption');
  if (datasets.length === 0) {
    if (homeChart) {
      homeChart.destroy();
      homeChart = null;
    }
    chartEmpty.hidden = false;
    chartWrap.hidden = true;
    caption.textContent = '';
  } else {
    chartEmpty.hidden = true;
    chartWrap.hidden = false;
    const latest = datasets[datasets.length - 1];
    if (homeChart && rebuild) {
      homeChart.destroy();
      homeChart = null;
    }
    if (!homeChart) {
      try {
        homeChart = createPddChart(canvas, {
          labels: { xAxis: t('chart.x_axis'), yAxis: t('chart.y_axis') }
        });
      } catch (error) {
        console.error(error);
      }
    }
    if (homeChart) homeChart.update({ datasets: [localizedDataset(latest)] });
    caption.textContent = datasetName(latest);
  }

  // Dataset chips: open the simulation with the dataset preselected
  const chips = document.getElementById('home-datasets');
  chips.replaceChildren();
  if (datasets.length === 0) {
    chips.append(dataEl('p', 'text-muted', t('states.no_data_text')));
  } else {
    datasets.forEach(function (ds) {
      const chip = dataEl('button', 'dataset-chip');
      chip.type = 'button';
      chip.setAttribute('aria-pressed', 'false');
      const name = dataEl('span', '', datasetName(ds));
      name.dir = 'auto';
      chip.append(name);
      chip.append(dataBadge(ds.status));
      chip.addEventListener('click', function () {
        const select = document.getElementById('dataset-select');
        if (select) {
          select.value = ds.id;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        location.hash = '#simulation';
      });
      chips.append(chip);
    });
  }

  // Documentation status: every number is computed from the loaded files
  const documented = datasets.filter(function (ds) { return ds.status === 'documented'; }).length;
  const docText = document.getElementById('home-doc-text');
  docText.textContent = datasets.length
    ? t('home.documentation_text', { documented: documented, total: datasets.length })
    : t('states.no_data_text');

  let shownRefs = 0;
  if (state.data.referencesById) {
    state.data.referencesById.forEach(function (ref) {
      const s = ref.verification && ref.verification.status;
      if (s !== 'unconfirmed' && s !== 'not_found') shownRefs += 1;
    });
  }

  const byStatus = {};
  let totalPoints = 0;
  datasets.concat(sets).forEach(function (set) {
    (set.points || []).forEach(function (p) {
      totalPoints += 1;
      byStatus[p.status] = (byStatus[p.status] || 0) + 1;
    });
  });

  const list = document.getElementById('home-doc-list');
  list.replaceChildren();
  list.append(dataInfoRow(t('home.count_pdd'), datasets.length, true));
  list.append(dataInfoRow(t('home.count_dispersed'), sets.length, true));
  list.append(dataInfoRow(t('home.count_references'), shownRefs, true));
  list.append(dataInfoRow(t('home.count_points'), totalPoints, true));
  const order = ['documented', 'read_from_graph', 'computed', 'experimental'];
  Object.keys(byStatus).forEach(function (s) {
    if (!order.includes(s)) order.push(s);
  });
  order.forEach(function (s) {
    if (!byStatus[s]) return;
    const row = dataEl('div', 'info-row');
    const dt = dataEl('dt', 'info-row__label');
    dt.append(dataBadge(s));
    row.append(dt);
    const dd = dataEl('dd', 'info-row__value');
    dd.append(dataEl('span', 'ltr', String(byStatus[s])));
    row.append(dd);
    list.append(row);
  });
}

onLanguageChange(() => renderHome({ rebuild: true }));

const REPORT_APP_VERSION = 'b638f74';

const REPORT_WARNING_NOTES = {
  beyond_chest: ['exceeds_thickness', 'estimated'],
  chest_unavailable: ['adult_no_range', ''],
  few_points: ['few_points', 'estimated'],
  estimated_points: ['read_from_graph', 'estimated'],
  experimental: ['experimental', 'danger']
};

let reportChart = null;

function reportFill(id, rows) {
  const el = document.getElementById(id);
  if (el) el.replaceChildren(...rows);
}

function reportNote(t, key, tone, params) {
  const li = dataEl('li', 'warning-note' + (tone ? ' warning-note--' + tone : ''));
  const box = dataEl('div');
  box.append(dataEl('span', 'warning-note__title', t('warnings.' + key + '_title')));
  box.append(dataEl('span', '', t('warnings.' + key, params || {})));
  li.append(box);
  return li;
}

function renderReport({ rebuild = false } = {}) {
  const body = document.getElementById('report-body');
  const empty = document.getElementById('report-empty');
  if (!body || !empty || !state.t) return;
  if (location.hash !== '#report') return;
  const t = state.t;
  const last = state.lastResult;
  const dataset = last && state.data
    ? findAnyDataset(last.datasetId)
    : null;
  const category = last && state.data
    ? getCategory(state.data.anthropometry, last.categoryId)
    : null;

  if (!last || !dataset || !category) {
    empty.hidden = false;
    body.hidden = true;
    if (reportChart) {
      reportChart.destroy();
      reportChart = null;
    }
    return;
  }
  empty.hidden = true;
  body.hidden = false;

  reportFill('report-meta', [
    dataInfoRow(t('report.generated_on'), new Date().toISOString().slice(0, 10), true),
    dataInfoRow(t('report.app_version'), REPORT_APP_VERSION, true),
    dataInfoRow(t('report.interpolation_method'), t('report.method_value'), false)
  ]);

  reportFill('report-inputs', [
    dataInfoRow(t('inputs.age_group'), t('ages.' + last.categoryId), false),
    dataInfoRow(t('inputs.depth'), last.depth + ' ' + t('inputs.depth_unit'), true),
    dataInfoRow(t('inputs.dataset'), datasetName(dataset), false)
  ]);

  reportFill('report-result', [
    dataInfoRow(t('result.title'), last.pdd.toFixed(2) + t('result.unit'), true),
    dataInfoRow(t('source.reference'), dataset.reference_id, true)
  ]);

  reportFill('report-beam', [
    dataInfoRow(t('beam.radiation_type'), dataset.radiation_type === 'photon' ? t('beam.photon') : t('beam.unknown'), false),
    dataInfoRow(t('beam.energy'), dataset.energy_mv + ' MV', true),
    dataInfoRow(t('beam.field_size'), String(dataset.field_size_cm).replace('x', '\u00D7') + ' cm', true),
    dataInfoRow(t('beam.ssd'), dataset.ssd_cm + ' cm', true),
    dataInfoRow(t('beam.device'), dataset.device, false),
    dataInfoRow(t('beam.institution'), datasetInstitution(dataset), false)
  ]);

  const statusRow = dataEl('div', 'info-row');
  statusRow.append(dataEl('dt', 'info-row__label', t('source.data_status')));
  const statusDd = dataEl('dd', 'info-row__value');
  statusDd.append(dataBadge(dataset.status));
  statusRow.append(statusDd);
  reportFill('report-source', [
    dataInfoRow(t('source.dataset'), datasetName(dataset), false),
    statusRow,
    dataInfoRow(t('source.thickness'), formatRange(category.ap_min_cm, category.ap_max_cm, t('source.unit_cm')), true),
    dataInfoRow(t('source.weight'), formatRange(category.weight_min_kg, category.weight_max_kg, t('source.unit_kg')), true)
  ]);

  const notes = [];
  (last.warnings || []).forEach(function (w) {
    const spec = REPORT_WARNING_NOTES[w.code];
    if (spec) notes.push(reportNote(t, spec[0], spec[1], w.params));
  });
  notes.push(reportNote(t, 'ap_note', '', {}));
  notes.push(reportNote(t, 'western_data', '', {}));
  reportFill('report-warnings', notes);

  const refIds = [];
  [dataset.reference_id, category.reference_id].forEach(function (id) {
    if (id && !refIds.includes(id)) refIds.push(id);
  });
  const refItems = [];
  refIds.forEach(function (id) {
    const ref = state.data.referencesById && state.data.referencesById.get(id);
    if (!ref) return;
    const li = dataEl('li', 'reference-item');
    li.append(dataEl('span', 'reference-item__id', id));
    const cite = dataEl('p', 'reference-item__citation', ref.citation);
    cite.dir = 'auto';
    li.append(cite);
    refItems.push(li);
  });
  reportFill('report-references', refItems);

  const canvas = document.getElementById('report-canvas');
  if (reportChart && rebuild) {
    reportChart.destroy();
    reportChart = null;
  }
  if (!reportChart) {
    try {
      reportChart = createPddChart(canvas, {
        labels: { xAxis: t('chart.x_axis'), yAxis: t('chart.y_axis') }
      });
    } catch (error) {
      console.error(error);
    }
  }
  if (reportChart) {
    const range = category.ap_min_cm != null && category.ap_max_cm != null
      ? { min: category.ap_min_cm, max: category.ap_max_cm }
      : null;
    reportChart.update({
      datasets: [localizedDataset(dataset)],
      range: range,
      marker: { depth: last.depth, pdd: last.pdd }
    });
  }
}

(function initReport() {
  const printButton = document.getElementById('report-print');
  if (printButton) printButton.addEventListener('click', function () { window.print(); });
  window.addEventListener('hashchange', function () {
    setTimeout(function () { renderReport({ rebuild: true }); }, 0);
  });
})();

onLanguageChange(() => renderReport({ rebuild: true }));

/* ------------------------------------------------------------------ */
/* CSV import (browser memory only)                                    */
/* ------------------------------------------------------------------ */
let importErrorKey = null;
let importCounter = 0;

function clearImportError() {
  importErrorKey = null;
  setText('dataset-error', '');
  const field = document.getElementById('dataset-field');
  if (field) field.classList.remove('field--invalid');
}

function renderImportUi() {
  const group = document.getElementById('csv-import-group');
  if (group) group.label = state.t('inputs.import_group');
  if (importErrorKey) {
    setText('dataset-error', state.t(importErrorKey));
    const field = document.getElementById('dataset-field');
    if (field) field.classList.add('field--invalid');
  }
}

function showImportError(key) {
  importErrorKey = key;
  renderImportUi();
}

function appendImportedOption(dataset) {
  const select = document.getElementById('dataset-select');
  if (!select) return;
  let group = document.getElementById('csv-import-group');
  if (!group) {
    group = document.createElement('optgroup');
    group.id = 'csv-import-group';
    select.append(group);
  }
  const option = document.createElement('option');
  option.value = dataset.id;
  option.textContent = dataset.name;
  group.append(option);
  renderImportUi();
}

function initCsvImport() {
  const button = document.getElementById('csv-import-button');
  const input = document.getElementById('csv-import-input');
  if (!button || !input) return;

  button.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    clearImportError();
    if (!state.data) {
      showImportError('errors.data_load_failed');
      return;
    }
    if (file.size > 1000000) {
      showImportError('errors.csv_failed');
      return;
    }
    try {
      const text = await file.text();
      const mod = await import('./csv-import.js');
      const parsed = mod.parsePddCsv(text);
      if (!parsed.ok) {
        showImportError('errors.' + parsed.code);
        return;
      }
      importCounter += 1;
      const dataset = mod.buildImportedDataset(parsed.points, file.name, 'imported-' + importCounter);
      importedDatasets.push(dataset);
      appendImportedOption(dataset);
      const select = document.getElementById('dataset-select');
      select.value = dataset.id;
      select.dispatchEvent(new Event('change'));
    } catch (error) {
      console.error('[app] CSV import failed.', error);
      showImportError('errors.csv_failed');
    }
  });
  onLanguageChange(renderImportUi);
}

initCsvImport();

// Dataset names: translated when a key exists, else the name from the file.
function datasetKey(ds) {
  return 'datasets.' + String(ds.id).replace(/-/g, '_');
}

function datasetName(ds) {
  if (!ds) return EMPTY_VALUE;
  if (ds.imported) return ds.name;
  const key = datasetKey(ds);
  const text = state.t(key);
  return text === key ? ds.name : text;
}

function datasetInstitution(ds) {
  if (!ds) return null;
  if (!ds.institution || ds.imported) return ds.institution;
  const key = datasetKey(ds) + '_institution';
  const text = state.t(key);
  return text === key ? ds.institution : text;
}

function localizedDataset(ds) {
  return Object.assign({}, ds, { name: datasetName(ds) });
}

function refreshDatasetOptions() {
  const select = document.getElementById('dataset-select');
  if (!select) return;
  for (const option of select.options) {
    if (!option.value) continue;
    const ds = findAnyDataset(option.value);
    if (ds) option.textContent = datasetName(ds);
  }
}

onLanguageChange(refreshDatasetOptions);

// end of app.js