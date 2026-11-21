/**
 * js/app.js — application shell for the dose simulator.
 *
 * This step covers: language, data loading, hash navigation, the "More"
 * menu (phone/tablet) and the collapsible side nav (desktop).
 * Simulation logic is added in the next steps.
 */

import { setLanguage, DEFAULT_LANGUAGE } from './i18n.js';
import { loadAll } from './data.js';

const PAGES = ['home', 'simulation', 'data', 'comparison', 'references', 'report'];
const DEFAULT_PAGE = 'home';
/** Pages reachable only through the "More" menu on phone/tablet. */
const MORE_PAGES = ['references', 'report'];
const SIDE_NAV_STORAGE_KEY = 'dose-simulator.sideNavCollapsed';

/** Shared state, read by the simulation code added later. */
export const state = {
  t: (key) => key,
  data: null,
  dataError: null,
};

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

  // Choosing an item closes it (navigation itself happens through the hash).
  menu.addEventListener('click', (event) => {
    if (event.target.closest('a')) closeMoreMenu();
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
/* Start-up                                                            */
/* ------------------------------------------------------------------ */

async function init() {
  // 1. Language first, so every later piece of text can use state.t.
  try {
    state.t = await setLanguage(DEFAULT_LANGUAGE);
  } catch (error) {
    console.error('[app] Could not load the language file.', error);
  }

  // 2. Navigation works even if the data fails to load.
  initNavigation();
  initMoreMenu();
  initSideNav();

  // 3. Data. The loading and error screens are added with the simulation page.
  try {
    state.data = await loadAll();
    if (state.data.problems.length > 0) {
      console.warn('[app] Some datasets were skipped:', state.data.problems);
    }
  } catch (error) {
    state.dataError = error;
    console.error('[app] Could not load the data files.', error);
  }
}

init();

// end of app.js