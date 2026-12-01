export function summarySourceLabel(source) {
  if (source === 'lastfm') return 'Last.fm';
  if (source === 'claude') return 'Claude';
  if (source === 'wikipedia') return 'Wikipedia';
  return source || '';
}
