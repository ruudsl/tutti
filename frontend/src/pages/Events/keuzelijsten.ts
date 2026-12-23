/** Soorten, statussen en antwoorden van een evenement. */

export const EVENT_TYPES = [
  { value: 'performance', label: 'Optreden' },
  { value: 'rehearsal', label: 'Repetitie' },
  { value: 'meeting', label: 'Vergadering' },
  { value: 'social', label: 'Sociaal' },
  { value: 'workshop', label: 'Workshop' },
  { value: 'other', label: 'Overig' },
];

export const STATUS_OPTIONS = [
  { value: 'planned', label: 'Gepland', color: 'bg-blue-100 text-blue-800' },
  { value: 'confirmed', label: 'Bevestigd', color: 'bg-green-100 text-green-800' },
  { value: 'cancelled', label: 'Geannuleerd', color: 'bg-red-100 text-red-800' },
  { value: 'completed', label: 'Afgerond', color: 'bg-gray-100 text-gray-800' },
];

export const ATTENDANCE_STATUS = [
  { value: 'attending', label: 'Aanwezig', icon: 'checkCircle', color: 'text-green-600' },
  { value: 'not_attending', label: 'Afwezig', icon: 'xCircle', color: 'text-red-600' },
  { value: 'maybe', label: 'Misschien', icon: 'helpCircle', color: 'text-yellow-600' },
] as const;
