/**
 * Sidebar sections: the list tree splits into "Years" (newest first, fixed
 * order) and "Collections" (the user's own drag order), each under a quiet
 * section label. Album of the Year and User lists follow as their own roots.
 */

export const SIDEBAR_SECTION_LABELS = Object.freeze({
  years: 'Years',
  collections: 'Collections',
});

/**
 * @param {{year?: number|string|null}} a
 * @param {{year?: number|string|null}} b
 * @returns {number} Newest year first
 */
export function compareYearsNewestFirst(a, b) {
  return (Number(b.year) || 0) - (Number(a.year) || 0);
}

/**
 * Split groups into year groups (newest first) and collections (order kept).
 * @template {{isYearGroup?: boolean, year?: number|string|null}} G
 * @param {Array<G>} groups
 * @returns {{years: Array<G>, collections: Array<G>}}
 */
export function splitSidebarSections(groups) {
  const years = groups
    .filter((group) => group.isYearGroup)
    .sort(compareYearsNewestFirst);
  const collections = groups.filter((group) => !group.isYearGroup);
  return { years, collections };
}

/**
 * The full group order sent to /api/groups/reorder after collections are
 * dragged: every year group newest first, then the collections as dropped.
 * @param {Array<{_id: string, isYearGroup?: boolean, year?: number|string|null}>} allGroups
 * @param {Array<string>} collectionOrder - Collection ids in their new order
 * @returns {Array<string>}
 */
export function buildGroupReorder(allGroups, collectionOrder) {
  const yearIds = splitSidebarSections(allGroups).years.map((g) => g._id);
  return [...yearIds, ...collectionOrder];
}

/**
 * Remembers which sidebar sections are folded, per user. Open by default.
 * @param {{storage?: Storage, getScope?: () => string}} [deps]
 */
export function createSectionExpandStore({
  storage = typeof localStorage !== 'undefined' ? localStorage : undefined,
  getScope = () => 'anonymous',
} = {}) {
  const key = () => `sidebarSectionExpanded:${getScope()}`;
  function read() {
    try {
      return JSON.parse(storage?.getItem(key()) || '{}') || {};
    } catch (_error) {
      return {};
    }
  }
  return {
    isExpanded: (section) => read()[section] !== false,
    setExpanded(section, expanded) {
      try {
        storage?.setItem(
          key(),
          JSON.stringify({ ...read(), [section]: expanded })
        );
      } catch (_error) {
        // Persistence is optional.
      }
    },
  };
}

/**
 * Show a section open or folded: the toggle's state, chevron and the
 * groups' visibility.
 * @param {HTMLElement} section - A `.sidebar-section`
 * @param {boolean} expanded
 */
export function setSectionExpanded(section, expanded) {
  const toggle = section.querySelector('[data-sidebar-section-toggle]');
  const chevron = toggle?.querySelector('.section-chevron');
  const groups = section.querySelector('.sidebar-section-groups');
  toggle?.setAttribute('aria-expanded', String(expanded));
  chevron?.classList.toggle('fa-chevron-down', expanded);
  chevron?.classList.toggle('fa-chevron-right', !expanded);
  if (groups) {
    groups.hidden = !expanded;
    groups.inert = !expanded;
  }
}

/**
 * @param {Document} doc
 * @param {'years'|'collections'} key
 * @param {Array<HTMLElement>} groupElements - Rendered `.group-section`s
 * @param {{idPrefix?: string, expanded?: boolean, onToggle?: (key: string, expanded: boolean) => void}} [options]
 * @returns {HTMLElement} The section: a toggle label, then its groups in
 *   `.sidebar-section-groups`
 */
export function createSidebarSection(
  doc,
  key,
  groupElements,
  { idPrefix = '', expanded = true, onToggle } = {}
) {
  const section = doc.createElement('section');
  section.className = 'sidebar-section';
  section.dataset.sidebarSection = key;
  const labelId = `${idPrefix}sidebar-${key}-label`;
  const groupsId = `${idPrefix}sidebar-${key}-groups`;
  section.setAttribute('aria-labelledby', labelId);

  const toggle = doc.createElement('button');
  toggle.type = 'button';
  toggle.id = labelId;
  toggle.className = 'sidebar-section-label';
  toggle.dataset.sidebarSectionToggle = key;
  toggle.setAttribute('aria-controls', groupsId);
  toggle.innerHTML = `<span class="sidebar-section-name">${SIDEBAR_SECTION_LABELS[key]}</span><i class="fas fa-chevron-down fa-fw section-chevron" aria-hidden="true"></i>`;
  toggle.addEventListener('click', () => {
    const next = toggle.getAttribute('aria-expanded') !== 'true';
    onToggle?.(key, next);
  });

  const groups = doc.createElement('div');
  groups.id = groupsId;
  groups.className = 'sidebar-section-groups';
  groupElements.forEach((element) => groups.appendChild(element));

  section.append(toggle, groups);
  setSectionExpanded(section, expanded);
  return section;
}
