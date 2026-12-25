import { ROLES } from './constants';

/**
 * De uitlegvideo's bij de Handleiding.
 *
 * De bestanden staan in `public/uitleg/`: per video een mp4, de ondertitels
 * (.vtt) en een voorbeeldplaatje (.jpg) met dezelfde naam. Ze worden pas
 * opgehaald als iemand op afspelen drukt, en gaan niet mee in de offline-opslag.
 * De gesproken tekst staat in `docs/videos/SPREEKTEKSTEN.md`.
 */
export interface UitlegVideo {
  bestand: string;
  titelKey: string;
  seconden: number;
  /** Het onderdeel van de Handleiding waar de video bij hoort. */
  onderdeel: string;
  roles?: string[];
}

export const UITLEGVIDEOS: UitlegVideo[] = [
  { bestand: '01-inloggen', titelKey: 'userGuide.videos.login', seconden: 46, onderdeel: 'getting-started' },
  { bestand: '02-aanmelden', titelKey: 'userGuide.videos.attendance', seconden: 35, onderdeel: 'rehearsals' },
  { bestand: '03-bladmuziek', titelKey: 'userGuide.videos.sheetMusic', seconden: 45, onderdeel: 'my-music' },
  { bestand: '04-op-je-telefoon', titelKey: 'userGuide.videos.phone', seconden: 41, onderdeel: 'getting-started' },
  { bestand: '05-tweestap', titelKey: 'userGuide.videos.twoStep', seconden: 53, onderdeel: 'profile' },
  {
    bestand: '06-beheerder-start',
    titelKey: 'userGuide.videos.adminStart',
    seconden: 47,
    onderdeel: 'getting-started',
    roles: [ROLES.ADMIN],
  },
  {
    bestand: '07-leden-toevoegen',
    titelKey: 'userGuide.videos.addMembers',
    seconden: 60,
    onderdeel: 'manage-members',
    roles: [ROLES.ADMIN],
  },
  {
    bestand: '08-bladmuziek-uploaden',
    titelKey: 'userGuide.videos.uploadMusic',
    seconden: 43,
    onderdeel: 'upload-music',
    roles: [ROLES.ADMIN, ROLES.MUSIC_COMMITTEE],
  },
];
