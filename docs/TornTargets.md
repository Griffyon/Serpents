# TornTargets – user guide

## Member site (new, `login.html` + `index.html`)
The site is being restyled from scratch (2026-12-14). It is a Torn-like page in a darker tone: the faction logo is the whole top bar, a menu on the left, boxed content on the right. It talks to TornBot (`/web/*` endpoints, see `TornBot/Docs/TornBot.md` "Website"), so it needs a TornBot version with those endpoints.

Files:
- `login.html`: the login page. No tool is shown before logging in: `index.html` sends you here when you have no session, and every 401 from the server does the same.
- `index.html`: the shell (logo bar, menu, content). Pages are `#name` routes; only `#travel` exists now.
- `assets/site.css` (all styling; colours are variables at the top), `assets/api.js` (server address, logo URL, session token, formatting), `assets/travel.js` (the travel page).
- `old/`: the previous `index.html` (faction list) and a copy of `verify.html`, kept for reference. `verify.html` itself stays at the root because the bot's `/verify` link points to it; `war.html` is unchanged.

Logging in:
- Enter your Torn API key and your FFScouter key (both 16 letters/digits) and click **Log in**. The server checks both keys.
- Your Torn account must already be linked to Discord with **/verify** in your faction's Discord server; otherwise the login is refused with that message.
- The valid keys replace the keys the bot has stored for you. The session lasts 7 days; the token is kept in local storage (`tt-web-token`). **Log out** in the menu ends it on the server.

Menu: **Back to Torn** at the top (opens `www.torn.com` in the same frame), **Travel**, your name, **Settings** (⚙), **Log out**.

Desktop and phone: on screens up to 760 px wide the menu is hidden behind the ☰ button at the top left of the logo bar. It slides in from the left; tap ✕, the shaded page or Escape to close it, and choosing a page closes it too. On the travel page the tables switch to two rows per record so nothing runs off the screen: **Monitored items** shows country, stock and profit, with cost, flight time and the restocks on a full-width row below; **Add a monitor** shows item, country and the add buttons (country code, for example "+ MEX", and "+ any"), with stock, cost and profit below (market and bazaar columns only on desktop). Rotating the phone past 760 px switches the layout at once.

