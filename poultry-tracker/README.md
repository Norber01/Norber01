# Poultry Tracker

A phone-friendly app for tracking a poultry (egg) business. It is built from the
**Income and Expenses** spreadsheet, uses the same orange header columns, and
works out the totals for you.

## What you enter each day

| Section | Fields |
|---|---|
| Eggs | Date, No. of eggs collected, Eggs giveaway |
| Sales | Price per crate, No. of crates sold |
| Feed | No. of feed bags bought, Price per bag |
| Other money | Other expense + amount, Money added to the business, Note |

## What it works out for you

- **Total Crate** = eggs collected ÷ 30
- **Total (sales)** = price per crate × crates sold
- **Income Generated** = running total of sales for the month
- **Total (feed)** = feed bags × price per bag
- **Income Left** = previous income left + sales + money added − feed − other expenses
- **Remaining Eggs** = previous remaining + eggs collected − (crates sold × 30) − giveaway − cracked eggs

## Logins

Everyone opens the same link, which goes straight to the login page:

`https://norber01.github.io/Norber01/poultry-tracker/`

Pick **General Manager**, **Sales Manager** or **Guest** and type that login's password. The general manager
and sales manager names are filled in automatically; guests type their own name. Passwords are built into
the app, so no device needs setting up. Only the general manager can see or change passwords, in
**Settings → Passwords**. With Firebase the change applies on every phone; without it, only on the phone where it was made. Closing the app or tab logs
you out, so the next person always starts at the login page.

| Login | Can do |
|---|---|
| General manager | Everything: daily records, partner contributions, partners, settings, passwords, backups |
| Sales manager | Add, edit and delete daily records; view everything; comment |
| Guest | View everything and comment only |

Everyone can comment on a day's record and on the Partners page. Each comment shows who wrote it.

## Partners

- **Partners' share**: each partner's total contribution and share % (their contributions ÷ all contributions).
  It starts with the contributions from the partners' sheet (Norbert, Ally, Frank, Isaac, Bernard).
- **Contributions**: one row per date with one column per partner, as in the sheet. The general manager can
  add a new contribution when partners invest more, edit or delete one, and add or rename partners.
- **Partners' income**: at the top of the Partners page, pick a month (for example October 2026) to see that
  month's sales, costs, profit and each partner's income, or pick **Total income** for all months together.
  Each month's profit (egg sales − feed − other expenses) is split by each partner's share at the end of that
  month, so new investment raises a partner's share from that month on. A table below lists every month.

## Customer page

Share this link with customers. They don't log in, and they see only the eggs available, the price per crate,
your description, and Call and WhatsApp buttons:

`https://norber01.github.io/Norber01/poultry-tracker/shop.html`

- The eggs available update by themselves whenever either manager saves a day.
- The general manager sets the price, description and phone number in **Settings → Customer page**.
- It needs Firebase and the latest [firestore.rules](firestore.rules) published (they let anyone read only the
  customer page details, nothing else).

## Branch page

A branch that sells your eggs gets its own page and sign-in, separate from the farm's:

`https://norber01.github.io/Norber01/poultry-tracker/branch.html`

- **Two staff logins.** Each member of staff logs in with their name and their own password; the password decides
  whose login it is, and they see only their name (never "Staff 1" or "Staff 2"). Each entry shows who added it.
  Only the general manager sets passwords; to change a password, staff contact the general manager.
- **What they record**, per day: crates taken from the farm and the farm price per crate, crates sold and their
  selling price, cracked eggs, money paid to the farm, money added to the branch's cash, and their own expenses.
  They can edit or delete their entries.
- **Selling on credit.** On a sale they can type who they sold to and pick **Paid in full**, **Not paid yet** or
  **Part paid** (with the amount received now). The **Customers** tab lists every customer and what they still owe;
  **Record payment** opens an entry for that customer's later payment. "Ama" and "ama" count as the same customer.
