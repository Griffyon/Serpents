// The Users page: the members of the caller's faction with online status, last action and state (Okay, abroad, flying out,
// flying home, hospital, …), bot admins marked with a star, and Promote/Demote for admins. Data: TornBot /web/users.
'use strict';
window.PAGES = window.PAGES || {};

PAGES.users = (() => {
  const REFRESH_EVERY = 30000;   // ms; Torn's member list does not change faster than that in a way this page needs

  let root = null, refreshTimer = null, tickTimer = null;
  let data = null, clockOffset = 0, busy = false;
  let sortKey = 'activity', sortDir = 1;   // default: online first, then idle, then offline (name within each)

  const now = () => Math.floor(Date.now() / 1000) + clockOffset;   // server time (Unix s)
  const SMALL = window.matchMedia('(max-width: 760px)');
  function onWidth() { if (data) render(); }

  // ---------- status icons: one line-icon style (24 grid, 2 px stroke, round caps and joins), coloured per state ----------
  const svg = (paths, cls, title) =>
    `<svg class="st-icon ${cls}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>${paths}</svg>`;
  const BOX = '<rect x="3" y="3" width="18" height="18" rx="3"/>';
  const ICONS = {
    okay: t => svg(BOX + '<path d="M8 12.5l2.8 2.8L16.5 9.5"/>', 'okay', t),
    hospital: t => svg(BOX + '<path d="M12 7.5v9M7.5 12h9"/>', 'hospital', t),
    // palm tree: curved trunk, four fronds from the top, a line of ground
    abroad: t => svg('<path d="M13 21c0-4 .5-7.5 2-10.5"/><path d="M15 10.5c-1.2-2.6-4-3.6-7-2.6"/><path d="M15 10.5c1-2.8 3.8-3.8 6.5-2.4"/>' +
      '<path d="M15 10.5c-2.8.2-5 2.2-5.6 5"/><path d="M15 10.5c2.6.4 4.4 2.4 4.6 4.8"/><path d="M7 21h12"/>', 'abroad', t),
    // a box open at the top right with an arrow leaving it (flying out of Torn)
    outbound: t => svg('<path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/><path d="M15 4h5v5"/><path d="M20 4l-9 9"/>', 'travel', t),
    // the mirror: an arrow coming in towards the bottom left (flying back to Torn)
    returning: t => svg('<path d="M13 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5"/><path d="M4 15v5h5"/><path d="M15 9l-9.5 9.5"/>', 'travel', t),
    other: t => svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><path d="M12 16.5h.01"/>', 'other', t),
  };

  /** The icon and short text of a member's state. Hospital and jail count down to <c>until</c>. */
  function stateOf(m, t) {
    const left = m.until && m.until > t ? m.until - t : 0;
    switch (m.state) {
      case 'Okay': return { icon: ICONS.okay('Okay'), text: 'Okay', rank: 0 };
      case 'Hospital': return { icon: ICONS.hospital('Hospital'), text: left ? 'Hospital ' + clock(left) : 'Hospital', title: m.description, rank: 4, soon: left > 0 && left < 30 };
      case 'Abroad': return { icon: ICONS.abroad('Abroad'), text: m.description.replace(/^In /, '') || 'Abroad', title: m.description, rank: 1 };
      case 'Traveling':
        return m.travel === 'returning'
          ? { icon: ICONS.returning('Flying back to Torn'), text: shortTravel(m.description, 'returning'), title: m.description, rank: 3 }
          : { icon: ICONS.outbound('Flying out of Torn'), text: shortTravel(m.description, 'outbound'), title: m.description, rank: 2 };
      default: return { icon: ICONS.other(m.state), text: m.state + (left ? ' ' + clock(left) : ''), title: m.description, rank: 5 };
    }
  }

  /** "Traveling from Torn to Canada" → "→ Canada"; "Traveling from Canada to Torn" → "Canada → Torn". */
  function shortTravel(d, dir) {
    const m = /from (.+) to (.+)$/i.exec(d) || /^Returning to Torn from (.+)$/i.exec(d) || /^Traveling to (.+)$/i.exec(d);
    if (!m) return dir === 'returning' ? 'Flying to Torn' : 'Flying';
    if (dir === 'returning') return (m.length === 3 ? m[1] : m[1]) + ' → Torn';
    return '→ ' + (m.length === 3 ? m[2] : m[1]);
  }

  const pad = n => String(n).padStart(2, '0');
  /** Seconds as h:mm:ss (hospital and jail countdowns). */
  const clock = s => Math.floor(s / 3600) + ':' + pad(Math.floor(s % 3600 / 60)) + ':' + pad(s % 60);

  /** "now", "5m ago", "3h 10m ago", "4 days ago". */
  function ago(unix, t) {
    if (!unix) return '–';
    const s = Math.max(0, t - unix);
    if (s < 60) return 'now';
    if (s >= 2 * 86400) return Math.floor(s / 86400) + ' days ago';
    return fmt.dur(s) + ' ago';
  }

  /** The moment of a last action for a tooltip: "15 Dec 14:05 TCT" (or local), via fmt.time so the time setting applies. */
  function when(unix) {
    if (!unix) return '';
    const d = new Date(unix * 1000), local = SETTINGS.timeDisplay === 'Local';
    const day = local ? d.getDate() : d.getUTCDate(), mon = local ? d.getMonth() : d.getUTCMonth();
    return day + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mon] + ' ' + fmt.time(unix);
  }

  const ACTIVITY = { Online: 0, Idle: 1, Offline: 2 };
  const ball = m => {
    const c = m.activity === 'Online' ? 'on' : m.activity === 'Idle' ? 'idle' : 'off';
    const tip = m.activity + (m.activity !== 'Online' && m.lastActionAt ? ' · last action ' + when(m.lastActionAt) : '');
    return `<span class="ball ${c}" title="${esc(tip)}" aria-label="${esc(tip)}"></span>`;
  };

  const ADMIN_TIP = {
    'website': 'Admin (promoted on the website)',
    'discord-owner': 'Admin via Discord (server owner)',
    'discord-administrator': 'Admin via Discord (Administrator)',
    'discord-role': 'Admin via Discord (admin role)',
  };

  // ---------- page frame ----------
  function mount(el) {
    root = el;
    root.innerHTML = `
      <h1 class="page-title">Users</h1>
      <div id="us-msg"></div>
      <div class="box">
        <div class="title">Faction members<span class="right" id="us-updated"></span></div>
        <div class="toolbar">
          <input id="us-q" type="text" placeholder="Search name" style="width:160px">
          <label class="inline"><input id="us-online" type="checkbox"> Online / idle only</label>
          <label class="inline"><input id="us-admins" type="checkbox"> Admins only</label>
          <label class="inline phone-only">Sort
            <select id="us-sort"><option value="activity">Online</option><option value="name">Name</option>
              <option value="seen">Last seen</option><option value="state">Status</option></select></label>
          <span id="us-count" class="muted"></span>
        </div>
        <div class="body flush" id="us-list"><div class="empty">Loading…</div></div>
      </div>`;
    for (const id of ['us-q', 'us-online', 'us-admins']) root.querySelector('#' + id).oninput = render;
    root.querySelector('#us-sort').onchange = e => { sortKey = e.target.value; sortDir = 1; render(); };
    root.querySelector('#us-list').onclick = onClick;
    document.addEventListener('visibilitychange', onVisibility);
    SMALL.addEventListener('change', onWidth);
    load();
    refreshTimer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_EVERY);
    tickTimer = setInterval(tick, 1000);   // hospital countdowns between refreshes
  }

  function unmount() {
    clearInterval(refreshTimer); clearInterval(tickTimer);
    document.removeEventListener('visibilitychange', onVisibility);
    SMALL.removeEventListener('change', onWidth);
    root = null; data = null;
  }

  function onVisibility() { if (!document.hidden && root) load(); }
  const $ = sel => root && root.querySelector(sel);

  function showMsg(text, ok) {
    const box = $('#us-msg');
    if (box) box.innerHTML = text ? `<div class="msg ${ok ? 'ok' : 'err'}">${esc(text)}</div>` : '';
  }

  async function load() {
    if (busy) return;
    busy = true;
    try {
      const r = await api('GET', '/web/users');
      if (!root) return;
      clockOffset = r.now - Math.floor(Date.now() / 1000);
      data = r;
      if ($('#us-msg .err')) showMsg('');
      render();
    } catch (e) { if (root && e.status !== 401) showMsg(e.message); }
    finally { busy = false; }
  }

  /** Only the countdown cells change every second; the rest waits for the next refresh. */
  function tick() {
    if (!root || !data) return;
    const t = now();
    for (const cell of root.querySelectorAll('[data-until]')) {
      const left = +cell.dataset.until - t;
      cell.textContent = left > 0 ? 'Hospital ' + clock(left) : 'Hospital';
      cell.closest('.st').classList.toggle('soon', left > 0 && left < 30);
    }
  }

  // ---------- rendering ----------
  function sorted(list, t) {
    const by = {
      activity: m => [ACTIVITY[m.activity] ?? 3, m.name.toLowerCase()],
      name: m => [m.name.toLowerCase()],
      seen: m => [-(m.lastActionAt || 0)],
      state: m => [stateOf(m, t).rank, m.until || 0, m.name.toLowerCase()],
    }[sortKey];
    return list.map(m => [by(m), m]).sort((a, b) => {
      for (let i = 0; i < a[0].length; i++) if (a[0][i] !== b[0][i]) return (a[0][i] < b[0][i] ? -1 : 1) * sortDir;
      return 0;
    }).map(x => x[1]);
  }

  function render() {
    if (!root || !data) return;
    const t = now(), small = SMALL.matches;
    $('#us-updated').textContent = `auto-refresh 30 s · updated ${fmt.time(data.now, true)}`;
    if (!data.factionId) { $('#us-list').innerHTML = '<div class="empty">You are not in a faction.</div>'; return; }

    const q = $('#us-q').value.trim().toLowerCase(), onlyOn = $('#us-online').checked, onlyAdmins = $('#us-admins').checked;
    const list = sorted(data.members.filter(m => (!q || m.name.toLowerCase().includes(q)) && (!onlyOn || m.activity !== 'Offline') && (!onlyAdmins || m.isAdmin)), t);
    const on = data.members.filter(m => m.activity === 'Online').length, idle = data.members.filter(m => m.activity === 'Idle').length;
    $('#us-count').textContent = `${list.length} of ${data.members.length} shown · ${on} online, ${idle} idle`;
    $('#us-sort').value = sortKey;
    if (list.length === 0) { $('#us-list').innerHTML = '<div class="empty">No member matches.</div>'; return; }

    const admin = data.callerIsAdmin;
    const rows = list.map(m => {
      const s = stateOf(m, t);
      const star = m.isAdmin ? ` <span class="admin-star" title="${esc(ADMIN_TIP[m.adminSource] || 'Admin')}">★</span>` : '';
      const name = `<a href="https://www.torn.com/profiles.php?XID=${m.id}" target="_self">${esc(m.name)}</a>${star}` +
        (m.isYou ? ' <span class="muted">(you)</span>' : '');
      const countdown = m.state === 'Hospital' && m.until > t ? ` data-until="${m.until}"` : '';
      const status = `<span class="st st-${esc(m.state.toLowerCase())}${s.soon ? ' soon' : ''}" title="${esc(s.title || s.text)}">${s.icon}<span${countdown}>${esc(s.text)}</span></span>`;
      const seen = `<span title="${esc(when(m.lastActionAt))}">${ago(m.lastActionAt, t)}</span>`;
      const action = !admin ? '' : actionFor(m);
      if (small)
        return `<tr class="main"><td class="ball-cell">${ball(m)}</td><td>${name}</td><td>${status}</td></tr>
          <tr class="detail"><td></td><td colspan="2"><span class="kv">seen <b>${seen}</b></span><span class="kv">level <b>${m.level}</b></span>${action ? `<span class="kv">${action}</span>` : ''}</td></tr>`;
      return `<tr><td class="ball-cell">${ball(m)}</td><td>${name}</td><td class="num">${m.level}</td><td>${seen}</td><td>${status}</td>${admin ? `<td class="actions">${action}</td>` : ''}</tr>`;
    });

    const th = (key, label, cls = '') => {
      const active = sortKey === key;
      return `<th class="sortable${active ? ' sorted' : ''}${cls ? ' ' + cls : ''}" data-sort="${key}" title="Sort by ${label.toLowerCase() || 'online status'}">${label}${active ? `<span class="arrow">${sortDir > 0 ? '▲' : '▼'}</span>` : ''}</th>`;
    };
    const head = small
      ? `<tr>${th('activity', '')}${th('name', 'Name')}${th('state', 'Status')}</tr>`
      : `<tr>${th('activity', '')}${th('name', 'Name')}<th class="num">Lvl</th>${th('seen', 'Last seen')}${th('state', 'Status')}${admin ? '<th>Admin</th>' : ''}</tr>`;
    $('#us-list').innerHTML = `<table class="grid users${small ? ' stacked' : ''}"><thead>${head}</thead><tbody>${rows.join('')}</tbody></table>
      <div class="hint" style="padding:6px 10px">★ = bot admin. ${admin
        ? 'You are an admin: promote members linked to Discord (/verify), or demote admins promoted here. Admins through Discord are changed in Discord.'
        : 'Only admins can promote or demote.'}${data.discordChecked ? '' : ' Discord could not be asked right now, so admins through Discord roles are not shown.'}</div>`;
  }

  /** The admin's button for one member (follows the server's canPromote/canDemote). */
  function actionFor(m) {
    if (m.canDemote) return `<button class="btn red small" data-demote="${m.id}" title="Remove the admin role of ${esc(m.name)}">Demote</button>`;
    if (m.canPromote) return `<button class="btn green small" data-promote="${m.id}" title="Make ${esc(m.name)} a bot admin">Promote</button>`;
    if (!m.isAdmin && !m.linked) return `<button class="btn small" disabled title="Not linked to Discord (/verify)">Promote</button>`;
    if (m.isYou) return '<span class="muted" title="You cannot remove your own admin role">you</span>';
    if (m.isAdmin && m.adminSource !== 'website') return '<span class="muted" title="Change this in Discord">Discord</span>';
    return '';
  }

  async function onClick(ev) {
    const h = ev.target.closest('th.sortable');
    if (h) {
      if (sortKey === h.dataset.sort) sortDir = -sortDir; else { sortKey = h.dataset.sort; sortDir = 1; }
      render();
      return;
    }
    const b = ev.target.closest('[data-promote],[data-demote]');
    if (!b) return;
    const promote = 'promote' in b.dataset, id = promote ? b.dataset.promote : b.dataset.demote;
    b.disabled = true;
    try {
      const r = await api(promote ? 'POST' : 'DELETE', `/web/users/${id}/admin`);
      showMsg(r.message, true);
      await load();
    } catch (e) { b.disabled = false; showMsg(e.message); }
  }

  return { title: 'Users', mount, unmount };
})();
