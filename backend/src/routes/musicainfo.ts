import { Router, Response } from 'express';
import { authenticateToken, AuthRequest } from '../middleware/auth';
import { asyncHandler, ApiError } from '../middleware/errorHandler';
import logger from '../utils/logger';
import { beschermdeFetch } from '../utils/veerkracht';
import { attribuut, dichtstbij, elementen, leesHtml, tekstVan, volgendElement } from '../utils/htmlLezen';

const router = Router();

const MUSICAINFO_BASE = 'https://en.musicainfo.net';
const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,nl;q=0.8,de;q=0.7',
  'Accept-Encoding': 'gzip, deflate, br',
  Connection: 'keep-alive',
};

interface SearchResult {
  title: string;
  composer: string;
  arranger: string;
  articleNumber: string;
  detailUrl: string;
  publisher: string;
  duration: string;
  difficulty: string;
}

interface DetailResult {
  title: string;
  composer: string;
  arranger: string;
  publisher: string;
  duration: string;
  durationSeconds: number;
  difficulty: string;
  instrumentation: string;
  articleNumber: string;
}

/**
 * Een query-parameter hoeft geen tekst te zijn: bij ?q=a&q=b maakt Express er
 * een lijst van, en bij ?q[x]=1 een object. Rechtstreeks .trim() aanroepen
 * loopt daarop stuk en levert een 500 op, terwijl er niets aan onze kant mis
 * is. Alles wat geen tekst is telt hier daarom als niet ingevuld, waarna de
 * gewone controle er een nette 400 van maakt.
 */
function alsTekst(waarde: unknown): string {
  return typeof waarde === 'string' ? waarde.trim() : '';
}

/**
 * Parse a duration string like "05:30" or "5:30" into seconds
 */
export function parseDurationToSeconds(durationStr: string): number {
  if (!durationStr) return 0;
  // Match patterns like "05:30", "5:30", "1:05:30"
  const match = durationStr.match(/(\d+):(\d{2})(?::(\d{2}))?/);
  if (!match) return 0;
  if (match[3]) {
    // hh:mm:ss
    return parseInt(match[1]) * 3600 + parseInt(match[2]) * 60 + parseInt(match[3]);
  }
  // mm:ss
  return parseInt(match[1]) * 60 + parseInt(match[2]);
}

/**
 * Hoe lang we hooguit op musicainfo.net wachten.
 *
 * Zonder limiet blijft een verzoek aan een trage of hangende site staan tot
 * de andere kant hem sluit. Onze eigen aanvraag blijft dan net zo lang open,
 * met een verbinding en een werker eraan vast. Beter is: opgeven en de
 * gebruiker een 502 geven, want dat is wat het is.
 */
const MUSICAINFO_TIMEOUT_MS = 15000;

/**
 * Fetch a page from musicainfo.net with browser-like headers
 */
async function fetchPage(url: string): Promise<string> {
  const response = await beschermdeFetch(
    'musicainfo',
    url,
    { headers: BROWSER_HEADERS, redirect: 'follow' },
    { tijdslimietMs: MUSICAINFO_TIMEOUT_MS },
  );

  if (!response.ok) {
    throw new ApiError(502, `MusicaInfo gaf status ${response.status}`);
  }

  return await response.text();
}

/**
 * GET /musicainfo/search?q=<title> - Search musicainfo.net for sheet music
 */
router.get(
  '/search',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const query = alsTekst(req.query.q);
    if (!query) {
      throw new ApiError(400, 'Vul een zoekterm in.');
    }

    const searchUrl = `${MUSICAINFO_BASE}/ergebnis.php?kat=2&vol=${encodeURIComponent(query)}`;
    logger.info(`MusicaInfo search: ${searchUrl}`);

    let html: string;
    try {
      html = await fetchPage(searchUrl);
    } catch (err: any) {
      logger.error('MusicaInfo fetch error:', err.message);
      throw new ApiError(502, 'MusicaInfo.net is niet bereikbaar. Mogelijk blokkeert de site automatische verzoeken.');
    }

    const pagina = leesHtml(html);
    const results: SearchResult[] = [];

    // Strategy 1: Look for table rows with links to detail.php
    for (const link of elementen(pagina, 'a')) {
      const href = attribuut(link, 'href');
      if (!href.includes('detail.php')) continue;
      const artnrMatch = href.match(/artnr=(\d+)/);
      if (!artnrMatch) continue;

      const articleNumber = artnrMatch[1];
      const row = dichtstbij(link, 'tr');
      const cells = row ? elementen(row, 'td') : [];

      if (cells.length >= 2) {
        // Try to extract data from table cells
        const cellTexts = cells.map(tekstVan);
        results.push({
          title: tekstVan(link) || cellTexts[0] || '',
          composer: cellTexts[1] || '',
          arranger: cellTexts[2] || '',
          articleNumber,
          detailUrl: `${MUSICAINFO_BASE}/detail.php?kat=2&artnr=${articleNumber}`,
          publisher: cellTexts[3] || '',
          duration: '',
          difficulty: '',
        });
      } else {
        // Fallback: just use the link text
        results.push({
          title: tekstVan(link),
          composer: '',
          arranger: '',
          articleNumber,
          detailUrl: `${MUSICAINFO_BASE}/detail.php?kat=2&artnr=${articleNumber}`,
          publisher: '',
          duration: '',
          difficulty: '',
        });
      }
    }

    // Deduplicate by article number
    const seen = new Set<string>();
    const uniqueResults = results.filter((r) => {
      if (seen.has(r.articleNumber)) return false;
      seen.add(r.articleNumber);
      return true;
    });

    res.json({
      query,
      resultCount: uniqueResults.length,
      results: uniqueResults.slice(0, 50),
      searchUrl,
    });
  }),
);