- **What they see:** crates in stock, what they owe the farm, cash in hand, what customers owe, profit, this month's
  totals, all entries, customers and a monthly summary. They never see the farm's records, partners or settings.
- **Their Settings page:** branch name, cash at hand before the first entry and usual selling price.
- **The general manager** sees the branch's numbers read-only on **Home → 🏪 branch name**, and in
  **Settings → Branch** sets the price per crate the branch pays the farm and each staff member's password
  (the picker shows who last used each one) (the first time with "current password" empty; after that, by typing their current one).
  Give each person a different password. The sales manager and guests can't see the branch.
- The branch's entries don't change the farm's numbers. Keep recording crates given to the branch as crates sold
  in the daily records.
- It needs Firebase. Changes to [firestore.rules](firestore.rules) are published automatically when merged
  (see [FIREBASE_SETUP.md](FIREBASE_SETUP.md)).

The branch's calculations:

- **Crates in stock** = crates taken − crates sold − cracked eggs ÷ eggs per crate
- **Owed to farm** = crates taken × farm price − money paid to the farm
- **Profit** = sales − cost of the crates sold or cracked (at the average farm price) − expenses
- **Customers owe** = sales not yet paid for − later payments from customers
- **Cash in hand** = cash at the start + money added + money received from customers (at the sale or later)
  − money paid to the farm − expenses (sales on credit count only once they're paid)

## Screens

- **Home**: eggs in stock, cash on hand, the latest day's eggs, average eggs per day, and this month's totals and profit
- **Records**: the full spreadsheet view, with every orange column; tap a row to open it, comment, or edit; **⬇️ Excel** downloads the month shown as an Excel file
- **Add**: record a day (eggs, cracked eggs, sales, feed, mortality and other money) and see the calculated totals before you save
- **Partners**: shares, contributions and monthly income per partner
- **Summary**: totals for each month and for all time, and a **financial statement** for any month (income statement,
  cash summary, partners' share of profit, production and mortality) that anyone can print or save as a PDF;
  **Download Excel** gives every month in one Excel file (daily records, monthly summary, partner contributions, partner income)
- **Settings**: farm name, currency (GH₵ by default), eggs per crate, default prices, starting balances, number of birds (for laying rate), and backup/import

## Moving your Google Sheet in

1. In Google Sheets: **File → Download → Comma-separated values (.csv)** on the sales sheet.
2. In the app: **Settings → Import CSV from Google Sheets**.

Columns are matched by name (Date, No. of Eggs, price per Crate, no. of Crate sold,
No. of feed bought, price per bag, Note, other expenses, amount, Eggs Giveaway).
Dates such as `9/10/26` are read as day/month/year.

## Your data

**Live for everyone (recommended):** connect the app to a free Firebase database by following
[FIREBASE_SETUP.md](FIREBASE_SETUP.md). Then records, contributions, comments and settings are stored online, and
when either manager adds a sale or eggs collected, everyone who is logged in sees it within seconds. The header
shows **● Live**. Logins are checked by Firebase, and the database rules in [firestore.rules](firestore.rules)
decide what each login may do, so the permissions can't be bypassed.

**Without Firebase:** records are saved only on the phone that entered them (the header says
"Saved on this phone only"). Use **Download backup** and **Restore backup** to move them to another phone.

## Installing it as an app

On Android, open the app link in Chrome and tap **📲 Install app on this phone** on the login page, or **📲 Install** in
the top bar. Chrome adds it like any other app, with no "unknown app" warning and no Play Store needed. On iPhone,
the same button shows the Safari **Share → Add to Home Screen** steps. The buttons are hidden once the app is installed.
There is also an Android APK; see [`../android`](../android).

The privacy policy is at [`privacy.html`](privacy.html).

## Running it

Open `index.html` in a browser, or host the folder on any static host
(for example GitHub Pages). Once it's hosted, use **Add to Home screen** to
install it as an app.
