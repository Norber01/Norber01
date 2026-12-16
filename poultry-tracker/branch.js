/* Branch page: the branch's own login, records and settings.
 *
 * The branch has two staff logins (Staff 1 and Staff 2), each with its own password. The general
 * manager creates them in the main app's Settings → Branch; each person can then change their own
 * password here. The branch adds, edits and deletes its own entries, sets its name, staff names,
 * cash at the start and usual selling price, and sees only its own numbers, never the farm's
 * records. The general manager sees the same numbers, read-only, in the main app.
 * Needs the online database (Firebase).
 */
(function () {
  'use strict';

  const B = window.BranchCore;
  const { num, fmt, esc, showDate, todayISO, STAFF } = B;
  const CONFIG = window.FIREBASE_CONFIG || null;
  // Firebase needs passwords of at least 6 characters, so a fixed ending is added behind the scenes (as in the main app).
  const PW_SUFFIX = '#poultry';
  // Remembered on this phone so the login page can show the names before anyone logs in.
  const CACHE_KEY = 'poultry.branch.names';
  const LAST_STAFF_KEY = 'poultry.branch.lastStaff';

  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  let online = null;
  let entries = [];
  // branchInfo/info: set by the general manager. branchInfo/settings: set by the branch.
  let farmInfo = { farmPrice: 0, currency: 'GH₵', eggsPerCrate: 30, name: '' };
  let branchSettings = { name: '', staff1: '', staff2: '', openingCash: 0, sellPrice: 0 };
  let listeners = [];
  let syncState = 'connecting';
  let staffKey = null;

  function loadJSON(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function info() {
    return Object.assign({}, farmInfo, branchSettings, { name: branchSettings.name || farmInfo.name || '' });
  }

  function money(n) {
    return B.moneyFn(info())(n);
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

  function names() {
    const cached = loadJSON(CACHE_KEY, {});
    return {
      branch: info().name || cached.branch || 'Branch',
      staff1: branchSettings.staff1 || cached.staff1 || STAFF.staff1.label,
      staff2: branchSettings.staff2 || cached.staff2 || STAFF.staff2.label,
    };
  }

  function staffName(key) {
    return names()[key] || '';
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
      if (btn.dataset.goto === 'settings') fillSettings();
      go(btn.dataset.goto);
      return;
    }
    const row = e.target.closest('[data-entry]');
    if (row) editEntry(row.dataset.entry);
  });

  // ---------- Screens ----------

  function renderNames() {
    const n = names();
    $('#branchTitle').textContent = n.branch;
    $('#loginTitle').textContent = n.branch;
    $('#staff1Label').textContent = n.staff1;
    $('#staff2Label').textContent = n.staff2;
    document.title = n.branch + ' · Poultry Tracker';
    if (staffKey) {
      const label = STAFF[staffKey].label;
      $('#whoAmI').textContent = staffName(staffKey) === label ? label : staffName(staffKey) + ' · ' + label;
    }
  }

  function render() {
    const details = info();
    const rows = B.compute(entries, details);
    renderNames();
    $('#dashboard').innerHTML = B.dashboardHTML(rows, details);
    $('#entriesTable').innerHTML = B.entriesHTML(rows, details, { editable: true });
    $('#summaryTable').innerHTML = B.summaryHTML(rows, details) || '<p class="empty">No entries yet.</p>';
    const recent = rows.slice(-5).reverse();
    $('#recentList').innerHTML = recent.length ? recent.map(r => {
      const bits = [];
      if (num(r.cratesTaken)) bits.push(fmt(num(r.cratesTaken)) + ' crates taken');
      if (num(r.cratesSold)) bits.push(fmt(num(r.cratesSold)) + ' sold');
      if (num(r.paid)) bits.push(money(num(r.paid)) + ' paid');
      if (num(r.added)) bits.push(money(num(r.added)) + ' added');
      if (num(r.expenseAmt)) bits.push(money(num(r.expenseAmt)) + ' expenses');
      return '<div class="recent-item" data-entry="' + esc(r.id) + '"><div><div class="d">' + esc(showDate(r.date)) + '</div>' +
        '<div class="m">' + esc(bits.join(' · ') || r.note || '') + '</div></div>' +
        '<div class="r">' + esc(money(r.sales)) + '<div class="m">stock ' + esc(fmt(r.stock)) + '</div></div></div>';
    }).join('') : '<p class="empty">No entries yet. Tap ＋ Add to record crates taken or sold.</p>';
    $('#farmPriceNote').textContent = num(farmInfo.farmPrice)
      ? 'The farm charges ' + money(num(farmInfo.farmPrice)) + ' per crate (set by the general manager).'
      : '';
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
    return B.compute(entries, info()).slice(-1)[0];
  }

  function resetForm() {
    form.reset();
    form.elements.id.value = '';
    form.elements.date.value = todayISO();
    const last = lastEntry();
    form.elements.farmPrice.value = num(farmInfo.farmPrice) || (last && num(last.farmPrice)) || '';
    form.elements.sellPrice.value = num(branchSettings.sellPrice) || (last && num(last.sellPrice)) || '';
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
    e.by = existing && existing.by ? existing.by : staffName(staffKey);
    e.created = existing ? existing.created : Date.now();
    e.updated = Date.now();
    return e;
  }

  function updatePreview() {
    const draft = readForm();
    const rows = B.compute(entries.filter(x => x.id !== draft.id).concat([draft]), info());
    const r = rows.find(x => x.id === draft.id);
    $('#formPreview').innerHTML =
      '<div>Cost of crates taken<b>' + esc(money(r.cost)) + '</b></div>' +
      '<div>Sales<b>' + esc(money(r.sales)) + '</b></div>' +
      '<div class="' + (r.profit < 0 ? 'warn' : '') + '">Profit<b>' + esc(money(r.profit)) + '</b></div>' +
      '<div class="' + (r.stock < 0 ? 'warn' : '') + '">Crates in stock<b>' + esc(fmt(r.stock)) + '</b></div>' +
      '<div class="' + (r.owed > 0 ? 'warn' : '') + '">Owed to farm<b>' + esc(money(r.owed)) + '</b></div>' +
      '<div class="' + (r.cash < 0 ? 'warn' : '') + '">Cash in hand<b>' + esc(money(r.cash)) + '</b></div>';
  }

  form.addEventListener('input', updatePreview);

  form.addEventListener('submit', e => {
    e.preventDefault();
    const entry = readForm();
    const empty = B.NUMBER_FIELDS.every(k => k === 'farmPrice' || k === 'sellPrice' || !entry[k]);
    if (empty && !entry.note) {
      toast('Enter crates taken or sold, a payment, money added or an expense');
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

  // ---------- Settings ----------

  const settingsForm = $('#settingsForm');

  function fillSettings(fromLiveUpdate) {
    if (fromLiveUpdate && settingsForm.contains(document.activeElement)) return;
    const s = branchSettings;
    settingsForm.elements.name.value = s.name || farmInfo.name || '';
    settingsForm.elements.staff1.value = s.staff1 || '';
    settingsForm.elements.staff2.value = s.staff2 || '';
    settingsForm.elements.openingCash.value = num(s.openingCash) || '';
    settingsForm.elements.sellPrice.value = num(s.sellPrice) || '';
    $('#passwordLegend').textContent = 'Change my password (' + staffName(staffKey || 'staff1') + ')';
  }

  settingsForm.addEventListener('submit', e => {
    e.preventDefault();
    const f = settingsForm.elements;
    const next = {
      name: f.name.value.trim(),
      staff1: f.staff1.value.trim(),
      staff2: f.staff2.value.trim(),
      openingCash: num(f.openingCash.value),
      sellPrice: num(f.sellPrice.value),
    };
    branchSettings = next;
    rememberNames();
    online.db.collection('branchInfo').doc('settings').set(next).catch(err => toast('Could not save: ' + err.message));
    render();
    toast('Settings saved');
  });

  $('#passwordForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    const user = online.auth.currentUser;
    const button = f.querySelector('button[type=submit]');
    button.disabled = true;
    try {
      const cred = firebase.auth.EmailAuthProvider.credential(user.email, f.elements.current.value.trim() + PW_SUFFIX);
      await user.reauthenticateWithCredential(cred);
      await user.updatePassword(f.elements.password.value.trim() + PW_SUFFIX);
      f.reset();
      toast('Password changed');
    } catch (err) {
      toast(/password|credential/i.test(err.code || '') ? 'The current password is wrong' : 'Could not change the password: ' + err.message);
    } finally {
      button.disabled = false;
    }
  });

  function rememberNames() {
    const n = names();
    save(CACHE_KEY, { branch: n.branch, staff1: n.staff1, staff2: n.staff2 });
  }

  // ---------- Login ----------

  function staffForEmail(email) {
    return Object.keys(STAFF).find(k => STAFF[k].email === email) || null;
  }

  function showLogin(message) {
    document.body.className = 'logged-out';
    renderNames();
    $('#loginError').textContent = message || '';
    const f = $('#loginForm');
    f.elements.password.value = '';
    const last = loadJSON(LAST_STAFF_KEY, null);
    const radio = last && f.querySelector('input[value="' + last + '"]');
    if (radio) radio.checked = true;
  }

  function startSession(key) {
    staffKey = key;
    document.body.className = '';
    save(LAST_STAFF_KEY, key);
    startListeners();
    resetForm();
    render();
    go('home');
  }

  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    const key = f.elements.staff.value;
    const password = f.elements.password.value.trim();
    const button = f.querySelector('button[type=submit]');
    if (!online) {
      $('#loginError').textContent = CONFIG ? 'Still connecting… try again in a moment.' : 'The branch page needs the online database.';
      return;
    }
    button.disabled = true;
    try {
      await online.auth.signInWithEmailAndPassword(STAFF[key].email, password + PW_SUFFIX);
      startSession(key);
    } catch (err) {
      const msg = {
        'auth/network-request-failed': 'No internet connection. Connect to log in.',
        'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
      }[err.code] || 'Wrong password for ' + staffName(key) + '. Ask the general manager if you have no password yet.';
      $('#loginError').textContent = msg;
    } finally {
      button.disabled = false;
    }
  });

  $('#logoutBtn').addEventListener('click', () => {
    stopListeners();
    entries = [];
    staffKey = null;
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
      if (doc.exists) farmInfo = Object.assign({}, farmInfo, doc.data());
      rememberNames();
      render();
      if (!form.elements.id.value && !form.elements.farmPrice.value && num(farmInfo.farmPrice)) {
        form.elements.farmPrice.value = num(farmInfo.farmPrice);
      }
    }, onError));
    listeners.push(db.collection('branchInfo').doc('settings').onSnapshot(doc => {
      if (doc.exists) branchSettings = Object.assign({ name: '', staff1: '', staff2: '', openingCash: 0, sellPrice: 0 }, doc.data());
      rememberNames();
      fillSettings(true);
      render();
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

  showLogin();
  if (!CONFIG) {
    $('#loginError').textContent = 'The branch page needs the online database.';
  } else {
    initOnline().then(() => {
      const user = online.auth.currentUser;
      const key = user && staffForEmail(user.email);
      if (key) startSession(key);
      // An old single branch login: sign it out so the person picks their own login.
      else if (user) online.auth.signOut().catch(() => {});
    }).catch(err => {
      console.error(err);
      $('#loginError').textContent = 'Could not connect to the online database: ' + err.message;
    });
  }

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
