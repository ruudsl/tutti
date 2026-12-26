/**
 * De kopieën die de service worker en Mijn muziek in de browser bewaren.
 *
 * Ze dragen geen gebruikersnaam. Bleven ze na het uitloggen staan, dan zag de
 * volgende op een gedeelde tablet bij traag internet de gegevens van een ander.
 */

/** Wat van de app zelf is en van niemand in het bijzonder: de pagina's en de lettertypen. */
const VAN_DE_APP = /^(workbox-precache|font-cache|google-fonts)/;

export async function wisBewaardeAntwoorden(): Promise<void> {
  if (typeof caches === 'undefined') return;
  const namen = await caches.keys();
  await Promise.all(namen.filter((naam) => !VAN_DE_APP.test(naam)).map((naam) => caches.delete(naam)));
}
