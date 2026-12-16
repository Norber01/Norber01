/* Branch (egg seller) calculations and screens, shared by the branch's own page (branch.html)
 * and the general manager's read-only Branch view in the main app.
 *
 * Each entry is one day at the branch:
 *   cratesTaken × farmPrice  = what the branch owes the farm for the crates it took
 *   cratesSold  × sellPrice  = the branch's sales
 *   paid                     = money the branch paid the farm
 *   added                    = the branch's own money put into its cash
 *   cracked                  = eggs broken at the branch
 *   expenseAmt               = the branch's own costs (transport and so on)
 *   customer, payStatus      = who a sale was to, and whether they paid in full ('paid', the default),
 *                              nothing yet ('unpaid') or part ('part', with `received` = amount paid now)
 *   fromCustomer, customerPaid = a customer paying later for eggs they took on credit
 *
 * Worked out from the entries:
 *   Crates in stock = crates taken − crates sold − cracked eggs ÷ eggs per crate
 *   Owed to farm    = crates taken × farm price − money paid
 *   Profit          = sales − cost of the crates sold or cracked (at the average farm price) − expenses
 *   Customers owe   = sales not yet paid for − later payments from customers
 *   Cash in hand    = cash at the start + money added + money received for sales (now or later)
 *                     − money paid to the farm − expenses
 */
