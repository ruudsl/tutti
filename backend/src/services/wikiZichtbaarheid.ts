/** Wie een wikipagina mag zien. Gebruikt door de wiki zelf en door het zoeken. */
export function canViewPage(userRole: string, visibility: string): boolean {
  if (visibility === 'public' || visibility === 'members') return true;
  if (visibility === 'committee' && ['admin', 'music_committee', 'conductor', 'board'].includes(userRole)) return true;
  if (visibility === 'admin' && userRole === 'admin') return true;
  return false;
}
