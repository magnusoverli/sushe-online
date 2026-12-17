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
 * @param {Document} doc
 * @param {'years'|'collections'} key
 * @param {Array<HTMLElement>} groupElements - Rendered `.group-section`s
 * @param {string} [idPrefix] - Keeps the label id unique per container
 * @returns {HTMLElement} The section, its groups in `.sidebar-section-groups`
 */
export function createSidebarSection(doc, key, groupElements, idPrefix = '') {
  const section = doc.createElement('section');
  section.className = 'sidebar-section';
  section.dataset.sidebarSection = key;
  const labelId = `${idPrefix}sidebar-${key}-label`;
  section.setAttribute('aria-labelledby', labelId);

  const label = doc.createElement('h3');
  label.id = labelId;
  label.className = 'sidebar-section-label';
  label.textContent = SIDEBAR_SECTION_LABELS[key];

  const groups = doc.createElement('div');
  groups.className = 'sidebar-section-groups';
  groupElements.forEach((element) => groups.appendChild(element));

  section.append(label, groups);
  return section;
}
