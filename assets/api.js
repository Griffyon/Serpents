// Shared by login.html and index.html: the TornBot server address, the session token and the fetch wrapper.
'use strict';

// TornBot on the QNAP behind its HTTPS reverse proxy. For local testing run in the browser console:
// localStorage.setItem('tt-api', 'http://localhost:5196')   (remove the item to go back to the real server)
const API = (() => { try { return localStorage.getItem('tt-api'); } catch { return null; } })() || 'https://griffyon2.myqnapcloud.com:8948';

// The faction logo shown as the whole top bar (it will change later: only this line needs editing).
const LOGO_URL = 'https://factionimages.torn.com/306a50e0-5da9-44cb-b134-95b5f516b067-55744.jpg';

const TOKEN_KEY = 'tt-web-token';
const NAME_KEY = 'tt-web-name';

function getToken() { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } }
function setSession(token, name) {
  try {
    if (token) { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(NAME_KEY, name || ''); }
    else { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(NAME_KEY); }
  } catch { /* private mode: the session lasts for this page only */ }
}

/** Thrown for a non-2xx answer; `status` is the HTTP status (0 = server not reachable). */
class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/**
 * Calls the TornBot web API with the session token. A 401 ends the session and sends the browser to the login page,
 * so no tool page is ever shown without a valid login.
 */
async function api(method, path, body) {
  const headers = { 'Accept': 'application/json' };
  const token = getToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let r;
  try { r = await fetch(API + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError(0, 'Could not reach the server. Try again in a moment.'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/web/login') { toLogin(); throw new ApiError(401, j.error || 'Your session has ended.'); }
  if (!r.ok) throw new ApiError(r.status, j.error || ('The server answered HTTP ' + r.status + '.'));
  return j;
}

function toLogin() {
  setSession(null);
  location.replace('login.html');   // relative on purpose: the site is served from the /Serpents/ subpath on GitHub Pages
}

/** Puts the logo into every element with class "logo-bar". */
function showLogo() {
  for (const bar of document.querySelectorAll('.logo-bar')) {
    const img = document.createElement('img');
    img.src = LOGO_URL;
    img.alt = 'Faction logo';
    bar.replaceChildren(img);
  }
}

// ---------- user options (loaded by index.html from /web/me, changed on the settings and travel pages) ----------
// timeDisplay 'Tct' | 'Local'; method 'Standard' | 'Airstrip' | 'Wlt' | 'Business'.
const SETTINGS = { timeDisplay: 'Tct', method: 'Standard' };

// ---------- formatting helpers ----------
const pad2 = n => String(n).padStart(2, '0');
const fmt = {
  money: n => n == null ? '–' : (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US'),
  num: n => n == null ? '–' : n.toLocaleString('en-US'),
  /**
   * A moment (Unix seconds; the server always sends UTC) as "HH:MM TCT" or, with the Local setting, "HH:MM" in the browser's
   * time zone. Every time on the site goes through this, so no TCT time is shown when Local is chosen.
   */
  time: (unix, seconds) => {
    const d = new Date(unix * 1000), local = SETTINGS.timeDisplay === 'Local';
    const h = local ? d.getHours() : d.getUTCHours(), m = local ? d.getMinutes() : d.getUTCMinutes(), s = local ? d.getSeconds() : d.getUTCSeconds();
    return pad2(h) + ':' + pad2(m) + (seconds ? ':' + pad2(s) : '') + (local ? '' : ' TCT');
  },
  /** The name of the clock in use, for headings: "TCT" or "local time". */
  zone: () => SETTINGS.timeDisplay === 'Local' ? 'local time' : 'TCT',
  /** "1h 05m", "12m", "45s". */
  dur: secs => {
    secs = Math.max(0, Math.round(secs));
    if (secs < 60) return secs + 's';
    const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
    return h > 0 ? h + 'h ' + String(m).padStart(2, '0') + 'm' : m + 'm';
  },
  /** "in 12m" / "5m ago". */
  rel: (unix, now) => unix >= now ? 'in ' + fmt.dur(unix - now) : fmt.dur(now - unix) + ' ago',
};

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
