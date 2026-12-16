/* Branch page: the branch's own login and records.
 *
 * The branch logs in with one shared password (set by the general manager in the main app's
 * Settings → Branch). It can add, edit and delete its own entries and sees only its own numbers,
 * never the farm's records. The general manager sees the same numbers, read-only, in the main app.
 * Needs the online database (Firebase).
 */
(function () {
  'use strict';

  const B = window.BranchCore;
  const { num, fmt, esc, showDate, todayISO } = B;
  const CONFIG = window.FIREBASE_CONFIG || null;
  const BRANCH_EMAIL = 'branch@poultry-tracker.app';
  // Firebase needs passwords of at least 6 characters, so a fixed ending is added behind the scenes (as in the main app).
  const PW_SUFFIX = '#poultry';
  const NAME_KEY = 'poultry.branch.name';
  // The branch name, remembered so the login page can show it before anyone logs in.
  const TITLE_KEY = 'poultry.branch.title';

  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  let online = null;
  let entries = [];
  let info = { name: '', currency: 'GH₵', eggsPerCrate: 30, farmPrice: 0 };
  let listeners = [];
  let syncState = 'connecting';
  let userName = '';

  function load(key) {
    try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* private mode */ }
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function money(n) {
    return B.moneyFn(info)(n);
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.onload = resolve;
      el.onerror = () => reject(new Error('Could not load ' + src));
      document.head.appendChild(el);
    });
  }

  function branchName() {
    return info.name || load(TITLE_KEY) || 'Branch';
  }

  // ---------- Navigation ----------

  function go(view) {
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
    $$('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.goto === view));
    window.scrollTo(0, 0);
  }

  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-goto]');
    if (btn) {
      if (btn.dataset.goto === 'add') resetForm();
      go(btn.dataset.goto);
      return;
    }
    const row = e.target.closest('[data-entry]');
    if (row) editEntry(row.dataset.entry);
  });

  // ---------- Screens ----------

  function render() {
    const rows = B.compute(entries, info);
    $('#branchTitle').textContent = branchName();
    $('#loginTitle').textContent = branchName();
    document.title = branchName() + ' · Poultry Tracker';
    $('#dashboard').innerHTML = B.dashboardHTML(rows, info);
    $('#entriesTable').innerHTML = B.entriesHTML(rows, info, { editable: true });
    $('#summaryTable').innerHTML = B.summaryHTML(rows, info) || '<p class="empty">No entries yet.</p>';
    const recent = rows.slice(-5).reverse();
    $('#recentList').innerHTML = recent.length ? recent.map(r => {
      const bits = [];
      if (num(r.cratesTaken)) bits.push(fmt(num(r.cratesTaken)) + ' crates taken');
      if (num(r.cratesSold)) bits.push(fmt(num(r.cratesSold)) + ' sold');
      if (num(r.paid)) bits.push(money(num(r.paid)) + ' paid');
      if (num(r.expenseAmt)) bits.push(money(num(r.expenseAmt)) + ' expenses');
      return '<div class="recent-item" data-entry="' + esc(r.id) + '"><div><div class="d">' + esc(showDate(r.date)) + '</div>' +
        '<div class="m">' + esc(bits.join(' · ') || r.note || '') + '</div></div>' +
        '<div class="r">' + esc(money(r.sales)) + '<div class="m">stock ' + esc(fmt(r.stock)) + '</div></div></div>';
    }).join('') : '<p class="empty">No entries yet. Tap ＋ Add to record crates taken or sold.</p>';
    updateSyncStatus();
  }

  function updateSyncStatus() {
    const text = { connecting: 'Connecting…', saving: 'Saving…', offline: 'Offline – changes will send when back online', live: 'Live' };
    const el = $('#syncStatus');
    el.textContent = text[syncState];
    el.className = 'sync ' + syncState;
  }

  // ---------- Add / edit ----------

  const form = $('#entryForm');

  function lastEntry() {
    return B.compute(entries, info).slice(-1)[0];
  }

  function resetForm() {
    form.reset();
    form.elements.id.value = '';
    form.elements.date.value = todayISO();
    const last = lastEntry();
    form.elements.farmPrice.value = num(info.farmPrice) || (last && num(last.farmPrice)) || '';
    form.elements.sellPrice.value = (last && num(last.sellPrice)) || '';
    $('#formTitle').textContent = 'Add an entry';
    $('#deleteEntry').hidden = true;
    updatePreview();
  }

  function editEntry(id) {
    const e = entries.find(x => x.id === id);
    if (!e) return;
    form.reset();
    Array.from(form.elements).forEach(el => {
      if (el.name && el.name in e) el.value = e[el.name] === 0 ? '' : e[el.name];
    });
    form.elements.id.value = e.id;
    $('#formTitle').textContent = 'Edit ' + showDate(e.date);
    $('#deleteEntry').hidden = false;
    updatePreview();
    go('add');
  }

  function readForm() {
    const id = form.elements.id.value || uid();
    const existing = entries.find(x => x.id === id);
    const e = { id, date: form.elements.date.value || todayISO() };
    B.NUMBER_FIELDS.forEach(k => { e[k] = num(form.elements[k].value); });
    e.expenseDesc = form.elements.expenseDesc.value.trim();
    e.note = form.elements.note.value.trim();
    e.by = existing && existing.by ? existing.by : userName;
    e.created = existing ? existing.created : Date.now();
    e.updated = Date.now();
    return e;
  }

  function updatePreview() {
    const draft = readForm();
    const rows = B.compute(entries.filter(x => x.id !== draft.id).concat([draft]), info);
    const r = rows.find(x => x.id === draft.id);
    $('#formPreview').innerHTML =
      '<div>Cost of crates taken<b>' + esc(money(r.cost)) + '</b></div>' +
      '<div>Sales<b>' + esc(money(r.sales)) + '</b></div>' +
      '<div class="' + (r.profit < 0 ? 'warn' : '') + '">Profit<b>' + esc(money(r.profit)) + '</b></div>' +
      '<div class="' + (r.stock < 0 ? 'warn' : '') + '">Crates in stock<b>' + esc(fmt(r.stock)) + '</b></div>' +
      '<div class="' + (r.owed > 0 ? 'warn' : '') + '">Owed to farm<b>' + esc(money(r.owed)) + '</b></div>';
  }

  form.addEventListener('input', updatePreview);

  form.addEventListener('submit', e => {
    e.preventDefault();
    const entry = readForm();
    const empty = B.NUMBER_FIELDS.every(k => k === 'farmPrice' || k === 'sellPrice' || !entry[k]);
    if (empty && !entry.note) {
      toast('Enter crates taken, crates sold, a payment or an expense');
      return;
    }
    const data = Object.assign({}, entry);
    delete data.id;
    online.db.collection('branch').doc(entry.id).set(data).catch(err => toast('Could not save: ' + err.message));
    toast('Saved');
    go('records');
  });

  $('#deleteEntry').addEventListener('click', () => {
    const id = form.elements.id.value;
    if (!id || !confirm('Delete this entry?')) return;
    online.db.collection('branch').doc(id).delete().catch(err => toast('Could not delete: ' + err.message));
    toast('Deleted');
    go('records');
  });

  // ---------- Login ----------

  function showLogin(message) {
    document.body.className = 'logged-out';
    $('#loginError').textContent = message || '';
    $('#loginForm').elements.password.value = '';
    $('#loginForm').elements.name.value = load(NAME_KEY);
  }

  function startSession() {
    document.body.className = '';
    userName = load(NAME_KEY);
    $('#whoAmI').textContent = (userName ? userName + ' · ' : '') + 'Branch';
    startListeners();
    resetForm();
    render();
    go('home');
  }

  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    const name = f.elements.name.value.trim();
    const password = f.elements.password.value.trim();
    const button = f.querySelector('button[type=submit]');
    if (!online) {
      $('#loginError').textContent = CONFIG ? 'Still connecting… try again in a moment.' : 'The branch page needs the online database.';
      return;
    }
    button.disabled = true;
    try {
      await online.auth.signInWithEmailAndPassword(BRANCH_EMAIL, password + PW_SUFFIX);
      save(NAME_KEY, name);
      startSession();
    } catch (err) {
      const msg = {
        'auth/network-request-failed': 'No internet connection. Connect to log in.',
        'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
      }[err.code] || 'Wrong password. Ask the general manager for the branch password.';
      $('#loginError').textContent = msg;
    } finally {
      button.disabled = false;
    }
  });

  $('#logoutBtn').addEventListener('click', () => {
    stopListeners();
    entries = [];
    online.auth.signOut().catch(() => {});
    showLogin();
  });

  // ---------- Online database ----------

  function startListeners() {
    stopListeners();
    const db = online.db;
    listeners.push(db.collection('branch').onSnapshot({ includeMetadataChanges: true }, snap => {
      entries = [];
      snap.forEach(d => entries.push(Object.assign({}, d.data(), { id: d.id })));
      syncState = snap.metadata.hasPendingWrites ? 'saving' : snap.metadata.fromCache ? 'offline' : 'live';
      render();
    }, onError));
    listeners.push(db.collection('branchInfo').doc('info').onSnapshot(doc => {
      if (doc.exists) info = Object.assign({}, info, doc.data());
      if (info.name) save(TITLE_KEY, info.name);
      render();
      if (!form.elements.id.value && !form.elements.farmPrice.value && num(info.farmPrice)) {
        form.elements.farmPrice.value = num(info.farmPrice);
      }
    }, onError));
  }

  function stopListeners() {
    listeners.forEach(off => off());
    listeners = [];
    syncState = 'connecting';
  }

  function onError(err) {
    console.error(err);
    if (err.code === 'permission-denied') {
      toast('The database rules need updating. Ask the general manager.');
    }
  }

  async function initOnline() {
    await loadScript('vendor/firebase-app-compat.js?v=10.12.2');
    await Promise.all([
      loadScript('vendor/firebase-auth-compat.js?v=10.12.2'),
      loadScript('vendor/firebase-firestore-compat.js?v=10.12.2'),
    ]);
    const app = firebase.initializeApp(CONFIG);
    const auth = app.auth();
    const db = app.firestore();
    const emu = window.FIREBASE_EMULATOR;
    if (emu) {
      auth.useEmulator('http://' + emu.auth, { disableWarnings: true });
      db.useEmulator(emu.firestoreHost, emu.firestorePort);
    }
    // The branch phone stays logged in until someone taps Log out.
    await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
    try {
      await db.enablePersistence({ synchronizeTabs: true });
    } catch (e) { /* not supported in this browser: works while online only */ }
    await new Promise(resolve => { const off = auth.onAuthStateChanged(() => { off(); resolve(); }); });
    online = { app, auth, db };
  }

  // ---------- Start ----------

  $('#loginTitle').textContent = branchName();
  showLogin();
  if (!CONFIG) {
    $('#loginError').textContent = 'The branch page needs the online database.';
  } else {
    initOnline().then(() => {
      const user = online.auth.currentUser;
      if (user && user.email === BRANCH_EMAIL) startSession();
    }).catch(err => {
      console.error(err);
      $('#loginError').textContent = 'Could not connect to the online database: ' + err.message;
    });
  }

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