### Settings page (`#settings`, `assets/settings.js`)
- **Show times in** TCT (Torn City Time = UTC) or **my local time** (the browser's time zone). With local time, every time on the site is converted and no TCT time is shown. The page shows the current time and your time zone as a check.
- **Preferred flight method**: the same setting as "Travel method" on the travel page (changing one changes the other).
- Saved on the server per user (`PUT /web/options`), so the settings follow you between PC and phone.

Logo: the URL is `LOGO_URL` at the top of `assets/api.js`.

Server address: `API` in `assets/api.js` (the QNAP). For local testing set `localStorage.setItem('tt-api', 'http://localhost:5196')` in the browser console; remove it to go back.

### Travel page
- **Your travel**: where you are (in Torn, abroad, flying to X with landing time). Options, saved on the server per user:
  - **Travel method** (Standard airline, Airstrip, WLT, Business class): only used to compute flight times on this page.
  - **Show next N restocks** (1 to 4): for sold-out shops, the next N expected restocks, so you can plan a long flight.
  - **Profit per item from** market price or lowest bazaar price (Weav3r). Profit = that price - shop cost.
- **Monitored items** (refreshed every 5 s while the tab is visible): per watch the item, rule, market and bazaar price and restock delay, then one row per country (every selling country for an "any country" watch): stock, cost, profit, flight time and, when sold out, the next restocks with "leave at HH:MM TCT" (expected window start minus your flight time), "leave now" or "too late". A **P** marks a time from Prometheus (later ones add the item's delay). **Remove** stops the watch.
- **Add a monitor**: every item in every foreign shop, searchable by name and filterable by country and "in stock only". **+ Country** monitors it in that country, **+ any** in every country. The "alert from N in stock, profit at least $X" fields apply to the new monitor (the alert profit uses the market price, as in Discord). Monitors are the same as Discord's `/watch` (max 25, alerts in the Discord monitor DM) and need the `travel` feature on in your faction's server. The list refreshes every 60 s; bazaar prices show only for items someone monitors (Weav3r is polled sparingly).
- Times are TCT or local time, as chosen on the settings page.

Not verified: the site against a real TornBot (checked only against a local mock of the API, at desktop width and in a 390 px wide frame).

---

## Old faction page (`old/index.html`)
The sections below describe the old single page, now kept in `old/`. It lists the members of a Torn faction with their Fair Fight (FF) value, activity and hospital time. It runs entirely in your browser and has no backend.

## What you need
- A Torn API key. A public-level key is enough; a limited or full key also works.
- An FFScouter API key.
- Both keys are 16 letters/digits.

## Open the page
Open `TornTargets/index.html` in a modern browser (double-click, or serve the folder with any static web server).

## Log in
1. Enter your Torn API key and your FFScouter API key.
2. Click **Log in**. Both keys are checked against their services.
3. Until you are logged in, everything below the login box is disabled.
4. Once logged in, the login box disappears and only a **Log out** button remains, top right next to the title. Click it to lock the page and show the login box again.

Storage (browser local storage):
- Your keys are saved after a successful login, so the fields are filled in next time. You still click **Log in** each visit.
- The last selected faction (name and ID) is saved. After logging in, that faction opens automatically.
- **Log out** locks the page but does not delete the saved keys or faction. To wipe them, clear this site's data in your browser.
- Keys are sent only to `api.torn.com` and `ffscouter.com`.

## Choose a faction
- Type a faction name and click **Search** (or press Enter), then click a result.
- Or type a numeric faction ID to open that faction directly. A faction whose name is only digits cannot be found by name.

## Reading the table
| Column | Meaning |
|---|---|
| User / ID / Lvl | Member name (links to the Torn profile), user ID and level. |
| Status | A ball: green = online, orange = idle, gray = offline. Hover an idle or offline ball to see when the last action was (relative time plus the exact local date/time). Sorting puts online first, then idle, then offline. The column header shows `(online/idle)` counts for the whole faction (ignoring filters), updated whenever the numbers change. Hover the numbers for an explanation; hovering the rest of the header still shows the sort tooltip. |
| FF | Fair Fight from FFScouter. `?` means FFScouter has no data for that player. |
| Est. stats | FFScouter's battle-stat estimate. |
| State | Torn state: Okay, Hospital, Traveling, Abroad, Jail, and so on. |
| Hospital | Time left in hospital as `hh:mm:ss`, counting down every second. Blank if not in hospital. When the countdown reaches zero the player is treated as out of hospital straight away (state Okay, no time), so when sorted on Hospital the player drops out of the hospital group at once. Under 30 seconds the cell turns solid red with bold white text, so a player about to leave hospital stands out. |
| Attack | ⚔️ opens the Torn attack page for that player in a new tab. Next to it, 📋 copies a one-line summary to the clipboard (a ✓ appears briefly): `<username> - <attack link> - <other info>`, where the other info is `[hh:mm:ss] [ONLINE] [FF x.xx]`. If there is no other info, the last ` - ` part is left out. The time is the remaining hospital time and is left out when the player is not in hospital; `ONLINE` is added only when the player is online; the FF part is left out when FF is unknown. Example: `Bob - https://www.torn.com/page.php?sid=attack&user2ID=123 - 00:12:34 ONLINE FF 3.45`. Hover 📋 to preview the text. |

Click any column header (all except Attack) to sort A–Z / lowest first; click again to reverse (Z–A / highest first). The active column shows ▲ for ascending or ▼ for descending. Unknown values always sort last. The default sort is FF, from the highest value to the lowest.

## Filters
Filters are hidden by default. Click **Show filters** above the table to open them and **Hide filters** to close them. Whether they are open is remembered in this browser. Filters you have set stay applied while hidden; the button then reads "Show filters (active)".

In the filter bar:
- **Status:** tick online, idle and/or offline to show only those. Nothing ticked shows everyone.
- **FF between … and …:** show only players whose FF is in the range (both ends included). Fill in just one box for a minimum or maximum only. Empty boxes mean no FF filter.
- When an FF range is set, players with unknown FF (`?`) are hidden.
- **Clear** resets all filters. The "x of y shown" counter shows how many players match. Filters are not saved between visits.

## Refresh
- Members refresh every 10 seconds by default. Change this with the **Refresh** dropdown (10, 15, 30, 60 s or manual), or click **Refresh now**.
- FF values are re-fetched about once a minute, because FFScouter caches data for up to 5 minutes.
- Request load is about 6 Torn calls per minute plus about 1 FFScouter call per minute (205 members per call), well inside both services' limits.

## Troubleshooting
- "Incorrect key" – check the Torn key. An FFScouter error means the FFScouter key was rejected.
- FFScouter rate limit (HTTP 429) shows a retry time in the status line.
- FF shows `?` for everyone – the FFScouter key may lack data; check it on ffscouter.com.

## Auto-login and logout
- If keys are stored in this browser, the page logs in automatically on load and reopens the last faction.
- Log out clears the stored keys and last faction (the filter panel preference is kept) and empties the key fields.

## Mobile
The page is responsive. On screens up to 640 px wide:
- The key fields, search box and buttons stack to full width and get larger touch targets.
- Each player is shown as a card with two lines: status ball, username and FF on the first line; hospital time (or the state, if not Okay) with the ⚔️/📋 buttons on the second line. The ID, Lvl, Est. stats and State columns are hidden.
- The column headers become a row of sort links (User, Status, FF, Hospital) above the cards.
- There is never a horizontal scrollbar.

On wider screens the full table with all columns is shown; if it is too wide for your screen it scrolls sideways.

## verify.html (Discord bot registration)
`verify.html` is the page the Discord bot's `/verify` command links to (`verify.html?code=<one-time code>`).
- Two fields: **Torn API key** and **FFScouter API key**. Both "Get key" buttons open `https://www.torn.com/preferences.php#tab=api`.
- **Validate and register** checks both keys in the browser (Torn `GET /user/basic`, then FFScouter `get-stats` for your player ID). Each field shows a ✓ or the error.
- **Fail hard:** if either key fails validation, the page shows the error, says "Registration failed. Nothing was saved." and sends nothing. An FFScouter failure tells the user to activate FFScouter manually following the FFScouter instructions and try again.
- Only when both are valid they are POSTed as JSON `{ code, tornKey, ffScouterKey }` to the address in the `VERIFY_API` constant at the top of the script: `https://griffyon2.myqnapcloud.com:8948/verify`, the TornBot on the QNAP behind its HTTPS reverse proxy (port 8948 → bot port 8947). The bot only accepts this from the origin `https://griffyon.github.io` (CORS, `Verify:AllowedOrigin`).
- **Local testing:** set `VERIFY_API` to `http://localhost:5196/verify`, run TornBot locally (`dotnet run`, port 5196) with `Verify:AllowedOrigin` set to the origin that serves this page (`https://griffyon.github.io`), then open the link from `/verify`. Browsers allow an HTTPS page to call `http://localhost`; Chrome may ask for permission to access the local network.
- On success the fields are cleared, the code is removed from the address bar and the page shows "You have completed registration and you may now close this page."
- Without a `code` in the address the page redirects to `index.html` (relative, so it also works under the `/Serpents/` path on GitHub Pages).
- Not verified: the exact FFScouter success/error shapes and the server endpoint (not built yet).

## war.html (war targets without Discord)
`war.html` is the web client of the TornBot war module, for attackers who are not on Discord (or prefer a browser). Everything runs on the TornBot server; the page only shows what the server sends.
- **Log in** with your Torn key and your FFScouter key (same two fields and pre-check as `verify.html`). The server checks both keys and that you are in an attacker group of the active war ("contact the faction leader" otherwise), stores them encrypted and returns a session token. Only the token is kept in the browser (`localStorage` `tw-token`, 12 hours); the keys never are. **Log out** removes the session.
- **Start / Stop**: ready or not ready for targets, like `/start` and `/stop` in Discord.
- **Your target now**: a highlighted card when the bot hands you a target: ⚔️ attack link, 📋 copy, countdown to the end of the hospital stay, "reassigned in" countdown, `⚠️ ONLINE`, your FF, and **I take this** (same as the 👍 reaction in Discord). New targets beep, flash the tab title, vibrate, and show a browser notification if you allowed it (asked on the first Start).
- **Target table**: your group's targets with status ball, profile link, state or hospital time (counting down locally), FF, ⚔️ and 📋, in the bot's order (online first). "Updating Fair Fight values…" while a refresh runs.
- The page polls the server every 4 s; that poll is also your heartbeat: **the page must stay open**. A closed tab or a locked phone gets no targets, and after 60 s without a poll the bot skips you.
- The `WAR_API` constant at the top of the script is `https://griffyon2.myqnapcloud.com:8948` (TornBot on the QNAP behind its HTTPS reverse proxy), like `VERIFY_API`. For local testing use `http://localhost:5196`.
- Not verified: the page has not been run in a browser against a running server yet (script syntax checked only).

