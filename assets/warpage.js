// The War page for members: their own war group first (attackers and targets), other groups read-only, Start/Stop (the same as
// /start and /stop in Discord) and Claim (the same as reacting on the target message). Data: TornBot /web/warpage, refreshed
// every 5 s from the bot's own member lists (no Torn call per view during the war).
'use strict';
window.PAGES = window.PAGES || {};

PAGES.war = (() => {
  const REFRESH_EVERY = 5000;   // ms; the bot polls Torn every 5 s during the war

  let root = null, refreshTimer = null, tickTimer = null;
  let data = null, clockOffset = 0, busy = false, again = false;
  let wantedGroup = null;   // the group the member picked; null = their own (the server's default)

  const now = () => Math.floor(Date.now() / 1000) + clockOffset;   // server time (Unix s)
  const SMALL = window.matchMedia('(max-width: 760px)');
  function onWidth() { if (data) render(); }

  // ---------- icons: the same line-icon style as the Users page (24 grid, 2 px stroke, round caps) ----------
  const svg = (paths, cls, title) =>
    `<svg class="st-icon ${cls}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>${paths}</svg>`;
  const BOX = '<rect x="3" y="3" width="18" height="18" rx="3"/>';
  const ICONS = {
    okay: t => svg(BOX + '<path d="M8 12.5l2.8 2.8L16.5 9.5"/>', 'okay', t),
    hospital: t => svg(BOX + '<path d="M12 7.5v9M7.5 12h9"/>', 'hospital', t),
    abroad: t => svg('<path d="M13 21c0-4 .5-7.5 2-10.5"/><path d="M15 10.5c-1.2-2.6-4-3.6-7-2.6"/><path d="M15 10.5c1-2.8 3.8-3.8 6.5-2.4"/>' +
      '<path d="M15 10.5c-2.8.2-5 2.2-5.6 5"/><path d="M15 10.5c2.6.4 4.4 2.4 4.6 4.8"/><path d="M7 21h12"/>', 'abroad', t),
    outbound: t => svg('<path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/><path d="M15 4h5v5"/><path d="M20 4l-9 9"/>', 'travel', t),
    returning: t => svg('<path d="M13 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5"/><path d="M4 15v5h5"/><path d="M15 9l-9.5 9.5"/>', 'travel', t),
    other: t => svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><path d="M12 16.5h.01"/>', 'other', t),
  };
  // the attack button: a sword, same stroke style
  const SWORD = `<svg class="sword" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/>
      <path d="M16 16l4 4"/><path d="M19 21l2-2"/></svg>`;

  const pad = n => String(n).padStart(2, '0');
  /** Seconds as m:ss under an hour, else h:mm:ss (hospital countdowns). */
  const clock = s => s >= 3600 ? Math.floor(s / 3600) + ':' + pad(Math.floor(s % 3600 / 60)) + ':' + pad(s % 60) : pad(Math.floor(s / 60)) + ':' + pad(s % 60);

  /** Same rule as Torn's list lag on the server: a hospital stay whose end has passed counts as Okay. */
  const effState = (state, until, t) => state === 'Hospital' && until && until <= t ? 'Okay' : state;

  /** Icon and short text of a player's state; hospital counts down. Abroad/travelling show the country. */
  function stateOf(p, t) {
    const st = effState(p.state, p.until, t), d = p.description || '';
    const left = p.until && p.until > t ? p.until - t : 0;
    switch (st) {
      case 'Okay': case 'Awoken': return { icon: ICONS.okay('Okay'), text: 'Okay' };
      case 'Hospital': return { icon: ICONS.hospital('Hospital'), text: left ? clock(left) : 'Hospital', title: d };
      case 'Abroad': return { icon: ICONS.abroad('Abroad'), text: d.replace(/^In /, '') || 'Abroad', title: d };
      case 'Traveling': {
        const back = /to Torn$/i.test(d) || /^Returning/i.test(d);
        const m = /from (.+) to (.+)$/i.exec(d) || /^Returning to Torn from (.+)$/i.exec(d) || /^Traveling to (.+)$/i.exec(d);
        const country = m ? (back ? m[1] : (m[2] || m[1])) : '';
        return back
          ? { icon: ICONS.returning('Flying back to Torn'), text: (country ? country + ' → ' : '') + 'Torn', title: d }
          : { icon: ICONS.outbound('Flying out of Torn'), text: '→ ' + (country || '?'), title: d };
      }
      case 'Unknown': return { icon: ICONS.other('Unknown'), text: '–', title: 'No live data yet' };
      default: return { icon: ICONS.other(st), text: st + (left ? ' ' + clock(left) : ''), title: d };
    }
  }

  const ball = activity => {
    if (!activity) return '<span class="ball off" title="Unknown" aria-label="Unknown"></span>';
    const c = activity === 'Online' ? 'on' : activity === 'Idle' ? 'idle' : 'off';
    return `<span class="ball ${c}" title="${esc(activity)}" aria-label="${esc(activity)}"></span>`;
  };

  const profile = (id, name) => `<a href="https://www.torn.com/profiles.php?XID=${id}" target="_self">${esc(name)}</a>`;
  const attackUrl = id => `https://www.torn.com/page.php?sid=attack&user2ID=${id}`;   // same as the old faction page

  // ---------- page frame ----------
  function mount(el) {
    root = el;
    root.innerHTML = `
      <h1 class="page-title">War</h1>
      <div id="wp-msg"></div>
      <div class="box">
        <div class="title">War<span class="right" id="wp-updated"></span></div>
        <div class="body" id="wp-war"><span class="muted">Loading…</span></div>
      </div>
      <div class="box" id="wp-group-box" hidden>
        <div class="title"><span id="wp-group-title">Group</span><span class="right" id="wp-group-pick"></span></div>
        <div class="body flush" id="wp-attackers"></div>
        <div class="body flush" id="wp-targets"></div>
      </div>`;
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    document.addEventListener('visibilitychange', onVisibility);
    SMALL.addEventListener('change', onWidth);
    load();
    refreshTimer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_EVERY);
    tickTimer = setInterval(tick, 1000);   // countdowns between refreshes
  }

  function unmount() {
    clearInterval(refreshTimer); clearInterval(tickTimer);
    document.removeEventListener('visibilitychange', onVisibility);
    SMALL.removeEventListener('change', onWidth);
    root = null; data = null;
  }

  function onVisibility() { if (!document.hidden && root) load(); }

  const $ = sel => root && root.querySelector(sel);

  function showError(e) {
    const box = $('#wp-msg');
    if (box) box.innerHTML = e ? `<div class="msg err">${esc(e.message || e)}</div>` : '';
  }

  // ---------- data ----------
  async function load() {
    if (busy) { again = true; return; }   // e.g. another group picked during a refresh: load once more afterwards
    busy = true;
    try {
      const d = await api('GET', '/web/warpage' + (wantedGroup ? '?group=' + wantedGroup : ''));
      if (!root) return;
      clockOffset = d.now - Math.floor(Date.now() / 1000);
      data = d;
      showError(null);
      render();
    } catch (e) { if (root && e.status !== 401) showError(e); }
    finally {
      busy = false;
      if (again && root) { again = false; load(); }
    }
  }

  // ---------- rendering ----------
  function render() {
    const d = data, t = now();
    if (!d.war) {
      $('#wp-war').innerHTML = '<div class="empty" style="padding:0">Your faction has no war right now. The bot finds a new ranked war by itself.</div>';
      $('#wp-group-box').hidden = true;
      $('#wp-updated').textContent = '';
      return;
    }
    renderWar(t);
    $('#wp-updated').textContent = 'auto-refresh 5 s' + (d.membersAt ? ' · Torn data ' + fmt.time(d.membersAt, true) : ' · no live Torn data yet');
    if (d.groupNo == null) {
      $('#wp-group-box').hidden = true;
      return;
    }
    $('#wp-group-box').hidden = false;
    renderGroupPick();
    renderAttackers(t);
    renderTargets(t);
  }

  /** The war header: opponent, start (countdown before it), state, and the viewer's Start/Stop. */
  function renderWar(t) {
    const w = data.war, me = data.me;
    const enemy = w.enemyFactionId
      ? `<a href="https://www.torn.com/factions.php?step=profile&ID=${w.enemyFactionId}" target="_self">${esc(w.enemyName || '#' + w.enemyFactionId)}</a>`
      : '<span class="muted">no opponent yet</span>';
    let when = '';
    if (w.startAt) {
      when = w.startAt > t
        ? `starts <b>${fmt.time(w.startAt)}</b> <span class="muted">(in <span data-count="${w.startAt}">${fmt.dur(w.startAt - t)}</span>)</span>`
        : `started ${fmt.time(w.startAt)}`;
    }
    const dispatch = w.dispatchActive ? '<span class="pill good">targets are being handed out</span>' : '<span class="pill">targets not handed out yet</span>';
    let mine;
    if (me.ready == null) mine = '<span class="muted">You are not in an attacker group of this war. A war admin can add you.</span>';
    else mine = (me.ready ? '<span class="pill good">You are ready</span>' : '<span class="pill warn">You are not ready</span>') +
      ` <button class="btn green small" data-ready="1" ${me.ready ? 'disabled' : ''} title="Same as /start in Discord">Start</button>
        <button class="btn red small" data-ready="0" ${me.ready ? '' : 'disabled'} title="Same as /stop in Discord">Stop</button>
        <span class="muted">Your group${me.groups.length > 1 ? 's' : ''}: ${me.groups.join(', ')}</span>`;
    $('#wp-war').innerHTML = `
      <div class="wp-head">War #${w.warNo} against <b>${enemy}</b>${when ? ' · ' + when : ''}${w.scoreTarget ? ` · <span class="muted">target ${fmt.num(w.scoreTarget)} points</span>` : ''}</div>
      <div class="wp-head">${dispatch}</div>
      <div class="wp-head">${mine}</div>`;
  }

  function renderGroupPick() {
    const d = data;
    $('#wp-group-title').textContent = `Group ${d.groupNo}` + (d.ownGroup ? ' (your group)' : ' (view only)');
    const opts = d.groups.map(g => `<option value="${g}" ${g === d.groupNo ? 'selected' : ''}>Group ${g}${d.me.groups.includes(g) ? ' (yours)' : ''}</option>`).join('');
    $('#wp-group-pick').innerHTML = d.groups.length > 1 ? `<select id="wp-group" aria-label="Show group">${opts}</select>` : '';
  }

  function renderAttackers(t) {
    const d = data;
    const rows = d.attackers.map(a => {
      const s = stateOf(a.state ? a : { ...a, state: 'Unknown' }, t);
      const ready = a.ready ? '<span class="pill good">ready</span>' : '<span class="pill">not ready</span>';
      return `<tr class="${a.isMe ? 'wp-me' : ''}"><td class="ball-cell">${ball(a.activity)}</td><td>${profile(a.playerId, a.name)}${a.isMe ? ' <span class="muted">(you)</span>' : ''}</td>
        <td>${ready}</td><td><span class="st" title="${esc(s.title || '')}">${s.icon}<span class="st-text">${esc(s.text)}</span></span></td></tr>`;
    });
    $('#wp-attackers').innerHTML = `
      ${d.ownGroup ? '' : '<div class="msg" style="margin:8px 10px">You are viewing another group: you never get targets from it.</div>'}
      <table class="grid wp-att"><thead><tr><th></th><th>Attacker</th><th>Ready</th><th>Status</th></tr></thead>
      <tbody>${rows.join('') || '<tr><td colspan="4" class="muted">No attackers in this group yet.</td></tr>'}</tbody></table>`;
  }

  /** The targets in the server's order: alive first, strongest first; &lt; 5 min hospital highlighted; abroad dimmed and last. */
  function renderTargets(t) {
    const d = data, small = SMALL.matches;
    const rows = d.targets.map(x => {
      const s = stateOf(x, t);
      const cls = [x.mine ? 'wp-mine' : '', x.highlight ? 'wp-soon' : '', x.dimmed ? 'wp-dim' : ''].join(' ').trim();
      const bs = x.bsEstimateHuman ? esc(x.bsEstimateHuman) : '<span class="muted">?</span>';
      const ff = x.ff != null ? x.ff.toFixed(2) : '<span class="muted">?</span>';
      let who = '<span class="muted">–</span>';
      if (x.assignedName) who = (x.mine ? '<b>you</b>' : esc(x.assignedName)) + (x.assignmentStage === 'Claimed' ? ' <span class="pill good">taken</span>' : '');
      const claim = x.claimable ? `<button class="btn green small" data-claim="${x.assignmentId}" title="Same as reacting on the Discord message">Claim</button>` : '';
      const attack = `<a class="btn small wp-attack" href="${attackUrl(x.playerId)}" target="_self" title="Attack ${esc(x.name)}" aria-label="Attack ${esc(x.name)}">${SWORD}</a>`;
      const status = `<span class="st" title="${esc(s.title || '')}" data-until="${x.state === 'Hospital' && x.until ? x.until : ''}">${s.icon}<span class="st-text">${esc(s.text)}</span></span>`;
      if (small)
        return `<tr class="main ${cls}"><td class="ball-cell">${ball(x.activity)}</td><td>${profile(x.playerId, x.name)}</td><td>${status}</td><td class="actions">${claim} ${attack}</td></tr>
          <tr class="detail ${cls}"><td colspan="4"><span class="kv">stats <b>${bs}</b></span><span class="kv">FF <b>${ff}</b></span><span class="kv">assigned <b>${who}</b></span></td></tr>`;
      return `<tr class="${cls}"><td class="ball-cell">${ball(x.activity)}</td><td>${profile(x.playerId, x.name)}</td><td>${status}</td>
        <td class="num">${bs}</td><td class="num">${ff}</td><td>${who}</td><td class="actions">${claim} ${attack}</td></tr>`;
    });
    const head = small
      ? '<tr><th></th><th>Target</th><th>Status</th><th></th></tr>'
      : '<tr><th></th><th>Target</th><th>Status</th><th class="num" title="Estimated battle stats (FFScouter)">Est. stats</th><th class="num" title="Fair Fight between you and the target">FF</th><th>Assigned to</th><th></th></tr>';
    $('#wp-targets').innerHTML = `
      <table class="grid wp-targets${small ? ' stacked' : ''}"><thead>${head}</thead>
      <tbody>${rows.join('') || `<tr><td colspan="${small ? 4 : 7}" class="muted">No targets in this group yet.</td></tr>`}</tbody></table>
      <div class="hint" style="padding:6px 10px">Alive targets first, strongest on top. Red: out of hospital within ${Math.round(d.highlightSeconds / 60)} minutes.
        Dimmed: abroad or flying. FF is your Fair Fight against the target.</div>`;
  }

  /** Every second: hospital countdowns and the start countdown, without waiting for the next refresh. */
  function tick() {
    if (!root || !data || !data.war) return;
    const t = now();
    for (const el of root.querySelectorAll('[data-until]')) {
      const u = +el.dataset.until;
      if (!u) continue;
      const txt = el.querySelector('.st-text');
      if (txt) txt.textContent = u > t ? clock(u - t) : 'Okay';
      const tr = el.closest('tr');
      if (tr) tr.classList.toggle('wp-soon', u > t && u - t < data.highlightSeconds);
    }
    for (const el of root.querySelectorAll('[data-count]')) el.textContent = fmt.dur(Math.max(0, +el.dataset.count - t));
  }

  // ---------- actions ----------
  async function onClick(ev) {
    const r = ev.target.closest('[data-ready]');
    const c = ev.target.closest('[data-claim]');
    const b = r || c;
    if (!b) return;
    b.disabled = true;
    try {
      if (r) await api('POST', '/web/warpage/ready', { ready: r.dataset.ready === '1' });
      else await api('POST', '/web/warpage/claim', { assignmentId: +c.dataset.claim });
      showError(null);
      await load();
    } catch (e) { b.disabled = false; showError(e); }
  }

  function onChange(ev) {
    if (ev.target.id !== 'wp-group') return;
    wantedGroup = +ev.target.value;
    load();
  }

  return { title: 'War', mount, unmount };
})();
