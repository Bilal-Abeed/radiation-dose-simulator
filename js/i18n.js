/**
 * Minimal UI-string translation for the dose simulator.
 *
 * - createTranslator() is pure (no DOM), so it can be tested in Node.
 * - loadLocale(), applyTranslations() and setLanguage() touch fetch and
 *   the document, and are used by the browser only.
 *
 * A missing key never produces guessed text: t() returns the key itself
 * and logs a warning, so gaps are visible during development.
 */

export const SUPPORTED_LANGUAGES = ['ar', 'en'];
export const DEFAULT_LANGUAGE = 'ar';

/** Languages written right-to-left. */
const RTL_LANGUAGES = new Set(['ar']);

/** Resolve a dotted path such as "warnings.out_of_range" inside a nested object. */
function lookup(messages, key) {
  let node = messages;
  for (const part of key.split('.')) {
    if (node === null || typeof node !== 'object' || !(part in node)) {
      return undefined;
    }
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/** Replace {name} placeholders. A placeholder with no value is left as written. */
function interpolate(template, params) {
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  );
}

/**
 * @param {object} messages nested message tree (the parsed locale JSON)
 * @returns {(key: string, params?: Record<string, string|number>) => string}
 */
export function createTranslator(messages) {
  return function t(key, params = {}) {
    const template = lookup(messages, key);
    if (template === undefined) {
      console.warn(`[i18n] Missing translation key: ${key}`);
      return key;
    }
    return interpolate(template, params);
  };
}

/**
 * Fetch and parse a locale file.
 * @param {string} lang one of SUPPORTED_LANGUAGES
 * @param {string} [basePath] folder that holds the locale files
 * @returns {Promise<object>}
 */
export async function loadLocale(lang, basePath = 'locales') {
  if (!SUPPORTED_LANGUAGES.includes(lang)) {
    throw new Error(`Unsupported language: ${lang}`);
  }
  const response = await fetch(`${basePath}/${lang}.json`);
  if (!response.ok) {
    throw new Error(`Could not load locale "${lang}" (HTTP ${response.status}).`);
  }
  return response.json();
}

/**
 * Fill translatable elements under root.
 *   data-i18n="key"                      sets the text content
 *   data-i18n-attr="aria-label:key;..."  sets attributes (e.g. aria-label, title)
 */
export function applyTranslations(t, root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of el.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split(':').map((s) => s.trim());
      if (attr && key) {
        el.setAttribute(attr, t(key));
      }
    }
  }
}

/** Set lang and dir on <html>. */
export function setDocumentLanguage(lang) {
  const root = document.documentElement;
  root.lang = lang;
  root.dir = RTL_LANGUAGES.has(lang) ? 'rtl' : 'ltr';
}

/**
 * Load a language, apply it to the page, and return its translator.
 * @param {string} lang
 * @returns {Promise<(key: string, params?: object) => string>}
 */
export async function setLanguage(lang = DEFAULT_LANGUAGE) {
  const messages = await loadLocale(lang);
  const t = createTranslator(messages);
  setDocumentLanguage(lang);
  applyTranslations(t);
  return t;
}