(function () {
  'use strict';

  const NUMBER_FIELDS = ['cratesTaken', 'farmPrice', 'cratesSold', 'sellPrice', 'cracked', 'paid', 'added', 'expenseAmt', 'received', 'customerPaid'];
  const PAY_LABELS = { paid: 'Paid in full', unpaid: 'Not paid yet', part: 'Part paid' };

  function num(v) {
    if (v === null || v === undefined || v === '') return 0;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? n : 0;
  }

  function round(n, dp) {
    const f = Math.pow(10, dp);
    return Math.round(n * f) / f;
  }

  function fmt(n, dp) {
    if (dp === undefined) dp = 2;
    return round(n, dp).toLocaleString(undefined, { maximumFractionDigits: dp });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function showDate(iso) {
    const [y, m, d] = String(iso).split('-');
    return Number(d) + '/' + m + '/' + String(y).slice(2);
  }

  function monthKey(iso) {
    return String(iso).slice(0, 7);
  }

  function monthName(key) {
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  function todayISO() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function sorted(list) {
    return list.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.created || 0) - (b.created || 0)));
  }

  // Money received at the time of a sale. Sales without a customer, and older entries, count as paid in full.
  function receivedAtSale(e, sales) {
    if (e.payStatus === 'unpaid') return 0;
    if (e.payStatus === 'part') return Math.min(num(e.received), sales);
    return sales;
  }

  // The same customer typed as "Ama", "ama " or "AMA" is one customer.
  function customerKey(name) {
    return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  // Entries in date order with the running columns filled in.
  function compute(entries, info) {
    const epc = num(info && info.eggsPerCrate) || 30;
    let stock = 0;
    let owed = 0;
    let cash = num(info && info.openingCash);
    let takenSoFar = 0;
    let costSoFar = 0;
    let customersOwe = 0;
    return sorted(entries).map(e => {
      const taken = num(e.cratesTaken);
      const cost = taken * num(e.farmPrice);
      const sales = num(e.cratesSold) * num(e.sellPrice);
      takenSoFar += taken;
      costSoFar += cost;
      // Crates sold or broken are valued at the average price paid for every crate taken so far.
      const avgCost = takenSoFar ? costSoFar / takenSoFar : num(e.farmPrice);
      const crackedCrates = num(e.cracked) / epc;
      const costOfSold = (num(e.cratesSold) + crackedCrates) * avgCost;
      const profit = sales - costOfSold - num(e.expenseAmt);
      stock += taken - num(e.cratesSold) - crackedCrates;
      owed += cost - num(e.paid);
      const receivedNow = receivedAtSale(e, sales);
      const credit = sales - receivedNow;
      customersOwe += credit - num(e.customerPaid);
      cash += receivedNow + num(e.customerPaid) + num(e.added) - num(e.paid) - num(e.expenseAmt);
      return Object.assign({}, e, {
        cost, sales, costOfSold, profit, receivedNow, credit,
        stock: round(stock, 2), owed: round(owed, 2), cash: round(cash, 2), customersOwe: round(customersOwe, 2),
      });
    });
  }

  function totals(rows) {
    const t = { cratesTaken: 0, cost: 0, cratesSold: 0, sales: 0, cracked: 0, paid: 0, added: 0, expenses: 0, costOfSold: 0, profit: 0, credit: 0, customerPaid: 0 };
    rows.forEach(r => {
      t.cratesTaken += num(r.cratesTaken);
      t.cost += r.cost;
      t.cratesSold += num(r.cratesSold);
      t.sales += r.sales;
      t.cracked += num(r.cracked);
      t.paid += num(r.paid);
      t.added += num(r.added);
      t.expenses += num(r.expenseAmt);
      t.costOfSold += r.costOfSold;
      t.profit += r.profit;
      t.credit += r.credit || 0;
      t.customerPaid += num(r.customerPaid);
    });
    return t;
  }

  function moneyFn(info) {
    const cur = (info && info.currency) || 'GH₵';
    return n => (n < 0 ? '−' : '') + cur + ' ' + Math.abs(round(n, 2)).toLocaleString(undefined, { maximumFractionDigits: 2 });
  }

  function card(label, value, cls, extra) {
    return '<div class="card ' + (cls || '') + '"><div class="label">' + esc(label) + '</div><div class="value">' + esc(value) + '</div>' +
      (extra ? '<div class="extra">' + esc(extra) + '</div>' : '') + '</div>';
  }

  // Cards for the latest balances and this month.
  function dashboardHTML(rows, info) {
    const money = moneyFn(info);
    const last = rows[rows.length - 1];
    const stock = last ? last.stock : 0;
    const owed = last ? last.owed : 0;
    const cash = last ? last.cash : num(info && info.openingCash);
    const customersOwe = last ? last.customersOwe : 0;
    const all = totals(rows);
    const key = monthKey(todayISO());
    const month = totals(rows.filter(r => monthKey(r.date) === key));

    let html = '<div class="cards">' +
      card('Crates in stock', fmt(stock), stock < 0 ? 'red' : 'cyan', 'at the branch') +
      card(owed < 0 ? 'Farm owes branch' : 'Owed to farm', money(Math.abs(owed)), owed > 0 ? 'red' : 'green',
        owed > 0 ? 'for crates taken, not yet paid' : 'all crates paid for') +
      card('Cash in hand', money(cash), cash < 0 ? 'red' : 'green', 'money actually received, less payments and expenses') +
      card('Customers owe', money(customersOwe), customersOwe > 0 ? 'red' : 'green', customersOwe > 0 ? 'eggs sold, not yet paid for' : 'everyone has paid') +
      card('All-time profit', money(all.profit), all.profit < 0 ? 'red' : 'green', fmt(all.cratesSold) + ' crates sold') +
      '</div>';
    html += '<h2 class="section-title">This month · ' + esc(monthName(key)) + '</h2><div class="cards">' +
      card('Crates taken', fmt(month.cratesTaken), '', money(month.cost)) +
      card('Crates sold', fmt(month.cratesSold), 'blue', money(month.sales)) +
      card('Paid to farm', money(month.paid)) +
      card('Money added', money(month.added), 'blue') +
      card('Expenses', money(month.expenses), 'red') +
      card('Cracked eggs', fmt(month.cracked, 0), month.cracked ? 'red' : '') +
      card('Profit', money(month.profit), month.profit < 0 ? 'red' : 'green') +
      '</div>';
    return html;
  }

  // One row per month, newest first, with an all-time total.
  function summaryHTML(rows, info) {
    const money = moneyFn(info);
    const keys = Array.from(new Set(rows.map(r => monthKey(r.date)))).sort().reverse();
    const line = (label, t) => '<td>' + esc(label) + '</td><td>' + fmt(t.cratesTaken) + '</td><td>' + money(t.cost) + '</td>' +
      '<td>' + fmt(t.cratesSold) + '</td><td class="blue">' + money(t.sales) + '</td><td>' + money(t.paid) + '</td>' +
      '<td class="blue">' + money(t.added) + '</td><td class="red">' + money(t.expenses) + '</td><td class="red">' + fmt(t.cracked, 0) + '</td>' +
      '<td class="' + (t.profit < 0 ? 'neg' : 'bold') + '">' + money(t.profit) + '</td>';
    const head = '<thead><tr><th>Month</th><th>Crates Taken</th><th>Cost</th><th>Crates Sold</th><th>Sales</th>' +
      '<th>Paid to Farm</th><th>Money Added</th><th>Expenses</th><th>Cracked Eggs</th><th>Profit</th></tr></thead>';
    if (!keys.length) return '';
    return '<div class="table-wrap"><table class="sheet">' + head + '<tbody>' +
      keys.map(k => '<tr class="static">' + line(monthName(k), totals(rows.filter(r => monthKey(r.date) === k))) + '</tr>').join('') +
      '</tbody><tfoot><tr>' + line('All time', totals(rows)) + '</tr></tfoot></table></div>';
  }

  // Every entry, newest first. Rows carry data-entry so the branch page can open them for editing.
  function entriesHTML(rows, info, opts) {
    const money = moneyFn(info);
    const v = (n, f) => (num(n) ? f(num(n)) : '');
    const shown = rows.slice().reverse();
    if (!shown.length) return '<p class="empty">No entries yet.</p>';
    const t = totals(rows);
    return '<div class="table-wrap"><table class="sheet"><thead><tr>' +
      '<th>Date</th><th>Crates Taken</th><th>Farm Price</th><th>Cost</th><th>Crates Sold</th><th>Selling Price</th><th>Sales</th>' +
      '<th>Sold To</th><th>Payment</th><th>Customer Paid Later</th>' +
      '<th>Cracked Eggs</th><th>Paid to Farm</th><th>Money Added</th><th>Expense</th><th>Amount</th><th>Profit</th><th>Crates in Stock</th><th>Owed to Farm</th><th>Cash in Hand</th><th>Note</th>' +
      '</tr></thead><tbody>' +
      shown.map(r => '<tr' + (opts && opts.editable ? ' data-entry="' + esc(r.id) + '"' : ' class="static"') + '>' +
        '<td>' + esc(showDate(r.date)) + '</td>' +
        '<td>' + v(r.cratesTaken, fmt) + '</td>' +
        '<td>' + (num(r.cratesTaken) ? money(num(r.farmPrice)) : '') + '</td>' +
        '<td>' + v(r.cost, money) + '</td>' +
        '<td>' + v(r.cratesSold, fmt) + '</td>' +
        '<td>' + (num(r.cratesSold) ? money(num(r.sellPrice)) : '') + '</td>' +
        '<td class="blue">' + v(r.sales, money) + '</td>' +
        '<td class="text">' + esc(r.customer || '') + '</td>' +
        '<td class="' + (r.credit > 0 ? 'red' : '') + '">' + (r.sales && r.customer ? esc(payText(r, money)) : '') + '</td>' +
        '<td class="blue">' + (num(r.customerPaid) ? esc(money(num(r.customerPaid)) + ' from ' + (r.fromCustomer || '')) : '') + '</td>' +
        '<td class="red">' + v(r.cracked, n => fmt(n, 0)) + '</td>' +
        '<td>' + v(r.paid, money) + '</td>' +
        '<td class="blue">' + v(r.added, money) + '</td>' +
        '<td class="text">' + esc(r.expenseDesc) + '</td>' +
        '<td class="red">' + v(r.expenseAmt, money) + '</td>' +
        '<td class="' + (r.profit < 0 ? 'neg' : 'bold') + '">' + money(r.profit) + '</td>' +
        '<td class="' + (r.stock < 0 ? 'neg' : 'cyan') + '">' + fmt(r.stock) + '</td>' +
        '<td class="' + (r.owed > 0 ? 'neg' : 'bold') + '">' + money(r.owed) + '</td>' +
        '<td class="' + (r.cash < 0 ? 'neg' : 'bold') + '">' + money(r.cash) + '</td>' +
        '<td class="text">' + esc(r.note) + (r.by ? '<small>by ' + esc(r.by) + '</small>' : '') + '</td>' +
        '</tr>').join('') +
      '</tbody><tfoot><tr><td>Total</td><td>' + fmt(t.cratesTaken) + '</td><td></td><td>' + money(t.cost) + '</td>' +
      '<td>' + fmt(t.cratesSold) + '</td><td></td><td>' + money(t.sales) + '</td><td></td><td>' + money(t.credit) + ' on credit</td>' +
      '<td>' + money(t.customerPaid) + '</td><td>' + fmt(t.cracked, 0) + '</td>' +
      '<td>' + money(t.paid) + '</td><td>' + money(t.added) + '</td><td></td><td>' + money(t.expenses) + '</td><td>' + money(t.profit) + '</td><td></td><td></td><td></td><td></td>' +
      '</tr></tfoot></table></div>';
  }

  function payText(r, money) {
    if (r.payStatus === 'unpaid') return 'Not paid yet';
    if (r.payStatus === 'part') return 'Part paid: ' + money(r.receivedNow) + ', owes ' + money(r.credit);
    return 'Paid in full';
  }

  // Each customer's balance: what they bought on credit, what they paid later, and what they still owe.
  function customers(rows) {
    const map = {};
    const get = name => {
      const key = customerKey(name);
      if (!map[key]) map[key] = { key, name: String(name).trim(), crates: 0, sales: 0, credit: 0, paidLater: 0, last: '' };
      return map[key];
    };
    rows.forEach(r => {
      if (r.customer && customerKey(r.customer)) {
        const c = get(r.customer);
        c.crates += num(r.cratesSold);
        c.sales += r.sales;
        c.credit += r.credit;
        if (r.date > c.last) c.last = r.date;
      }
      if (num(r.customerPaid) && customerKey(r.fromCustomer)) {
        const c = get(r.fromCustomer);
        c.paidLater += num(r.customerPaid);
        if (r.date > c.last) c.last = r.date;
      }
    });
    return Object.values(map).map(c => Object.assign(c, { owes: round(c.credit - c.paidLater, 2) }))
      .sort((a, b) => b.owes - a.owes || a.name.localeCompare(b.name));
  }

  // Who owes the branch money, one card per customer (owing first). With opts.payButtons, each customer
  // who owes gets a "Record payment" button.
  function customersHTML(rows, info, opts) {
    const money = moneyFn(info);
    const list = customers(rows);
    if (!list.length) return '<p class="empty">No customers yet. When you add a sale, type who you sold to.</p>';
    const total = list.reduce((s, c) => s + Math.max(c.owes, 0), 0);
    return '<div class="cards"><div class="card ' + (total > 0 ? 'red' : 'green') + '"><div class="label">Customers owe</div>' +
      '<div class="value">' + esc(money(total)) + '</div><div class="extra">' + esc(list.filter(c => c.owes > 0).length + ' of ' + list.length + ' customers') + '</div></div></div>' +
      '<div class="recent customers">' + list.map(c =>
        '<div class="recent-item customer"><div><div class="d">' + esc(c.name) + '</div>' +
        '<div class="m">' + esc(fmt(c.crates) + ' crates · ' + money(c.sales) + ' bought' +
          (c.credit ? ' · ' + money(c.credit) + ' on credit' : '') + (c.paidLater ? ' · ' + money(c.paidLater) + ' paid later' : '')) + '</div>' +
        '<div class="m">' + (c.last ? 'Last: ' + esc(showDate(c.last)) : '') + '</div></div>' +
        '<div class="r">' + (c.owes > 0 ? '<b class="owes">Owes ' + esc(money(c.owes)) + '</b>' : '<b class="paidup">Paid up</b>') +
        (opts && opts.payButtons && c.owes > 0
          ? '<button type="button" class="btn small-btn" data-pay="' + esc(c.name) + '" data-owes="' + c.owes + '">Record payment</button>' : '') +
        '</div></div>').join('') + '</div>';
  }

  // One login per member of staff. Their names come from the branch's own settings.
  const STAFF = {
    staff1: { email: 'branch1@poultry-tracker.app', label: 'Staff 1' },
    staff2: { email: 'branch2@poultry-tracker.app', label: 'Staff 2' },
  };

  window.BranchCore = {
    STAFF, NUMBER_FIELDS, num, round, fmt, esc, showDate, monthKey, monthName, todayISO,
    compute, totals, moneyFn, dashboardHTML, summaryHTML, entriesHTML,
    PAY_LABELS, customers, customersHTML,
  };
})();
