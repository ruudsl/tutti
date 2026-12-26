/**
 * Beeldpunten per CSS-pixel voor een klein voorbeeld van een pagina. Zonder dit
 * rekt een telefoon of tablet het plaatje op en is de titel onleesbaar. Boven
 * de twee zie je geen verschil meer, maar kost elk voorbeeld wel meer geheugen.
 */
export function tekendichtheid(): number {
  return Math.min(2, Math.max(1, window.devicePixelRatio || 1));
}