/**
 * GET /musicainfo/detail?artnr=<number> - Get detail info from musicainfo.net
 */
router.get(
  '/detail',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const artnr = alsTekst(req.query.artnr);
    if (!artnr) {
      throw new ApiError(400, 'Het artikelnummer is verplicht.');
    }

    const detailUrl = `${MUSICAINFO_BASE}/detail.php?kat=2&artnr=${encodeURIComponent(artnr)}`;
    logger.info(`MusicaInfo detail: ${detailUrl}`);

    let html: string;
    try {
      html = await fetchPage(detailUrl);
    } catch (err: any) {
      logger.error('MusicaInfo fetch error:', err.message);
      throw new ApiError(502, 'MusicaInfo.net is niet bereikbaar.');
    }

    const pagina = leesHtml(html);
    const result: DetailResult = {
      title: '',
      composer: '',
      arranger: '',
      publisher: '',
      duration: '',
      durationSeconds: 0,
      difficulty: '',
      instrumentation: '',
      articleNumber: artnr,
    };

    // Strategy: Extract label-value pairs from tables and definition lists
    // musicainfo.net typically uses tables with label cells and value cells

    // Look for table-based label-value pairs
    for (const row of elementen(pagina, 'tr')) {
      const cells = elementen(row, 'td', 'th');
      if (cells.length >= 2) {
        const label = tekstVan(cells[0]).toLowerCase();
        const value = tekstVan(cells[1]);

        if (!value) continue;

        if (label.includes('title') || label.includes('titel')) {
          if (!result.title) result.title = value;
        } else if (label.includes('composer') || label.includes('komponist') || label.includes('compon')) {
          result.composer = value;
        } else if (label.includes('arranger') || label.includes('arrangeur') || label.includes('bearb')) {
          result.arranger = value;
        } else if (
          label.includes('duration') ||
          label.includes('dauer') ||
          label.includes('speelduur') ||
          label.includes('playing time')
        ) {
          result.duration = value;
          result.durationSeconds = parseDurationToSeconds(value);
        } else if (
          label.includes('difficulty') ||
          label.includes('schwierigkeit') ||
          label.includes('moeilijk') ||
          label.includes('grade')
        ) {
          result.difficulty = value;
        } else if (label.includes('publisher') || label.includes('verlag') || label.includes('uitgever')) {
          result.publisher = value;
        } else if (label.includes('instrumentation') || label.includes('besetzung') || label.includes('bezetting')) {
          result.instrumentation = value;
        }
      }
    }

    // Also look for dt/dd pairs (definition lists)
    for (const dt of elementen(pagina, 'dt')) {
      const label = tekstVan(dt).toLowerCase();
      const volgende = volgendElement(dt);
      const value = volgende?.name === 'dd' ? tekstVan(volgende) : '';
      if (!value) continue;

      if (label.includes('duration') || label.includes('dauer') || label.includes('speelduur')) {
        result.duration = value;
        result.durationSeconds = parseDurationToSeconds(value);
      } else if (
        label.includes('difficulty') ||
        label.includes('schwierigkeit') ||
        label.includes('moeilijk') ||
        label.includes('grade')
      ) {
        result.difficulty = value;
      } else if (label.includes('composer') || label.includes('komponist')) {
        result.composer = value;
      } else if (label.includes('arranger') || label.includes('arrangeur')) {
        result.arranger = value;
      }
    }

    // Fallback: look for specific text patterns in the page content
    if (!result.duration) {
      const bodyText = tekstVan(elementen(pagina, 'body')[0] ?? pagina);
      const durationMatch = bodyText.match(
        /(?:Duration|Dauer|Speelduur|Playing\s*time)[:\s]*(\d{1,2}:\d{2}(?::\d{2})?)/i,
      );
      if (durationMatch) {
        result.duration = durationMatch[1];
        result.durationSeconds = parseDurationToSeconds(durationMatch[1]);
      }
    }

    if (!result.difficulty) {
      const bodyText = tekstVan(elementen(pagina, 'body')[0] ?? pagina);
      const diffMatch = bodyText.match(/(?:Difficulty|Schwierigkeit|Moeilijkheid|Grade)[:\s]*([^\n\r,]{1,30})/i);
      if (diffMatch) {
        result.difficulty = diffMatch[1].trim();
      }
    }

    // Try to get the title from the page <title> or h1
    if (!result.title) {
      const pageTitle = tekstVan(elementen(pagina, 'h1')[0]) || tekstVan(elementen(pagina, 'title')[0]);
      // Clean up title like "MusicaInfo.net/details/Title (12345)"
      const titleMatch = pageTitle.match(/details\/(.+?)\s*\(/);
      if (titleMatch) {
        result.title = titleMatch[1].trim();
      } else {
        result.title = pageTitle;
      }
    }

    res.json(result);
  }),
);

export default router;
