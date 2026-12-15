// The War admin page (admins only): the ranked war TornBot detected, its scan options, a drag-and-drop editor that splits our
// members (attackers) and the enemy members (defenders) into 1-10 groups, and the running totals (xanax, overdoses, attacks
// since monitoring started) of both factions. Data: TornBot /web/war (403 for non-admins).
//
// Drag rules: an own member dropped on a group is ADDED to its attackers (they stay in the list and can join more groups);
// an enemy member dropped on a group is MOVED to its defenders (one group per defender). ✕ on a chip removes it.
// Phones (<= 760 px) have no dragging (it fights with scrolling): every list row gets a "group" select instead.
'use strict';
window.PAGES = window.PAGES || {};

PAGES.waradmin = (() => {
  const REFRESH_EVERY = 30000;   // ms; paused while dragging or saving
  const SMALL = window.matchMedia('(max-width: 760px)');

  let root = null, refreshTimer = null, data = null, clockOffset = 0, busy = false, again = false, drag = null;
  const sorts = { own: 'stats', enemy: 'stats' };   // per list: 'stats' (highest first) or 'name'

  const now = () => Math.floor(Date.now() / 1000) + clockOffset;
  const $ = sel => root && root.querySelector(sel);
  function onWidth() { if (data) render(); }

  /** 1234567890 → "1.23b", 45600000 → "45.6m", 12300 → "12.3k". */
  function big(n) {
    if (n == null) return '–';
    const u = [[1e12, 't'], [1e9, 'b'], [1e6, 'm'], [1e3, 'k']].find(([v]) => n >= v);
    if (!u) return String(n);
    const x = n / u[0];
    return (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)) + u[1];
  }

  /** "Fri 11 Dec 20:00 TCT" (or local), through fmt.time so the time setting applies. */
  function day(unix) {
    const d = new Date(unix * 1000), local = SETTINGS.timeDisplay === 'Local';
    const wd = local ? d.getDay() : d.getUTCDay(), dd = local ? d.getDate() : d.getUTCDate(), mo = local ? d.getMonth() : d.getUTCMonth();
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][wd] + ' ' + dd + ' ' +
      ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mo] + ' ' + fmt.time(unix);
  }

  /** "3d 04h" for long waits, else fmt.dur. */
  const longDur = s => s >= 86400 ? Math.floor(s / 86400) + 'd ' + String(Math.floor(s % 86400 / 3600)).padStart(2, '0') + 'h' : fmt.dur(s);

  const STATS_NOTE = {
    not_limited: 'key not Limited',   // short: the row also needs room for the name; the tooltip explains
    no_key: 'no valid key',
    failed: 'Torn error',
    pending: 'not read yet',
  };
  const ownStats = m => m.total != null ? big(m.total) : STATS_NOTE[m.statsNote] || '–';
  const ownTip = m => m.total != null
    ? `Total ${fmt.num(m.total)}\nStr ${fmt.num(m.strength)} · Def ${fmt.num(m.defense)} · Spd ${fmt.num(m.speed)} · Dex ${fmt.num(m.dexterity)}` +
      (m.statsAt ? '\nread ' + day(m.statsAt) : '') + (m.statsNote ? '\n(latest read failed: ' + (STATS_NOTE[m.statsNote] || m.statsNote) + ')' : '')
    : (m.statsNote === 'not_limited' ? 'This member\'s Torn key has less than Limited access, so Torn refuses the battle stats.' : STATS_NOTE[m.statsNote] || '');
  const enemyStats = m => m.estimate != null ? '~' + (m.estimateHuman || big(m.estimate)) : '–';
  const enemyTip = m => m.estimate != null ? `FFScouter estimate ${fmt.num(m.estimate)}` + (m.estimateAt ? '\nfetched ' + day(m.estimateAt) : '') : 'FFScouter has no estimate';

  // ---------- page frame ----------
  function mount(el) {
    root = el;
    root.innerHTML = `
      <h1 class="page-title">War admin</h1>
      <div id="wa-msg"></div>
      <div id="wa-main"><div class="box"><div class="empty">Loading…</div></div></div>`;
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    root.addEventListener('input', onInput);
    root.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('visibilitychange', onVisibility);
    SMALL.addEventListener('change', onWidth);
    load();
    refreshTimer = setInterval(() => { if (!document.hidden && !drag) load(); }, REFRESH_EVERY);
  }

  function unmount() {
    clearInterval(refreshTimer);
    endDrag();
    document.removeEventListener('visibilitychange', onVisibility);
    SMALL.removeEventListener('change', onWidth);
    root = null; data = null;
  }

  function onVisibility() { if (!document.hidden && root && !drag) load(); }

  /** A message at the top. fromLoad marks a failed refresh, which the next good refresh removes (a failed change stays). */
  function showMsg(text, ok, fromLoad) {
    const box = $('#wa-msg');
    if (box) box.innerHTML = text ? `<div class="msg ${ok ? 'ok' : 'err'}${fromLoad ? ' load' : ''}">${esc(text)}</div>` : '';
  }

  async function load() {
    if (busy) { again = true; return; }   // a change during a load: load once more afterwards
    busy = true;
    try {
      const r = await api('GET', '/web/war');
      if (!root) return;
      clockOffset = r.now - Math.floor(Date.now() / 1000);
      data = r;
      if ($('#wa-msg .load')) showMsg('');
      render();
    } catch (e) {
      if (!root || e.status === 401) return;
      if (e.status === 403) $('#wa-main').innerHTML = '<div class="box"><div class="empty">Only bot admins can open this page.</div></div>';
      else showMsg(e.message, false, true);
    } finally {
      busy = false;
      if (again && root) { again = false; load(); }
    }
  }

  /** Runs one change on the server, then reloads; the message of a failure is shown at the top. */
  async function change(method, path, body, okText) {
    try {
      const r = await api(method, path, body);
      showMsg(r.note || okText || '', true);
    } catch (e) { showMsg(e.message); }
    await load();
  }

  // ---------- rendering ----------
  function render() {
    if (!root || !data) return;
    // keep what the admin typed in the search fields and options across re-renders
    const keep = { ownQ: $('#wa-own-q')?.value || '', enemyQ: $('#wa-enemy-q')?.value || '' };
    const w = data.war;
    if (!w) {
      $('#wa-main').innerHTML = `
        <div class="box"><div class="title">No war yet</div><div class="body">
          TornBot checks Torn for a new ranked war of your faction regularly. As soon as one is enlisted it appears here,
          and both factions are scanned from then on. Groups can be made once the opponent is known.
        </div></div>
        ${ownOnlyBox()}`;
      restore(keep);
      return;
    }
    $('#wa-main').innerHTML = header(w) + options(w) + editor() + totals();
    restore(keep);
  }

  function restore(keep) {
    if ($('#wa-own-q')) $('#wa-own-q').value = keep.ownQ;
    if ($('#wa-enemy-q')) $('#wa-enemy-q').value = keep.enemyQ;
    renderLists();
  }

  function header(w) {
    const t = now();
    let phase = '';
    if (w.endAt) phase = `<span class="wa-phase ended">ended ${day(w.endAt)}</span>`;
    else if (w.startAt && w.startAt > t) phase = `<span class="wa-phase soon">starts in ${longDur(w.startAt - t)}</span>`;
    else if (w.startAt) phase = `<span class="wa-phase live">running for ${longDur(t - w.startAt)}</span>`;
    const opp = w.opponentId
      ? `<a href="https://www.torn.com/factions.php?step=profile&ID=${w.opponentId}" target="_self">${esc(w.opponentName || '?')}</a> <span class="muted">[${w.opponentId}]</span>`
      : esc(w.opponentName || '?');
    const kv = (k, v) => `<div class="wa-kv"><span>${k}</span><b>${v}</b></div>`;
    return `<div class="box"><div class="title">War #${w.warNo} against ${opp} ${phase}
        <span class="right">${w.autoDetected ? 'detected automatically' : 'set by hand'}</span></div>
      <div class="body wa-head">
        ${kv('Start', w.startAt ? day(w.startAt) : '–')}
        ${kv('Target', w.scoreTarget ? fmt.num(w.scoreTarget) : '–')}
        ${kv('Torn war', w.tornWarId ? '#' + w.tornWarId : '–')}
        ${kv('Target hand-out', w.dispatchActive ? '<span class="good">running</span>' : 'not started (/start in Discord)')}
        ${kv('Last scan', w.lastScanAt ? fmt.time(w.lastScanAt) + ' (' + fmt.rel(w.lastScanAt, t) + ')' : 'not yet')}
        ${kv('Next scan', w.nextScanAt ? fmt.time(w.nextScanAt) + ' (' + fmt.rel(w.nextScanAt, t) + ')' : (w.stopScansAtStart && w.startAt && w.startAt <= t ? 'stopped at the war start' : '–'))}
      </div></div>`;
  }

  function options(w) {
    const custom = w.scanIntervalMinutes != null;
    return `<div class="box"><div class="title">Scan options</div><div class="body wa-options">
      <label class="inline"><input type="checkbox" id="wa-custom"${custom ? ' checked' : ''}> Own scan interval</label>
      <label class="inline"><input type="number" id="wa-interval" min="10" max="1440" step="5" style="width:80px"
        value="${custom ? w.scanIntervalMinutes : w.globalScanIntervalMinutes}"${custom ? '' : ' disabled'}> minutes</label>
      <span class="muted">(default ${w.globalScanIntervalMinutes} min)</span>
      <label class="inline"><input type="checkbox" id="wa-stop"${w.stopScansAtStart ? ' checked' : ''}> Stop scanning when the war starts</label>
      <button class="btn green small" data-act="save-options">Save</button>
      <div class="hint" style="flex-basis:100%">Every scan reads xanax, overdoses and attacks of all members of both factions, spread over
        ${w.scanCallsPerMinute} Torn calls a minute. Without "stop" the scans go on until Torn reports the war has ended.</div>
    </div></div>`;
  }

  function listBox(side, title) {
    return `<div class="box wa-list"><div class="title">${title}<span class="right" id="wa-${side}-count"></span></div>
      <div class="toolbar">
        <input id="wa-${side}-q" type="text" placeholder="Search name" style="width:120px">
        <label class="inline">Sort <select data-sort="${side}">
          <option value="stats"${sorts[side] === 'stats' ? ' selected' : ''}>Stats</option>
          <option value="name"${sorts[side] === 'name' ? ' selected' : ''}>Name</option></select></label>
      </div>
      <div class="body flush wa-rows" id="wa-${side}-rows"></div></div>`;
  }

  /** Before a war: our members and their battle stats are still useful to look at. */
  function ownOnlyBox() { return `<div class="wa-lists one">${listBox('own', 'Our members')}</div>`; }

  function editor() {
    const full = data.groups.length >= data.maxGroups;
    const cards = data.groups.map(card).join('') || '<div class="empty">No groups yet: add one.</div>';
    return `<div class="wa-editor">
      <div class="wa-lists">${listBox('own', 'Our members (attackers)')}${listBox('enemy', 'Enemy members (defenders)')}</div>
      <div class="box wa-groups-box"><div class="title">Groups <span class="muted" style="font-weight:normal">${data.groups.length} of ${data.maxGroups}</span>
          <span class="right"><button class="btn green small" data-act="add-group"${full ? ' disabled' : ''}>+ Add group</button></span></div>
        <div class="body">
          <div class="hint" style="margin:0 0 8px">${SMALL.matches
            ? 'Use the group menu on a member to put them in a group.'
            : 'Drag our members onto a group to add them as attackers (one member can be in several groups). Drag an enemy onto a group to make them a defender there (one group each).'}</div>
          <div class="wa-groups">${cards}</div>
        </div></div>
    </div>`;
  }

  const ownById = () => new Map(data.own.map(m => [m.id, m]));
  const enemyById = () => new Map(data.enemy.map(m => [m.id, m]));

  function card(g) {
    const own = ownById(), enemy = enemyById();
    const chip = (kind, id, m, stats, tip) =>
      `<span class="wa-chip ${kind}" title="${esc(tip)}">${esc(m ? m.name : '#' + id)} <small>${esc(stats)}</small>` +
      `<button class="x" data-remove="${kind}" data-group="${g.no}" data-player="${id}" title="Remove from group ${g.no}" aria-label="Remove">✕</button></span>`;
    const atk = g.attackers.map(id => { const m = own.get(id); return chip('attacker', id, m, m ? ownStats(m) : '', m ? ownTip(m) : 'no longer in the faction'); });
    const def = g.defenders.map(id => { const m = enemy.get(id); return chip('defender', id, m, m ? enemyStats(m) : '', m ? enemyTip(m) : 'no longer in the enemy faction'); });
    const sum = arr => arr.reduce((s, v) => s + (v || 0), 0);
    const atkTotal = sum(g.attackers.map(id => own.get(id)?.total)), defTotal = sum(g.defenders.map(id => enemy.get(id)?.estimate));
    return `<div class="wa-card" data-drop-group="${g.no}">
      <div class="wa-card-head"><b>Group ${g.no}</b>
        <span class="muted">${g.channelId ? 'Discord channel set' : 'no Discord channel'}</span>
        <button class="x" data-act="delete-group" data-group="${g.no}" title="Delete group ${g.no}" aria-label="Delete group">✕</button></div>
      <div class="wa-zone" data-zone="attacker"><div class="wa-zone-title">Attackers ${g.attackers.length}${atkTotal ? ' · ' + big(atkTotal) : ''}</div>
        ${atk.join('') || '<span class="muted wa-drop-hint">drop our members here</span>'}</div>
      <div class="wa-zone" data-zone="defender"><div class="wa-zone-title">Defenders ${g.defenders.length}${defTotal ? ' · ~' + big(defTotal) : ''}</div>
        ${def.join('') || '<span class="muted wa-drop-hint">drop enemies here</span>'}</div>
    </div>`;
  }

  /** The two member lists; also re-run on typing in a search field (no full re-render, so focus stays). */
  function renderLists() {
    for (const side of ['own', 'enemy']) {
      const box = $(`#wa-${side}-rows`);
      if (!box) continue;
      const all = side === 'own' ? data.own : data.enemy;
      const q = ($(`#wa-${side}-q`)?.value || '').trim().toLowerCase();
      const value = side === 'own' ? m => m.total ?? -1 : m => m.estimate ?? -1;
      const list = all.filter(m => !q || m.name.toLowerCase().includes(q))
        .sort((a, b) => sorts[side] === 'name' ? a.name.localeCompare(b.name) : value(b) - value(a) || a.name.localeCompare(b.name));
      $(`#wa-${side}-count`).textContent = q ? `${list.length} of ${all.length}` : `${all.length}`;
      box.innerHTML = list.length === 0 ? '<div class="empty">No member matches.</div>' : list.map(m => row(side, m)).join('');
    }
  }

  function row(side, m) {
    const groups = data.war ? data.groups.filter(g => (side === 'own' ? g.attackers : g.defenders).includes(m.id)).map(g => g.no) : [];
    const badges = groups.map(n => `<span class="wa-badge">G${n}</span>`).join('');
    const stats = side === 'own' ? ownStats(m) : enemyStats(m), tip = side === 'own' ? ownTip(m) : enemyTip(m);
    const unknown = side === 'own' ? m.total == null : m.estimate == null;
    const act = m.activity === 'Online' ? 'on' : m.activity === 'Idle' ? 'idle' : 'off';
    let pick = '';
    if (data.war && SMALL.matches && data.groups.length) {
      const opts = data.groups.filter(g => side === 'enemy' || !groups.includes(g.no))
        .map(g => `<option value="${g.no}"${side === 'enemy' && groups[0] === g.no ? ' selected' : ''}>Group ${g.no}</option>`).join('');
      pick = `<select class="wa-pick" data-pick="${side}" data-player="${m.id}" aria-label="Put in a group">
        <option value="">${side === 'own' ? '+ group' : groups.length ? 'move' : '+ group'}</option>${opts}</select>`;
    }
    const draggable = data.war && !SMALL.matches && data.groups.length;
    return `<div class="wa-row${draggable ? ' drag' : ''}" data-drag="${side === 'own' ? 'attacker' : 'defender'}" data-player="${m.id}">
      <span class="ball ${act}" title="${esc(m.activity)}"></span>
      <span class="wa-name">${esc(m.name)}${side === 'own' && !m.linked ? ' <span class="muted" title="Not linked to Discord (/verify): gets no targets">·</span>' : ''}</span>
      ${badges}
      <span class="wa-stats${unknown ? ' unknown' : ''}" title="${esc(tip)}">${esc(stats)}</span>${pick}</div>`;
  }

  function totals() {
    const t = data.totals;
    const table = (title, rows) => {
      const body = rows.length === 0
        ? '<div class="empty">Nothing yet: totals appear after the second scan.</div>'
        : `<table class="grid wa-totals"><thead><tr><th class="num">#</th><th>Player</th><th class="num">Xan</th><th class="num">OD</th><th class="num">Atks</th></tr></thead><tbody>
          ${rows.map((r, i) => `<tr><td class="num muted">${i + 1}.</td><td>${esc(r.name)}</td><td class="num">${cell(r.xanax)}</td><td class="num">${cell(r.overdoses)}</td><td class="num">${cell(r.attacks)}</td></tr>`).join('')}
          </tbody></table>`;
      return `<div class="box"><div class="title">${title}</div><div class="body flush wa-totals-body">${body}</div></div>`;
    };
    const since = t.since ? `since ${day(t.since)}` : 'no scan yet';
    return `<h2 class="wa-section">Activity since monitoring started <span class="muted">(${since}${t.lastScanAt ? ' · last scan ' + fmt.time(t.lastScanAt) : ''})</span></h2>
      <div class="wa-totals-pair">${table('Our faction', t.own)}${table(esc(data.war.opponentName || 'Enemy'), t.enemy)}</div>`;
  }
  const cell = n => n > 0 ? '+' + n : '<span class="muted">–</span>';

  // ---------- clicks, selects, search ----------
  async function onClick(ev) {
    const rm = ev.target.closest('[data-remove]');
    if (rm) {
      const kind = rm.dataset.remove === 'attacker' ? 'attackers' : 'defenders';
      return change('DELETE', `/web/war/groups/${rm.dataset.group}/${kind}/${rm.dataset.player}`);
    }
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'add-group') { b.disabled = true; return change('POST', '/web/war/groups', undefined, 'Group added.'); }
    if (b.dataset.act === 'delete-group') return change('DELETE', `/web/war/groups/${b.dataset.group}`, undefined, `Group ${b.dataset.group} deleted.`);
    if (b.dataset.act === 'save-options') {
      const custom = $('#wa-custom').checked, n = parseInt($('#wa-interval').value, 10);
      if (custom && !(n >= 10 && n <= 1440)) return showMsg('The scan interval must be between 10 and 1440 minutes.');
      return change('PUT', '/web/war/options', { scanIntervalMinutes: custom ? n : null, stopScansAtStart: $('#wa-stop').checked }, 'Scan options saved.');
    }
  }

  function onChange(ev) {
    const t = ev.target;
    if (t.id === 'wa-custom') { $('#wa-interval').disabled = !t.checked; return; }
    if (t.dataset.sort) { sorts[t.dataset.sort] = t.value; renderLists(); return; }
    if (t.dataset.pick && t.value) {
      const kind = t.dataset.pick === 'own' ? 'attackers' : 'defenders';
      change('PUT', `/web/war/groups/${t.value}/${kind}/${t.dataset.player}`);
    }
  }

  function onInput(ev) { if (ev.target.id === 'wa-own-q' || ev.target.id === 'wa-enemy-q') renderLists(); }

  // ---------- drag and drop (pointer events: mouse and pen; phones use the select) ----------
  function onPointerDown(ev) {
    const src = ev.target.closest('.wa-row.drag');
    if (!src || ev.button !== 0 || ev.target.closest('select,button,a')) return;
    ev.preventDefault();
    drag = { kind: src.dataset.drag, player: +src.dataset.player, x: ev.clientX, y: ev.clientY, ghost: null, src, target: null };
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', endDrag);
  }

  function onPointerMove(ev) {
    if (!drag) return;
    if (!drag.ghost) {
      if (Math.abs(ev.clientX - drag.x) + Math.abs(ev.clientY - drag.y) < 5) return;   // a click, not a drag yet
      drag.ghost = document.createElement('div');
      drag.ghost.className = 'wa-ghost ' + drag.kind;
      drag.ghost.textContent = drag.src.querySelector('.wa-name').textContent;
      document.body.appendChild(drag.ghost);
      drag.src.classList.add('dragging');
      root.classList.add('wa-dragging', 'wa-dragging-' + drag.kind);
    }
    drag.ghost.style.left = ev.clientX + 12 + 'px';
    drag.ghost.style.top = ev.clientY + 8 + 'px';
    const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-drop-group]');
    if (over !== drag.target) {
      drag.target?.classList.remove('over');
      drag.target = over || null;
      drag.target?.classList.add('over');
    }
  }

  function onPointerUp() {
    const d = drag;
    endDrag();
    if (!d || !d.ghost || !d.target) return;
    const no = +d.target.dataset.dropGroup, g = data.groups.find(x => x.no === no);
    const list = d.kind === 'attacker' ? g.attackers : g.defenders;
    if (list.includes(d.player)) return;   // already there
    change('PUT', `/web/war/groups/${no}/${d.kind === 'attacker' ? 'attackers' : 'defenders'}/${d.player}`);
  }

  function endDrag() {
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('pointercancel', endDrag);
    if (!drag) return;
    drag.ghost?.remove();
    drag.src?.classList.remove('dragging');
    drag.target?.classList.remove('over');
    root?.classList.remove('wa-dragging', 'wa-dragging-attacker', 'wa-dragging-defender');
    drag = null;
  }

  return { title: 'War admin', mount, unmount };
})();
