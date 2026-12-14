interface Env {
  GAME_SERVER: DurableObjectNamespace;
  ASSETS: Fetcher;
}

// Logo hry se mění podle svátků a ročního období (český čas). Každé období má složku
// v public/ se stejnými soubory jako obyčejné logo; mimo ně je to obyčejný duhový had.
const ICONS = ['/icon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/favicon-32.png', '/apple-touch-icon.png'];

function pragueDate(now: Date): [number, number, number] {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(now)
    .split('-')
    .map(Number);
  return [y, m, d];
}

// Velikonoční neděle (gregoriánský kalendář)
function easter(y: number): number {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, month - 1, day);
}

function iconSeason(now = new Date()): string | null {
  const [y, m, d] = pragueDate(now);
  const md = m * 100 + d;
  if (md >= 1110 && md <= 1226) return 'mikulas'; // Mikuláš a Vánoce
  if (md >= 1227 || md <= 102) return 'silvestr';
  if (md >= 207 && md <= 214) return 'valentyn';
  const days = (Date.UTC(y, m - 1, d) - easter(y)) / 86400000;
  if (days >= -7 && days <= 1) return 'velikonoce';
  if (md >= 1020 && md <= 1102) return 'halloween';
  if (md >= 701 && md <= 831) return 'leto';
  if (m <= 2) return 'zima'; // leden a únor
  return null;
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  const path = url.pathname;
  // /api/hra/… je totéž co /api/stats/… – blokovače reklam adresy se slovem „stats“ často blokují
  // (pak třeba žebříček psal „Nejde načíst“).
  if (path.startsWith('/api/hra/')) {
    const id = context.env.GAME_SERVER.idFromName('global');
    const target = new URL(context.request.url);
    target.pathname = '/api/stats/' + path.slice('/api/hra/'.length);
    return context.env.GAME_SERVER.get(id).fetch(new Request(target, context.request));
  }
  const isApi = path.startsWith('/api/stats/') || path.startsWith('/api/progress/');
  if (isApi || context.request.headers.get('Upgrade') === 'websocket') {
    const id = context.env.GAME_SERVER.idFromName('global');
    return context.env.GAME_SERVER.get(id).fetch(context.request);
  }
  if (path === '/manifest.webmanifest') {
    // Ikony aplikace v každém období pod jinou adresou (/leto/…, /mikulas/…) – podle toho nainstalovaná
    // aplikace (Chrome, Edge) pozná, že se logo změnilo, a ikonu vymění při dalším otevření.
    const res = await context.next();
    const season = iconSeason();
    if (!season) {
      const out = new Response(res.body, res);
      out.headers.set('Cache-Control', 'public, max-age=3600');
      return out;
    }
    const manifest = await res.json<{ icons?: { src: string }[] }>();
    for (const icon of manifest.icons ?? []) icon.src = icon.src.replace(/^\/icon-/, `/${season}/icon-`);
    return new Response(JSON.stringify(manifest), {
      headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' },
    });
  }
  if (ICONS.includes(path)) {
    const season = iconSeason();
    const res = season
      ? await context.env.ASSETS.fetch(new Request(new URL(`/${season}${path}`, url), context.request))
      : await context.next();
    // krátké cachování, ať se logo na začátku a konci období samo přepne
    const out = new Response(res.body, res);
    out.headers.set('Cache-Control', 'public, max-age=3600');
    return out;
  }
  return context.next();
};
