/* Branch page: the branch's own login, records and settings.
 *
 * The branch has two staff logins, each with its own password. Staff log in with their name and their
 * password: the app tries both logins to find whose password it is. Only the general manager sets the
 * passwords (main app, Settings → Branch); staff never see "Staff 1" or "Staff 2". The branch adds,
 * edits and deletes its own entries, sets its name, cash at the start and usual selling price, and
 * sees only its own numbers, never the farm's records. The general manager sees the same numbers, read-only, in the main app.
 * Needs the online database (Firebase).
 */
(function () {
  'use strict';

  const B = window.BranchCore;
  const { num, fmt, esc, showDate, todayISO, STAFF } = B;
  const CONFIG = window.FIREBASE_CONFIG || null;
  // Firebase needs passwords of at least 6 characters, so a fixed ending is added behind the scenes (as in the main app).
  const PW_SUFFIX = '#poultry';
  // Remembered on this phone so the login page can show the branch name before anyone logs in.
  const CACHE_KEY = 'poultry.branch.names';
  // The name typed at login, remembered on this phone.
  const USER_KEY = 'poultry.branch.user';

  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  let online = null;
  let entries = [];
  // branchInfo/info: price and staff names, set by the general manager. branchInfo/settings: set by the branch.
  let farmInfo = { farmPrice: 0, currency: 'GH₵', eggsPerCrate: 30, name: '', staff1: '', staff2: '' };
  let branchSettings = { name: '', openingCash: 0, sellPrice: 0 };
  let listeners = [];
  let syncState = 'connecting';
  let staffKey = null;
  let userName = '';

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

  function branchName() {
    return info().name || loadJSON(CACHE_KEY, {}).branch || 'Branch';
  }

  // The name the person typed when logging in; never "Staff 1" or "Staff 2".
  function staffName() {
    return userName || 'Branch staff';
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
    const pay = e.target.closest('[data-pay]');
    if (pay) {
      recordPayment(pay.dataset.pay, num(pay.dataset.owes));
      return;
    }
    const row = e.target.closest('[data-entry]');
    if (row) editEntry(row.dataset.entry);
  });

  // ---------- Screens ----------

  function renderNames() {
    const name = branchName();
    $('#branchTitle').textContent = name;
    $('#loginTitle').textContent = name;
    document.title = name + ' · Poultry Tracker';
    if (staffKey) $('#whoAmI').textContent = staffName();
  }

  function render() {
    const details = info();
    const rows = B.compute(entries, details);
    renderNames();
    $('#dashboard').innerHTML = B.dashboardHTML(rows, details);
    $('#entriesTable').innerHTML = B.entriesHTML(rows, details, { editable: true });
    $('#summaryTable').innerHTML = B.summaryHTML(rows, details) || '<p class="empty">No entries yet.</p>';
    $('#customersTable').innerHTML = B.customersHTML(rows, details, { payButtons: true });
    $('#customerNames').innerHTML = B.customers(rows).map(c => '<option value="' + esc(c.name) + '">').join('');
    const recent = rows.slice(-5).reverse();
    $('#recentList').innerHTML = recent.length ? recent.map(r => {
      const bits = [];
      if (num(r.cratesTaken)) bits.push(fmt(num(r.cratesTaken)) + ' crates taken');
      if (num(r.cratesSold)) bits.push(fmt(num(r.cratesSold)) + ' sold' + (r.customer ? ' to ' + r.customer : '') + (r.credit > 0 ? ' (owes ' + money(r.credit) + ')' : ''));
      if (num(r.customerPaid)) bits.push(r.fromCustomer + ' paid ' + money(num(r.customerPaid)));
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
    showPayFields();
    updatePreview();
  }

  // A customer paying later: open a new entry with their name and what they owe filled in.
  function recordPayment(name, owes) {
    resetForm();
    form.elements.fromCustomer.value = name;
    form.elements.customerPaid.value = owes || '';
    $('#formTitle').textContent = 'Payment from ' + name;
    showPayFields();
    updatePreview();
    go('add');
    form.elements.customerPaid.focus();
  }

  // "Amount received now" only matters for a part-paid sale.
  function showPayFields() {
    $('#receivedBox').hidden = form.elements.payStatus.value !== 'part';
  }

  function editEntry(id) {
    const e = entries.find(x => x.id === id);
    if (!e) return;
    form.reset();
    Array.from(form.elements).forEach(el => {
      if (el.type === 'radio') el.checked = el.value === (e[el.name] || 'paid');
      else if (el.name && el.name in e) el.value = e[el.name] === 0 ? '' : e[el.name];
    });
    showPayFields();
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
    e.customer = form.elements.customer.value.trim();
    e.payStatus = e.customer ? form.elements.payStatus.value : 'paid';
    if (e.payStatus !== 'part') e.received = 0;
    e.fromCustomer = form.elements.fromCustomer.value.trim();
    e.note = form.elements.note.value.trim();
    e.by = existing && existing.by ? existing.by : staffName();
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
      '<div class="' + (r.cash < 0 ? 'warn' : '') + '">Cash in hand<b>' + esc(money(r.cash)) + '</b></div>' +
      '<div class="' + (r.customersOwe > 0 ? 'warn' : '') + '">Customers owe<b>' + esc(money(r.customersOwe)) + '</b></div>';
  }

  form.addEventListener('input', updatePreview);
  form.addEventListener('change', e => { if (e.target.name === 'payStatus') { showPayFields(); updatePreview(); } });

  form.addEventListener('submit', e => {
    e.preventDefault();
    const entry = readForm();
    const empty = B.NUMBER_FIELDS.every(k => k === 'farmPrice' || k === 'sellPrice' || !entry[k]);
    if (empty && !entry.note) {
      toast('Enter crates taken or sold, a payment, money added or an expense');
      return;
    }
    if (form.elements.payStatus.value !== 'paid' && num(entry.cratesSold) && !entry.customer) {
      toast('Type who you sold to, so you know who owes');
      form.elements.customer.focus();
      return;
    }
    if (entry.customerPaid && !entry.fromCustomer) {
      toast('Type the name of the customer who paid');
      form.elements.fromCustomer.focus();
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
    settingsForm.elements.openingCash.value = num(s.openingCash) || '';
    settingsForm.elements.sellPrice.value = num(s.sellPrice) || '';
  }

  settingsForm.addEventListener('submit', e => {
    e.preventDefault();
    const f = settingsForm.elements;
    const next = {
      name: f.name.value.trim(),
      openingCash: num(f.openingCash.value),
      sellPrice: num(f.sellPrice.value),
    };
    branchSettings = next;
    rememberNames();
    online.db.collection('branchInfo').doc('settings').set(next, { merge: true }).catch(err => toast('Could not save: ' + err.message));
    render();
    toast('Settings saved');
  });

  function rememberNames() {
    save(CACHE_KEY, { branch: branchName() });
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
    f.elements.name.value = loadJSON(USER_KEY, {}).name || '';
  }

  function startSession(key, name) {
    staffKey = key;
    const remembered = loadJSON(USER_KEY, {});
    userName = name || (remembered.key === key && remembered.name) || '';
    save(USER_KEY, { key, name: userName });
    document.body.className = '';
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
    // Each member of staff has a different password, so trying both logins finds whose it is.
    let lastErr = null;
    try {
      for (const key of Object.keys(STAFF)) {
        try {
          await online.auth.signInWithEmailAndPassword(STAFF[key].email, password + PW_SUFFIX);
          startSession(key, name);
          // So the general manager sees whose login is whose when setting passwords.
          online.db.collection('branchInfo').doc('settings').set({ [key + 'Name']: name }, { merge: true }).catch(() => {});
          return;
        } catch (err) {
          lastErr = err;
          if (err.code === 'auth/network-request-failed' || err.code === 'auth/too-many-requests') break;
        }
      }
      const msg = {
        'auth/network-request-failed': 'No internet connection. Connect to log in.',
        'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
      }[lastErr && lastErr.code] || 'Wrong password. Contact the general manager if you have forgotten it.';
      $('#loginError').textContent = msg;
    } finally {
      button.disabled = false;
    }
  });

  $('#logoutBtn').addEventListener('click', () => {
    stopListeners();
    entries = [];
    staffKey = null;
    userName = '';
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
      if (doc.exists) branchSettings = Object.assign({ name: '', openingCash: 0, sellPrice: 0 }, doc.data());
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
    // Its own app name, so the branch login and saved data on this phone are kept apart from the
    // farm app's (both pages are on the same website and would otherwise share one login).
    const app = firebase.initializeApp(CONFIG, 'branch');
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
