// The settings page: how times are shown (TCT or local) and the preferred flight method (the same option as on the travel
// page). Saved on the server per user (PUT /web/options), so they follow you between devices.
'use strict';
window.PAGES = window.PAGES || {};

PAGES.settings = (() => {
  const METHODS = [['Standard', 'Standard airline'], ['Airstrip', 'Airstrip'], ['Wlt', 'WLT (private jet)'], ['Business', 'Business class']];
  let root = null, clockTimer = null;

  function mount(el) {
    root = el;
    root.innerHTML = `
      <h1 class="page-title">Settings</h1>
      <div id="st-msg"></div>
      <div class="box">
        <div class="title">Display</div>
        <div class="body">
          <div class="field">
            <label>Show times in</label>
            <label class="inline" style="margin-right:16px"><input type="radio" name="st-time" value="Tct"> TCT (Torn City Time)</label>
            <label class="inline"><input type="radio" name="st-time" value="Local"> My local time</label>
            <div class="hint" id="st-clock"></div>
          </div>
        </div>
      </div>
      <div class="box">
        <div class="title">Travel</div>
        <div class="body">
          <div class="field" style="margin-bottom:0">
            <label for="st-method">Preferred flight method</label>
            <select id="st-method">${METHODS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
            <div class="hint">Used to calculate flight times and "leave at" times on the travel page. The same setting as on the travel page.</div>
          </div>
        </div>
      </div>
      <div class="hint" id="st-saved"></div>`;

    show();
    for (const r of root.querySelectorAll('input[name=st-time]')) r.onchange = save;
    root.querySelector('#st-method').onchange = save;
    clockTimer = setInterval(showClock, 1000);

    // read the stored values again (they may have been changed on another device)
    api('GET', '/web/options').then(o => { if (!root) return; SETTINGS.timeDisplay = o.timeDisplay; SETTINGS.method = o.method; show(); })
      .catch(e => { if (root && e.status !== 401) say(e.message, 'err'); });
  }

  function unmount() { clearInterval(clockTimer); root = null; }

  function show() {
    for (const r of root.querySelectorAll('input[name=st-time]')) r.checked = r.value === SETTINGS.timeDisplay;
    root.querySelector('#st-method').value = SETTINGS.method;
    showClock();
  }

  function showClock() {
    if (!root) return;
    const now = Math.floor(Date.now() / 1000);
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'your time zone';
    root.querySelector('#st-clock').textContent = SETTINGS.timeDisplay === 'Local'
      ? `Now ${fmt.time(now, true)} in ${tz}. All TCT times on this site are converted to this time.`
      : `Now ${fmt.time(now, true)}. TCT is the same as UTC.`;
  }

  function say(text, cls) { root.querySelector('#st-msg').innerHTML = text ? `<div class="msg ${cls || ''}">${esc(text)}</div>` : ''; }

  async function save() {
    const timeDisplay = root.querySelector('input[name=st-time]:checked')?.value || SETTINGS.timeDisplay;
    const method = root.querySelector('#st-method').value;
    root.querySelector('#st-saved').textContent = 'Saving…';
    try {
      const o = await api('PUT', '/web/options', { timeDisplay, method });
      if (!root) return;
      SETTINGS.timeDisplay = o.timeDisplay;
      SETTINGS.method = o.method;
      say('');
      root.querySelector('#st-saved').textContent = 'Saved.';
      show();
    } catch (e) {
      if (!root) return;
      root.querySelector('#st-saved').textContent = '';
      say(e.message, 'err');
      show();   // back to the stored values
    }
  }

  return { title: 'Settings', mount, unmount };
})();
