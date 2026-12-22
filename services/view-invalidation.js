const COMMUNITY = 'GET:/api/community/';
const RECOMMENDATIONS = 'GET:/api/recommendations/';

function invalidateSharedViews(cache) {
  if (!cache?.invalidate) return;
  if (cache.invalidateMatching) {
    // Album merges historically match anywhere in the key, including the query.
    cache.invalidateMatching(
      (key) => key.includes(COMMUNITY) || key.includes(RECOMMENDATIONS)
    );
  } else {
    cache.invalidate(COMMUNITY);
    cache.invalidate(RECOMMENDATIONS);
  }
}

// A list revision is carried by every single-list representation, including
// projections whose item fields did not change.
function invalidateViews(
  cache,
  { users, listIds = null, presence = true, shared = false }
) {
  if (!cache) return;
  if (!cache.invalidateMatching) {
    for (const id of users) cache.invalidate?.(`:${id}`);
    if (shared) invalidateSharedViews(cache);
    return;
  }
  cache.invalidateMatching((key) => {
    if (!key.startsWith('GET:')) return false;
    if (
      shared &&
      (key.startsWith(COMMUNITY) || key.startsWith(RECOMMENDATIONS))
    )
      return true;
    const delimiter = key.lastIndexOf(':');
    if (!users.has(key.slice(delimiter + 1))) return false;
    const path = key.slice(4, delimiter).split('?')[0].replace(/\/$/, '');
    if (path === '/api/lists' || path === '/api/app-bootstrap') return true;
    if (path === '/api/groups') return !listIds;
    if (path === '/api/lists/presence') return presence;
    if (!path.startsWith('/api/lists/')) return false;
    if (!listIds) return true;
    try {
      return listIds.has(decodeURIComponent(path.slice('/api/lists/'.length)));
    } catch {
      return true;
    }
  });
}

module.exports = { invalidateViews, invalidateSharedViews };
