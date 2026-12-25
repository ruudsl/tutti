import { useTranslation } from 'react-i18next';
import type { UitlegVideo } from '../utils/uitlegvideos';

/**
 * Uitlegvideo's met ondertitels. `preload="none"`: zolang niemand op afspelen
 * drukt, kost een video alleen het voorbeeldplaatje.
 */
export function UitlegVideos({ videos }: { videos: UitlegVideo[] }) {
  const { t, i18n } = useTranslation();
  if (videos.length === 0) return null;
  // De stem is Nederlands; wie de app in een andere taal gebruikt, hoort dat vooraf te weten.
  const inHetNederlands = !i18n.language?.startsWith('nl');

  return (
    <>
      {inHetNederlands && <p className="text-light text-sm">{t('userGuide.videos.dutchOnly')}</p>}
      <div className="uitlegvideos">
        {videos.map(({ bestand, titelKey, seconden }) => (
          <figure key={bestand} className="uitlegvideo">
            <video
              controls
              playsInline
              preload="none"
              poster={`/uitleg/${bestand}.jpg`}
              src={`/uitleg/${bestand}.mp4`}
              aria-label={t(titelKey)}
            >
              <track
                kind="captions"
                srcLang="nl"
                label="Nederlands"
                src={`/uitleg/${bestand}.vtt`}
                default={inHetNederlands}
              />
            </video>
            <figcaption>
              {t(titelKey)} <span className="text-light">{t('userGuide.videos.duration', { seconds: seconden })}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </>
  );
}
