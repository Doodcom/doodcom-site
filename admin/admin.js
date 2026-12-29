// Doodcom's own page for reading the problem reports people send from the apps. The server decides
// who may read them (report_readers in the app's supabase/migrations): this page has no secrets.
(function () {
  'use strict';
  if (window.top !== window.self) return; // never inside somebody else's page

  // The public address and key every Doodcom app ships with.
  var SERVER = 'https://bypxzoyyrcirzsrmxjmj.supabase.co', KEY = 'sb_publishable_S3Tgb-hHsJ4j2GQ4qTjYnA_qlL1j4w0';
  var STORE = 'doodcom-admin', DAYS = 30;
  var APPS = { hub: 'Doodcom Hub', tv: 'Doodcom TV', play: 'Doodcom Player (Google Play)', web: 'Doodcom Player (website)' };
  var TROUBLE = /error|exception|fail|couldn't|could not|crash|stall|closed by|low memory|out of memory|not responding|timed? ?out/i;
  var $ = function (id) { return document.getElementById(id); };

  var borrowing = false; // using the sign-in from doodcom.com/account
  var reports = [], current = null, showing = 'open', loadedAt = 0, details = {};
  // [turn] changes when the page is locked, so an answer still on its way isn't shown afterwards.
  // [saves] counts the notes saved, so a list asked for before one doesn't bring back the old words.
  var turn = 0, saves = 0, whose = '', noteWas = '';

  // ---------------------------------------------------------------- Signing in

  function stored() {
    try { return JSON.parse(localStorage.getItem(STORE) || sessionStorage.getItem(STORE)); } catch (e) { return null; }
  }
  function forget() {
    try { localStorage.removeItem(STORE); sessionStorage.removeItem(STORE); } catch (e) {}
  }
  // The sign-in from doodcom.com/account, so opening this page from there doesn't ask again. It is
  // used only while it lasts (up to an hour) and never renewed here: a renewal works once, and that
  // page needs it.
  function lent() {
    try {
      var j = JSON.parse(localStorage.getItem('doodcom-main') || sessionStorage.getItem('doodcom-main'));
      if (j && j.access_token && j.expires_at * 1000 - Date.now() > 60000) return { access: j.access_token, email: (j.user && j.user.email) || '' };
    } catch (e) {}
    return null;
  }
  function store(j, before) {
    var s = {
      access: j.access_token, refresh: j.refresh_token, expires: Date.now() + (j.expires_in || 3600) * 1000,
      email: (j.user && j.user.email) || before.email, keep: before.keep, since: before.since,
    };
    forget();
    (s.keep ? localStorage : sessionStorage).setItem(STORE, JSON.stringify(s));
    return s;
  }

  function Problem(message, status) { this.message = message; this.status = status; }

  async function ask(path, options) {
    var r;
    try { r = await fetch(SERVER + path, options); } catch (e) { throw new Problem('Couldn\'t reach Doodcom\'s server. Check your connection and try again.', 0); }
    var text = await r.text(), j = null;
    try { j = text ? JSON.parse(text) : null; } catch (e) {}
    if (!r.ok) throw new Problem((j && (j.msg || j.message || j.error_description)) || 'The server answered with an error (' + r.status + ').', r.status);
    return j;
  }

  function auth(path, body, access) {
    var headers = { apikey: KEY, 'Content-Type': 'application/json' };
    if (access) headers.Authorization = 'Bearer ' + access;
    return ask('/auth/v1/' + path, { method: 'POST', headers: headers, body: JSON.stringify(body || {}) });
  }

  // One renewal at a time, even with the page open in two tabs: a used renewal can't be used again.
  function alone(work) { return navigator.locks ? navigator.locks.request(STORE, work) : work(); }

  async function access() {
    var s = stored();
    if (!s) {
      var a = lent();
      if (a) return a.access;
      throw new Problem(borrowing ? 'Open this page from My account again, or sign in here.' : 'Please sign in.', 401);
    }
    if (Date.now() - s.since > DAYS * 86400000) { forget(); throw new Problem('It\'s been 30 days, so please sign in again.', 401); }
    if (s.expires - Date.now() > 60000) return s.access;
    return alone(async function () {
      s = stored();
      if (!s) throw new Problem('Please sign in.', 401);
      if (s.expires - Date.now() > 60000) return s.access;
      try {
        return store(await auth('token?grant_type=refresh_token', { refresh_token: s.refresh }), s).access;
      } catch (e) {
        if (e.status >= 400 && e.status < 500 && e.status !== 429) { forget(); throw new Problem('Your sign-in has run out. Please sign in again.', 401); }
        throw e;
      }
    });
  }

  async function data(path, method, body) {
    var headers = { apikey: KEY, Authorization: 'Bearer ' + await access(), 'Content-Type': 'application/json' };
    if (method === 'PATCH') headers.Prefer = 'return=representation';
    return ask('/rest/v1/' + path, { method: method || 'GET', headers: headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  }

  // ---------------------------------------------------------------- What is on the page

  function say(id, text) { $(id).textContent = text || ''; $(id).hidden = !text; }
  function only(id) { ['signin', 'refused', 'reports'].forEach(function (s) { $(s).hidden = s !== id; }); }
  function askToSignIn(why) {
    turn++;
    reports = []; details = {}; current = null; whose = ''; noteWas = '';
    ['who-email', 'list', 'r-code', 'r-facts', 'r-words', 'r-lines', 'r-log', 'r-saved', 'count-open', 'count-done', 'count-all'].forEach(function (id) { $(id).textContent = ''; });
    ['search', 'r-note', 'r-find', 'password'].forEach(function (id) { $(id).value = ''; });
    document.title = 'Doodcom admin';
    only('signin'); $('who').hidden = true; $('open').hidden = true; $('pick').hidden = false;
    say('list-msg'); say('signin-msg', why);
  }
  // Reports aren't left on the screen once the sign-in they were read with has gone or changed: it
  // may have been ended in another tab, or run out while nobody was here.
  function check() {
    if ($('signin').hidden === false || !whose) return;
    var s = stored();
    if (s && Date.now() - s.since > DAYS * 86400000) { forget(); s = null; }
    s = s || lent();
    if (!s) askToSignIn(borrowing ? 'That sign-in has ended. Open this page from My account again, or sign in here.' : 'You\'ve been signed out.');
    else if (s.email !== whose) { askToSignIn(); start(); }
  }
  function trouble(id, e) { if (e.status === 401) askToSignIn(e.message); else say(id, e.message || String(e)); }
  function when(iso) { return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  function app(r) { return Object.prototype.hasOwnProperty.call(APPS, r.app) ? APPS[r.app] : r.app; }
  function add(parent, tag, text, className) {
    var el = document.createElement(tag);
    if (text != null) el.textContent = text; // always text, never HTML
    if (className) el.className = className;
    parent.appendChild(el);
    return el;
  }

  async function start() {
    var s = stored() || lent();
    if (!s) return askToSignIn();
    borrowing = !stored();
    whose = s.email;
    var mine = turn;
    $('who-email').textContent = s.email || '';
    $('signout').hidden = borrowing; // signing out is done where they signed in
    $('who').hidden = false;
    try {
      var may = await data('rpc/is_report_reader', 'POST', {});
      if (mine !== turn) return;
      if (may !== true) {
        if (borrowing) return askToSignIn();
        $('refused-why').textContent = 'This account can\'t read the reports. Sign out, then sign in with the one that can.';
        return only('refused');
      }
    } catch (e) {
      if (mine !== turn) return;
      if (e.status === 401) return askToSignIn(e.message);
      $('refused-why').textContent = e.status === 404 ? 'Reading reports isn\'t switched on yet.' : e.message;
      return only('refused');
    }
    only('reports');
    await load();
    if (mine === turn) openFromAddress();
  }

  async function load() {
    var mine = turn;
    $('refresh').disabled = true;
    try {
      var rows, before;
      do {
        before = saves;
        rows = await data('problem_reports?select=id,code,created_at,app,version,device,message,done_at,note&order=id.desc&limit=300');
        if (mine !== turn) return;
      } while (before !== saves);
      reports = rows;
      loadedAt = Date.now();
      // The open report carries on as the new copy of itself, keeping a note being written.
      var again = current && reports.find(function (r) { return r.id === current.id; });
      if (again) {
        if ($('r-note').value === noteWas) $('r-note').value = noteWas = again.note;
        current = again;
        drawDone();
      }
      say('list-msg');
      draw();
    } catch (e) { if (mine === turn) trouble('list-msg', e); } finally { $('refresh').disabled = false; }
  }

  // A report's place in the address: its number, and its id as well if another has the same number.
  function address(r) {
    return reports.some(function (x) { return x.code === r.code && x.id !== r.id; }) ? r.code + '-' + r.id : r.code;
  }

  function draw() {
    var open = reports.filter(function (r) { return !r.done_at; }).length;
    $('count-open').textContent = open; $('count-done').textContent = reports.length - open; $('count-all').textContent = reports.length;
    document.title = (open ? '(' + open + ') ' : '') + 'Doodcom admin';
    document.querySelectorAll('[data-show]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.show === showing)); });
    var words = $('search').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    var list = $('list'), top = list.scrollTop;
    list.textContent = '';
    var shown = reports.filter(function (r) {
      // A search looks through every report, whichever button is chosen.
      if (!words.length) return showing === 'all' || !!r.done_at === (showing === 'done');
      var all = [r.code, app(r), r.version, r.device, r.message, r.note].join(' ').toLowerCase();
      return words.every(function (w) { return all.indexOf(w) >= 0; });
    });
    shown.forEach(function (r) {
      var b = add(list, 'button', null, r.done_at ? '' : 'new');
      b.setAttribute('aria-current', String(!!current && current.id === r.id));
      var line = add(b, 'span', null, 'line');
      add(line, 'span', r.code, 'code');
      add(line, 'small', when(r.created_at));
      add(b, 'small', app(r) + ' ' + r.version + ' · ' + r.device);
      add(b, 'span', r.message || 'No message', 'said');
      b.onclick = function () {
        location.hash = address(r);
        open_(r);
        // On a phone the report is below the list.
        if (matchMedia('(max-width: 900px)').matches) $('report').scrollIntoView();
      };
    });
    if (!shown.length) add(list, 'p', words.length ? 'No report matches that.' : showing === 'open' ? 'Nothing to look at.' : 'Nothing here yet.', 'note');
    list.scrollTop = top;
  }

  function openFromAddress() {
    var asked = location.hash.slice(1).toUpperCase().split('-'), code = asked[0], id = asked[1];
    if (!code || $('reports').hidden) return;
    var found = reports.filter(function (x) { return x.code === code && (!id || String(x.id) === id); });
    if (current && found.some(function (x) { return x.id === current.id; })) return;
    if (!found.length) return say('list-msg', 'There is no report ' + code + ' here.');
    open_(found[0]);
    if (found.length > 1) say('list-msg', found.length + ' reports have the number ' + code + '. This is the newest: search for it to see them all.');
  }

  async function open_(r) {
    current = r;
    say('list-msg');
    draw();
    $('pick').hidden = true;
    $('open').hidden = false;
    $('r-code').textContent = r.code;
    var facts = $('r-facts');
    facts.textContent = '';
    [['Sent', when(r.created_at)], ['App', app(r) + ' ' + r.version], ['Device', r.device]].forEach(function (f) { add(facts, 'dt', f[0]); add(facts, 'dd', f[1]); });
    $('r-words').textContent = r.message || 'Nothing: they sent it without a message.';
    $('r-note').value = noteWas = r.note;
    $('r-saved').textContent = '';
    $('r-find').value = '';
    $('r-trouble').checked = false;
    drawDone();
    var mine = turn, here = function () { return mine === turn && !!current && current.id === r.id; };
    if (details[r.id] == null) {
      $('r-log').textContent = '';
      $('r-lines').textContent = 'Fetching it…';
      try {
        var rows = await data('problem_reports?select=details&id=eq.' + r.id);
        if (mine !== turn) return;
        if (!rows.length) throw new Problem('That report has been cleared away to make room for newer ones.');
        details[r.id] = rows[0].details;
      } catch (e) {
        if (mine !== turn) return;
        if (here()) $('r-lines').textContent = e.message;
        if (e.status === 401) askToSignIn(e.message);
        return;
      }
    }
    if (here()) drawLog();
  }

  function drawDone() {
    $('r-done').textContent = current.done_at ? 'Put back' : 'Mark as sorted';
    $('r-done').className = current.done_at ? 'soft' : 'main';
  }

  function drawLog() {
    var text = current && details[current.id];
    if (text == null) return;
    var find = $('r-find').value.trim().toLowerCase(), bad = $('r-trouble').checked;
    var lines = text.replace(/\n+$/, '').split('\n');
    var shown = lines.filter(function (l) { return (!find || l.toLowerCase().indexOf(find) >= 0) && (!bad || TROUBLE.test(l)); });
    var all = document.createDocumentFragment();
    shown.forEach(function (l) { add(all, 'span', l + '\n', TROUBLE.test(l) ? 'bad' : ''); });
    $('r-log').replaceChildren(all);
    $('r-lines').textContent = shown.length === lines.length ? lines.length + ' lines, oldest first' : shown.length + ' of ' + lines.length + ' lines';
  }

  // Saves a change. Whether that report is still the open one: another may have been chosen since.
  async function change(r, what) {
    var mine = turn;
    var rows = await data('problem_reports?id=eq.' + r.id + '&select=done_at,note', 'PATCH', what);
    if (mine !== turn) return false;
    if (!rows.length) throw new Problem('That report has been cleared away to make room for newer ones.');
    saves++;
    // The list may have been fetched again meanwhile, with a new copy of this report in it.
    [r].concat(reports.filter(function (x) { return x.id === r.id; })).forEach(function (x) { x.done_at = rows[0].done_at; x.note = rows[0].note; });
    var open = !!current && current.id === r.id;
    if (open) noteWas = rows[0].note;
    draw();
    return open;
  }

  // ---------------------------------------------------------------- Buttons

  $('signin-form').onsubmit = async function (e) {
    e.preventDefault();
    say('signin-msg');
    $('signin-go').disabled = true;
    try {
      var j = await auth('token?grant_type=password', { email: $('email').value.trim(), password: $('password').value });
      store(j, { email: '', keep: $('keep').checked, since: Date.now() });
      $('password').value = '';
      await start();
    } catch (x) {
      say('signin-msg', /invalid login/i.test(x.message) ? 'That email and password don\'t match.' : x.status === 429 ? 'Too many tries just now. Wait a few minutes, then try again.' : x.message);
    } finally { $('signin-go').disabled = false; }
  };
  $('signout').onclick = async function () {
    var s = stored();
    forget();
    askToSignIn();
    if (s) try { await auth('logout?scope=local', {}, s.access); } catch (e) {}
  };
  $('refresh').onclick = load;
  $('search').oninput = draw;
  document.querySelectorAll('[data-show]').forEach(function (b) { b.onclick = function () { showing = b.dataset.show; draw(); }; });
  $('r-find').oninput = drawLog;
  $('r-trouble').onchange = drawLog;
  $('r-end').onclick = function () { $('r-log').scrollTop = $('r-log').scrollHeight; };
  $('r-copy').onclick = async function () {
    var r = current;
    if (!r || details[r.id] == null) return;
    try {
      await navigator.clipboard.writeText('Report ' + r.code + ', ' + app(r) + ' ' + r.version + ', ' + r.device + ', ' + when(r.created_at) + '\n' + (r.message || 'No message') + '\n\n' + details[r.id]);
      $('r-copy').textContent = 'Copied';
    } catch (e) { $('r-copy').textContent = 'Couldn\'t copy'; }
    setTimeout(function () { $('r-copy').textContent = 'Copy'; }, 2000);
  };
  $('r-done').onclick = async function () {
    var r = current, mine = turn;
    $('r-done').disabled = true;
    try {
      if (await change(r, { done_at: r.done_at ? null : new Date().toISOString(), note: $('r-note').value.trim() })) drawDone();
    } catch (e) { if (mine === turn) trouble('list-msg', e); } finally { $('r-done').disabled = false; }
  };
  $('r-save').onclick = async function () {
    var r = current, mine = turn;
    $('r-save').disabled = true;
    $('r-saved').textContent = '';
    try {
      if (await change(r, { note: $('r-note').value.trim() })) $('r-saved').textContent = 'Saved';
    } catch (e) {
      if (mine !== turn) return;
      if (e.status === 401) askToSignIn(e.message);
      else say('list-msg', 'The note on ' + r.code + ' wasn\'t saved. ' + e.message);
    } finally { $('r-save').disabled = false; }
  };
  window.addEventListener('hashchange', openFromAddress);
  window.addEventListener('storage', function (e) {
    // Signed out in My account: this tab may hold a sign-in of its own, which goes too.
    if (e.key === 'doodcom-signed-out') { forget(); try { sessionStorage.removeItem('doodcom-main'); } catch (x) {} }
    check();
  });
  window.addEventListener('pageshow', check);
  setInterval(check, 30000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) check();
    if (!document.hidden && !$('reports').hidden && Date.now() - loadedAt > 60000) load();
  });

  start();
})();
