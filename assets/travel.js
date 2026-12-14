// The travel page: monitored items with live stock and upcoming restocks (refreshed every 5 s), the user's options, and an
// item browser to add monitors (search by name, filter by country). Data: TornBot /web/travel, /web/travel/items.
'use strict';
window.PAGES = window.PAGES || {};

PAGES.travel = (() => {
  const MONITOR_EVERY = 5000;     // ms, monitored items
  const ITEMS_EVERY = 60000;      // ms, the item browser (market prices change slowly; bazaar prices are only the cached ones)
  const METHODS = [['Standard', 'Standard airline'], ['Airstrip', 'Airstrip'], ['Wlt', 'WLT (private jet)'], ['Business', 'Business class']];

  let root = null, monitorTimer = null, itemsTimer = null, tickTimer = null;
  let monitor = null, items = null, clockOffset = 0, busy = false;

  const now = () => Math.floor(Date.now() / 1000) + clockOffset;   // server time (Unix s)

  // phone layout (same breakpoint as site.css): the tables are rendered as two rows per record instead of wide columns
  const SMALL = window.matchMedia('(max-width: 760px)');
  const narrow = () => SMALL.matches;
  function onWidth() { if (monitor) renderMonitor(); if (items) renderItems(); }

  // ---------- page frame ----------
  function mount(el) {
    root = el;
    root.innerHTML = `
      <h1 class="page-title">Travel</h1>
      <div id="tv-msg"></div>

      <div class="box">
        <div class="title">Your travel<span class="right" id="tv-status-right"></span></div>
        <div class="body">
          <div id="tv-status" class="muted">Loading…</div>
          <div class="toolbar" style="margin:10px -10px -10px;border-top:1px solid var(--line);border-bottom:0">
            <label class="inline">Travel method
              <select id="tv-method">${METHODS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
            <label class="inline">Show next
              <select id="tv-count">${[1, 2, 3, 4].map(n => `<option value="${n}">${n}</option>`).join('')}</select> restocks</label>
            <label class="inline">Profit per item from
              <select id="tv-basis"><option value="Market">market price</option><option value="Bazaar">lowest bazaar price</option></select></label>
            <span id="tv-opt-msg" class="muted"></span>
          </div>
        </div>
      </div>

      <div class="box">
        <div class="title">Monitored items<span class="right" id="tv-updated"></span></div>
        <div class="body flush" id="tv-monitor"><div class="empty">Loading…</div></div>
      </div>

      <div class="box">
        <div class="title">Add a monitor<span class="right" id="tv-items-updated"></span></div>
        <div class="toolbar">
          <input id="tv-q" type="text" placeholder="Search item name" style="width:180px">
          <select id="tv-country"><option value="">All countries</option></select>
          <label class="inline"><input id="tv-instock" type="checkbox"> In stock only</label>
          <span class="muted">Alert from</span>
          <input id="tv-minqty" type="number" min="1" value="1" style="width:70px" title="Only alert when at least this many are in stock">
          <span class="muted">in stock, profit at least $</span>
          <input id="tv-minprofit" type="number" min="0" placeholder="any" style="width:100px" title="Only alert when market price - cost is at least this (per item)">
        </div>
        <div class="body flush" id="tv-items"><div class="empty">Loading…</div></div>
      </div>`;

    for (const id of ['tv-method', 'tv-count', 'tv-basis']) root.querySelector('#' + id).onchange = saveOptions;
    for (const id of ['tv-q', 'tv-country', 'tv-instock']) root.querySelector('#' + id).oninput = renderItems;
    root.querySelector('#tv-monitor').onclick = onMonitorClick;
    root.querySelector('#tv-items').onclick = onItemsClick;
    document.addEventListener('visibilitychange', onVisibility);
    SMALL.addEventListener('change', onWidth);

    loadMonitor();
    loadItems();
    monitorTimer = setInterval(() => { if (!document.hidden) loadMonitor(); }, MONITOR_EVERY);
    itemsTimer = setInterval(() => { if (!document.hidden) loadItems(); }, ITEMS_EVERY);
    tickTimer = setInterval(renderStatus, 1000);   // arrival countdown between refreshes
  }

  function unmount() {
    clearInterval(monitorTimer); clearInterval(itemsTimer); clearInterval(tickTimer);
    document.removeEventListener('visibilitychange', onVisibility);
    SMALL.removeEventListener('change', onWidth);
    root = null; monitor = null; items = null;
  }

  function onVisibility() { if (!document.hidden && root) { loadMonitor(); loadItems(); } }

  const $ = sel => root && root.querySelector(sel);

  function showError(e) {
    const box = $('#tv-msg');
    if (box) box.innerHTML = e ? `<div class="msg err">${esc(e.message || e)}</div>` : '';
  }

  // ---------- data ----------
  async function loadMonitor() {
    if (busy) return;
    busy = true;
    try {
      const m = await api('GET', '/web/travel');
      if (!root) return;
      clockOffset = m.now - Math.floor(Date.now() / 1000);
      monitor = m;
      showError(null);
      renderOptions();
      renderStatus();
      renderMonitor();
    } catch (e) { if (root && e.status !== 401) showError(e); }
    finally { busy = false; }
  }

  async function loadItems() {
    try {
      const r = await api('GET', '/web/travel/items');
      if (!root) return;
      items = r;
      const sel = $('#tv-country');
      if (sel.options.length === 1)
        for (const c of r.countries) sel.add(new Option(c.name, c.code));
      $('#tv-items-updated').textContent = 'prices ' + fmt.time(r.now);
      renderItems();
    } catch (e) { if (root && e.status !== 401) showError(e); }
  }

  async function saveOptions() {
    const body = { method: $('#tv-method').value, restockCount: +$('#tv-count').value, profitBasis: $('#tv-basis').value };
    $('#tv-opt-msg').textContent = 'Saving…';
    try {
      await api('PUT', '/web/travel/options', body);
      $('#tv-opt-msg').textContent = 'Saved.';
      await Promise.all([loadMonitor(), loadItems()]);
    } catch (e) { $('#tv-opt-msg').textContent = ''; showError(e); }
  }

  // ---------- rendering: options and status ----------
  function renderOptions() {
    const o = monitor.options;
    // the same options as the settings page: keep the shared copy current
    SETTINGS.method = o.method;
    if (o.timeDisplay) SETTINGS.timeDisplay = o.timeDisplay;
    // do not overwrite a select the user is changing right now
    if (document.activeElement !== $('#tv-method')) $('#tv-method').value = o.method;
    if (document.activeElement !== $('#tv-count')) $('#tv-count').value = String(o.restockCount);
    if (document.activeElement !== $('#tv-basis')) $('#tv-basis').value = o.profitBasis;
  }

  function renderStatus() {
    if (!root || !monitor) return;
    const s = monitor.status, t = now();
    let text;
    switch (s.phase) {
      case 'InTorn': text = 'You are in Torn.'; break;
      case 'Abroad': text = `You are in <b>${esc(s.countryName)}</b>.`; break;
      case 'Outbound': text = `You are flying to <b>${esc(s.countryName)}</b>.`; break;
      case 'Returning': text = 'You are flying back to Torn.'; break;
      default: text = 'Your travel status is unknown right now.';
    }
    if (s.arrivalFrom && (s.phase === 'Outbound' || s.phase === 'Returning')) {
      text += s.arrivalFrom === s.arrivalTo
        ? ` Landing at <b>${fmt.time(s.arrivalFrom)}</b> (${fmt.rel(s.arrivalFrom, t)}).`
        : ` Landing between <b>${fmt.time(s.arrivalFrom)}</b> and <b>${fmt.time(s.arrivalTo)}</b> (estimated).`;
    }
    if (s.method) text += ` <span class="muted">(${esc(s.method)})</span>`;
    if (!monitor.travelEnabled) text += '<div class="msg" style="margin-bottom:0">Travel alerts are switched off in your faction\'s Discord server, so new monitors cannot be added (an admin can turn them on with /botoptions).</div>';
    $('#tv-status').innerHTML = text;
    $('#tv-status-right').textContent = fmt.time(t);
  }

  // ---------- rendering: monitored items ----------
  function renderMonitor() {
    const m = monitor, t = now();
    $('#tv-updated').textContent = `auto-refresh 5 s · updated ${fmt.time(m.now, true)} · ${m.watches.length}/${m.maxWatches}`;
    if (m.watches.length === 0) {
      $('#tv-monitor').innerHTML = '<div class="empty">You do not monitor any item yet. Add one below.</div>';
      return;
    }
    const basis = m.options.profitBasis === 'Bazaar' ? 'bazaar' : 'market';
    const small = narrow();
    const cols = small ? 3 : 6;
    const rows = [];
    for (const w of m.watches) {
      const where = w.country ? esc(w.shops[0]?.countryName || w.country) : 'any country';
      const prices = [`market ${fmt.money(w.marketPrice)}`, `bazaar ${w.bazaarPrice != null ? fmt.money(w.bazaarPrice) : '–'}`].join(' · ');
      const rule = `min ${fmt.num(w.minQuantity)}` + (w.minProfit != null ? ` · profit ≥ ${fmt.money(w.minProfit)}` : '');
      rows.push(`<tr class="group"><td colspan="${cols}">
          <button class="btn red small" style="float:right;margin-left:8px" data-remove="${w.id}" title="Stop monitoring">Remove</button>
          ${esc(w.itemName)} <span class="muted" style="font-weight:normal">· ${where} · ${rule} · ${prices} · restock delay ${Math.round(w.delayMinutes)}m (${esc(w.delaySource)})</span></td></tr>`);
      if (w.shops.length === 0) rows.push(`<tr><td colspan="${cols}" class="muted">No foreign shop sells this item right now.</td></tr>`);
      for (const s of w.shops) rows.push(shopRow(s, t, small));
    }
    const nextHead = `Next restock${m.options.restockCount > 1 ? 's' : ''} · when to leave`;
    // phone: country, stock and profit on one row, the restocks on a full-width row below (see shopRow)
    $('#tv-monitor').innerHTML = small
      ? `<table class="grid stacked">
          <thead><tr><th>Country</th><th class="num">Stock</th><th class="num">Profit (${basis})</th></tr></thead>
          <tbody>${rows.join('')}</tbody></table>`
      : `<table class="grid">
          <thead><tr><th>Country</th><th class="num">Stock</th><th class="num">Cost</th><th class="num">Profit (${basis})</th>
          <th class="num">Flight</th><th>${nextHead}</th></tr></thead>
          <tbody>${rows.join('')}</tbody></table>`;
  }

  /** One country of a watch: one row on desktop; on a phone (<paramref small>) a main row plus a full-width restock row. */
  function shopRow(s, t, small) {
    const st = monitor.status;
    const heading = st.phase === 'Outbound' && st.country === s.country;
    const country = esc(s.countryName) + (heading ? ' <span class="pill warn" title="You are flying here">✈ you</span>' : '');
    if (!s.hasData) return `<tr><td>${country}</td><td colspan="${small ? 2 : 5}" class="muted">No stock data.</td></tr>`;

    const stock = s.quantity > 0 ? `<span class="good">${fmt.num(s.quantity)}</span>` : '<span class="bad">0</span>';
    const profit = s.profit == null ? '<span class="muted">–</span>' : `<span class="${s.profit >= 0 ? 'money' : 'bad'}">${fmt.money(s.profit)}</span>`;
    const age = s.reportedAt ? `<div class="muted" style="font-size:11px">seen ${fmt.rel(s.reportedAt, t)}</div>` : '';
    const land = t + s.flightSeconds;
    let next;
    if (s.quantity > 0) {
      next = `<span class="pill good">In stock</span> <span class="muted">leave now, land ${fmt.time(land)}</span>`;
    } else if (s.restocks.length === 0) {
      next = s.phaseLost
        ? '<span class="muted">Too many unseen restocks: no estimate until it is seen in stock again.</span>'
        : '<span class="muted">No estimate yet (the sell-out was not seen).</span>';
    } else {
      next = s.restocks.map((r, i) => restockLine(r, i, s, t)).join('');
      if (s.confidence != null) next += `<div class="muted" style="font-size:11px">confidence ${Math.round(s.confidence * 100)}%` +
        (s.missedCycles ? ` · ${s.missedCycles} restock${s.missedCycles > 1 ? 's' : ''} missed` : '') + (s.freshData ? ' · data is fresh, may need calibration' : '') + '</div>';
    }
    if (small)
      return `<tr class="main"><td>${country}${age}</td><td class="num">${stock}</td><td class="num">${profit}</td></tr>
        <tr class="detail"><td colspan="3"><div class="muted" style="font-size:12px">cost ${fmt.money(s.cost)} · flight ${fmt.dur(s.flightSeconds)}</div>${next}</td></tr>`;
    return `<tr><td>${country}${age}</td><td class="num">${stock}</td><td class="num">${fmt.money(s.cost)}</td><td class="num">${profit}</td>
      <td class="num">${fmt.dur(s.flightSeconds)}</td><td>${next}</td></tr>`;
  }

  /** One restock: when (TCT or local, relative, +/- spread) and when to leave to land at the start of its window. */
  function restockLine(r, i, s, t) {
    const spread = Math.round((r.end - r.start) / 2);
    const leave = r.start - s.flightSeconds;
    const src = r.source === 'prometheus' ? ' <span class="pill" title="Restock time from Prometheus; later ones add the restock delay">P</span>' : '';
    let when;
    if (r.end < t) when = '<span class="muted">passed</span>';
    else if (leave > t) when = `<span class="good">leave ${fmt.time(leave)} (${fmt.rel(leave, t)})</span>`;
    else if (t + s.flightSeconds <= r.end) when = '<span class="warn">leave now to land in the window</span>';
    else when = '<span class="muted">too late to fly there</span>';
    return `<div>${i + 1}. <b>${fmt.time(r.expectedAt)}</b> <span class="muted">(${fmt.rel(r.expectedAt, t)}${spread > 0 ? ', ±' + fmt.dur(spread) : ''})</span>${src} · ${when}</div>`;
  }

  async function onMonitorClick(ev) {
    const b = ev.target.closest('[data-remove]');
    if (!b) return;
    b.disabled = true;
    try {
      await api('DELETE', '/web/travel/watches/' + b.dataset.remove);
      await Promise.all([loadMonitor(), loadItems()]);
    } catch (e) { b.disabled = false; showError(e); }
  }

  // ---------- rendering: item browser ----------
  function renderItems() {
    if (!root || !items) return;
    const q = $('#tv-q').value.trim().toLowerCase(), country = $('#tv-country').value, inStock = $('#tv-instock').checked;
    const list = items.items.filter(i => (!q || i.itemName.toLowerCase().includes(q)) && (!country || i.country === country) && (!inStock || i.quantity > 0));
    if (list.length === 0) { $('#tv-items').innerHTML = '<div class="empty">No item matches.</div>'; return; }
    const basis = items.profitBasis === 'Bazaar' ? 'bazaar' : 'market';
    const can = items.travelEnabled;
    const small = narrow();
    const rows = list.map(i => {
      const profit = i.profit == null ? '<span class="muted">–</span>' : `<span class="${i.profit >= 0 ? 'money' : 'bad'}">${fmt.money(i.profit)}</span>`;
      const stock = i.quantity > 0 ? fmt.num(i.quantity) : '<span class="bad">0</span>';
      const action = i.watchId
        ? `<span class="pill good">monitored #${i.watchId}</span>`
        : `<button class="btn green small" data-add="${i.itemId}" data-country="${i.country}" ${can ? '' : 'disabled'} title="Monitor in ${esc(i.countryName)}">+ ${esc(small ? i.country.toUpperCase() : i.countryName)}</button>
           <button class="btn small" data-add="${i.itemId}" data-country="any" ${can ? '' : 'disabled'} title="Monitor in every country that sells it">+ any</button>`;
      // phone: item, country and the buttons on one row; stock, cost and profit on the row below
      if (small)
        return `<tr class="main"><td><b>${esc(i.itemName)}</b></td><td>${esc(i.countryName)}</td><td class="actions">${action}</td></tr>
          <tr class="detail"><td colspan="3"><span class="kv">stock <b>${stock}</b></span><span class="kv">cost <b>${fmt.money(i.cost)}</b></span><span class="kv">profit <b>${profit}</b></span></td></tr>`;
      return `<tr><td>${esc(i.itemName)}</td><td>${esc(i.countryName)}</td>
        <td class="num">${stock}</td><td class="num">${fmt.money(i.cost)}</td>
        <td class="num">${fmt.money(i.marketPrice)}</td><td class="num">${i.bazaarPrice != null ? fmt.money(i.bazaarPrice) : '–'}</td>
        <td class="num">${profit}</td><td style="white-space:nowrap">${action}</td></tr>`;
    });
    const head = small
      ? `<tr><th>Item</th><th>Country</th><th></th></tr>`
      : `<tr><th>Item</th><th>Country</th><th class="num">Stock</th><th class="num">Cost</th>
         <th class="num">Market</th><th class="num" title="Lowest bazaar price, when known">Bazaar</th><th class="num">Profit (${basis})</th><th></th></tr>`;
    $('#tv-items').innerHTML = `<table class="grid${small ? ' stacked' : ''}"><thead>${head}</thead>
      <tbody>${rows.join('')}</tbody></table>
      <div class="hint" style="padding:6px 10px">${list.length} of ${items.items.length} shop items${small ? ` · profit from ${basis} price` : ''}. Bazaar prices show once someone monitors the item.</div>`;
  }

  async function onItemsClick(ev) {
    const b = ev.target.closest('[data-add]');
    if (!b) return;
    const minQty = parseInt($('#tv-minqty').value, 10);
    const minProfit = parseInt($('#tv-minprofit').value, 10);
    b.disabled = true;
    try {
      await api('POST', '/web/travel/watches', {
        itemId: +b.dataset.add, country: b.dataset.country,
        minQuantity: minQty > 0 ? minQty : 1, minProfit: minProfit > 0 ? minProfit : null
      });
      showError(null);
      await Promise.all([loadMonitor(), loadItems()]);
    } catch (e) { b.disabled = false; showError(e); }
  }

  return { title: 'Travel', mount, unmount };
})();
