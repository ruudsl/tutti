/** De naam van een kleurknop, zodat een schermlezer "Rood" zegt en niet "#ef4444". */
const SLEUTELS: Record<string, string> = {
  '#ef4444': 'red',
  '#f87171': 'red',
  '#f97316': 'orange',
  '#eab308': 'yellow',
  '#fbbf24': 'yellow',
  '#22c55e': 'green',
  '#34d399': 'green',
  '#14b8a6': 'teal',
  '#3b82f6': 'blue',
  '#60a5fa': 'blue',
  '#8b5cf6': 'purple',
  '#a78bfa': 'purple',
  '#ec4899': 'pink',
  '#6b7280': 'gray',
};

export function kleurnaam(t: (sleutel: string) => string, hex: string): string {
  const sleutel = SLEUTELS[hex.toLowerCase()];
  return sleutel ? t(`kleuren.${sleutel}`) : hex;
}
