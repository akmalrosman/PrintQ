# PrintQ: Online Print Ordering & Queue Tracker

BIW 30503 Web Project Management, group final project (Semester I 2026/2027).

Customers upload a file, see the price instantly, submit an order and track its status.
Shop staff manage the order queue from an admin dashboard.

**Stack:** HTML, CSS, JavaScript (no framework) · Supabase (PostgreSQL database, file storage, login, realtime) · Vercel hosting

---

## For group members: run it on your laptop (5 minutes)

The website is already connected to our shared Supabase database. You don't need to set anything up.

1. Install **[VS Code](https://code.visualstudio.com/)** and the **Live Server** extension (by Ritwick Dey).
2. Open the `printq` folder in VS Code.
3. Right-click `index.html` and choose **Open with Live Server**.

Or, if you have Python: open a terminal in the `printq` folder and run
`python -m http.server 5500`, then go to <http://localhost:5500>.

> Don't double-click the HTML files. The pages use JavaScript modules, which only work through a local server.

**Staff (admin) login:** click *Staff login* at the top right of any page. The admin email and password are shared privately in the group chat. They're never stored in this project.

---

## Pages

| Page | File | What it does |
|---|---|---|
| Home | `index.html` | Shop info, how it works, services and price list (from the database) |
| Order Print | `order.html` | Upload a file, auto PDF page count, live price calculator, submit and get a tracking code |
| Track Order | `track.html` | Enter a tracking code to see the live status and history |
| Staff Login | `admin/login.html` | Email and password login for shop staff |
| Order Queue | `admin/index.html` | Staff queue board (New → Printing → Ready), all-orders table, filters, undo, file download, live new-order alerts |
| Prices | `admin/prices.html` | Staff edit prices, hide options and set the average minutes per order |

## Folder structure

```
printq/
├── index.html                Home page
├── order.html                Order + price calculator
├── track.html                Order tracking
├── admin/
│   ├── login.html            Staff login
│   ├── index.html            Staff dashboard (order queue)
│   └── prices.html           Staff page for editing prices
├── assets/
│   ├── css/style.css         All styles for every page
│   ├── img/favicon.svg       Browser tab icon
│   └── js/
│       ├── config.js         Supabase URL + publishable key
│       ├── common.js         Shared code used by every page
│       ├── home.js           Home page logic
│       ├── order.js          Order page logic (calculator, upload, submit)
│       ├── icons.js          Pictures for paper size, type, colour, sides and finishing
│       ├── track.js          Track page logic
│       ├── admin-login.js    Staff login logic
│       ├── admin.js          Dashboard logic
│       └── admin-prices.js   Price editing logic
├── supabase/
│   ├── schema.sql            Database: tables, security rules, functions, storage
│   ├── seed.sql              Shop details and prices (sample data for now)
│   └── update-queue.sql      One-time update that adds queue position to an older database
├── docs/
│   └── DEVELOPER_NOTES.md    How it works, ERD, requirements, SQA plan, Q&A prep
├── vercel.json               Vercel hosting settings (security headers)
├── .vercelignore             Files Vercel does not publish (SQL, docs, README)
├── .gitignore                Files git does not track
└── README.md                 This file
```

## Where to find material for your part of the portfolio

All of these are in [`docs/DEVELOPER_NOTES.md`](docs/DEVELOPER_NOTES.md):

| Portfolio section | Section in the notes |
|---|---|
| Technical Brief | 1. System architecture, 2. Database design (ERD), 4. Security decisions |
| Web Project Specification | 5. Proposed requirements (FR01–FR20, NFR01–NFR05) |
| SQA Testing Record | 6. SQA testing plan |
| Project Evaluation | 7. Known limitations |
| Presentation / Q&A | 8. Q&A preparation |

---

## Developer reference: setting up a new Supabase project

Only needed when starting a fresh database (our shared one is already set up).

1. Create a project at <https://supabase.com> in the **Southeast Asia (Singapore)** region.
2. **SQL Editor → New query**: run all of `supabase/schema.sql`, then `supabase/seed.sql`.
3. **Authentication → Users → Add user**: create the staff account (tick *Auto Confirm User*). Then run:
   ```sql
   insert into public.admins (user_id, full_name)
   select id, 'Shop Admin' from auth.users where email = 'staff@example.com';
   ```
4. **Authentication → Sign In / Providers**: turn off *Allow new users to sign up*.
5. **Project Settings → API Keys**: copy the project URL and the **publishable** key into `assets/js/config.js`.

## Deploying to Vercel

1. Push the project to GitHub. Each member commits their own work, because the commits are evidence for the Member Contribution Record.
2. At <https://vercel.com>, go to **Add New → Project**, import the repo, set **Framework Preset: Other**, and click **Deploy**.
3. Every push redeploys automatically. Put the live URL in the portfolio.

## Before the demo (17 Dec 2026)

- **Supabase free projects pause after 7 days without activity.** Open the live site a day or two before the presentation, and restore the project from the dashboard if it's paused.
- Prepare 3 or 4 test orders in different statuses so the dashboard isn't empty.
- Replace the sample shop details and prices (Supabase → Table Editor) with the real client's.
