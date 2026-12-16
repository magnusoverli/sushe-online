/**
 * A fast miss (including an exhausted provider budget) must not win the
 * race against another provider which can still return a track list.
 * @template T
 * @param {Array<Promise<T & {tracks: unknown[]} | null>>} requests
 */
async function firstTrackList(requests) {
  try {
    return await Promise.any(
      requests.map(async (request) => {
        const result = await request;
        if (!result?.tracks?.length) throw new Error('No tracks found');
        return result;
      })
    );
  } catch {
    return null;
  }
}

module.exports = { firstTrackList };
