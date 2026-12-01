# PrintQ Developer Notes

Plain-language notes on how the system works and why it was built this way.
Use them for the **Technical Brief**, the **Web Project Specification**, your
**Individual Reflection**, and preparing for the **individual Q&A**.

---

## 1. System architecture

```
 Customer / Staff browser
          │  HTTPS
          ▼
 ┌───────────────────────┐
 │ Vercel (static hosting)│  HTML, CSS, JavaScript files
 └───────────────────────┘
          │  supabase-js library (HTTPS + WebSocket)
          ▼
 ┌──────────────────────────────────────────────┐
 │ Supabase                                     │
 │  • PostgreSQL database  (tables + functions) │
 │  • Storage              (customers' files)   │
 │  • Auth                 (staff login)        │
 │  • Realtime             (live order updates) │
 └──────────────────────────────────────────────┘
```

There is no separate backend server that we wrote ourselves. The browser talks
directly to Supabase, and **security is enforced inside the database** by Row
Level Security (RLS) rules and two database functions.

## 2. Database design (ERD)

```mermaid
erDiagram
    PAPER_PRICES ||--o{ ORDERS : "priced by"
    PAPER_TYPES ||--o{ ORDERS : "printed on"
    BANNER_MATERIALS ||--o{ ORDERS : "banner made of"
    FINISHING_OPTIONS |o--o{ ORDERS : "finished with"
    ORDERS ||--|{ ORDER_STATUS_HISTORY : "has"
    AUTH_USERS ||--o| ADMINS : "is"
    AUTH_USERS |o--o{ ORDER_STATUS_HISTORY : "changed by"

    SHOP_SETTINGS {
        smallint id PK
        text shop_name
        text address
        text phone
        text whatsapp
        text opening_hours
    }
    SERVICES {
        bigint id PK
        text name
        text description
        bool is_active
        int sort_order
    }
    PAPER_PRICES {
        bigint id PK
        text paper_size
        text colour_mode
        numeric price_per_page
        bool is_active
    }
    PAPER_TYPES {
        bigint id PK
        text name UK
        numeric extra_per_page
        bool is_active
    }
    BANNER_MATERIALS {
        bigint id PK
        text name UK
        numeric price_per_sqft
        bool is_active
    }
    FINISHING_OPTIONS {
        bigint id PK
        text product
        text name
        numeric price_per_copy
        bool is_active
    }
    ADMINS {
        uuid user_id PK, FK
        text full_name
    }
    ORDERS {
        uuid id PK
        text tracking_code UK
        text product
        text customer_name
        text phone
        text file_path
        int page_count
        int copies
        bigint paper_price_id FK
        bigint paper_type_id FK
        bigint banner_material_id FK
        numeric width_ft
        numeric height_ft
        text sides
        bigint finishing_id FK
        numeric total_price
        enum status
        timestamptz created_at
    }
    ORDER_STATUS_HISTORY {
        bigint id PK
        uuid order_id FK
        enum status
        timestamptz changed_at
        uuid changed_by FK
    }
```

(Paste the block into <https://mermaid.live> to get a diagram image for the portfolio.)

**Order status flow:** `received → printing → ready → collected`, with `cancelled` possible at any point.

## 3. How the main features work

| Feature | How it works | File |
|---|---|---|
| Instant price calculator | Every time an option changes, JavaScript recalculates `(price per page + paper type extra) × pages × copies + finishing × copies` | `assets/js/order.js` |
| Documents or banners | The Order page starts with a Documents / Banner choice. Banner orders use size presets (5×2, 6×3, 8×4 ft or custom), a material priced per square foot and banner finishing. Price: `width × height × price per sq ft × quantity + finishing × quantity`. `order.html?type=banner` opens the page in banner mode | `order.js`, `submit_banner_order()` in `schema.sql` |
| Queue position and ready time | `track_order()` counts the active orders (Received or Printing) placed before this one. The Track page shows "Queue position #N" and "Estimated ready around HH:MM" = now + N × average minutes per order (set by staff on the Prices page) | `track.js`, `schema.sql` |
| Step times | Each completed step on the Track page shows the time it happened, taken from the status history | `track.js` |
| QR code and Save to WhatsApp | After ordering, a QR code (qrcode-generator library) links to the order's Track page so a desktop customer can open it on their phone. "Save to WhatsApp" opens WhatsApp with the tracking link pre-filled, so customers can send it to themselves | `order.js` |
| Staff price editing | Admin → Prices lets staff change any price, hide options (Active tick box) and set the minutes per order. Changes only affect new orders, because each order stores its own total | `admin/prices.html`, `admin-prices.js` |
| One-tap options | Paper size, paper type, colour, sides and finishing are buttons (one tap each) with the extra price shown on the button. A total bar stays at the bottom of the screen on phones | `order.html`, `order.js` |
| Option pictures and explanations | Each option button has a small drawn picture (SVG). The picture is chosen by keywords in the option name, e.g. "comb", "tape", "gloss" or "gsm", so the shop can rename options without changing code. Under Paper type and Finishing, the selected option's description from the database is shown | `assets/js/icons.js`, `order.js` |
| Automatic PDF page count | The pdf.js library (loaded only when a PDF is chosen) reads the file in the browser and counts the pages | `order.js → countPdfPages()` |
| Submit order | 1) Upload file to a private Storage bucket. 2) Call the `submit_order()` database function, which validates the input, **recalculates the price**, creates a random tracking code and saves the order | `order.js`, `schema.sql` |
| Track order | Calls `track_order(code)`, which returns only that order's status and details (no name or phone). Re-checks every 15 seconds while the order is in progress | `assets/js/track.js` |
| Staff login | Supabase Auth email and password, then a check that the user is in the `admins` table | `assets/js/admin-login.js` |
| Order queue board | Active orders show as cards in three columns: New → Printing → Ready for pickup (oldest first). Each card shows how long the order has waited (orange after 30 minutes), the customer, specs, total and one button for the next step. "Download & start printing" downloads the file and moves the order in one click. Every status change shows an Undo button for 6 seconds. "All orders" shows a table with a status filter for collected or cancelled orders and manual corrections. Filters: All / Documents / Banners, plus search | `assets/js/admin.js` |
| Live new-order alerts | Supabase Realtime pushes database changes to the dashboard over a WebSocket. New orders play a short beep, and the browser tab shows the number of waiting orders | `admin.js → subscribeRealtime()` |
| Status history | A database trigger logs every status change automatically | `schema.sql → log_order_status()` |
| Shop details editable | Shop name, contact, services and prices come from the database, so the client can change them without editing code | `common.js → loadShop()` |

## 4. Security decisions (likely Q&A topics)

1. **The price can't be faked.** The browser shows an estimate, but the database calculates the real price in `submit_order()`. Changing the JavaScript doesn't change the saved price.
2. **Customers can't see other people's orders.** RLS lets only admins read the `orders` table. Customers only see one order at a time through `track_order()`, and it hides names and phone numbers.
3. **Tracking codes are random** (for example `PQ-7K3M9X`, about 1 billion combinations), not sequential like `PQ-0001`, so people can't guess other codes.
4. **Uploaded files are private.** Visitors can upload but not list or download files. Staff get a temporary signed link that expires after 2 minutes.
5. **Staff access needs two checks:** a valid login **and** a row in the `admins` table. Public sign-up is turned off.
6. **XSS protection:** all text from the database is escaped (`escapeHtml()`) before being shown on the page.
7. **The anon key in `config.js` is meant to be public.** It can only do what the RLS rules allow. The secret `service_role` key is never used in the website.
8. **Personal data (PDPA):** we only collect a name and phone number, with a notice beside the Submit button that they are only used for the order.
9. **Tracking codes aren't saved in the browser**, so the next person on a shared computer can't see a previous customer's code.

## 5. Proposed requirements (starting point for the Web Project Specification)

| ID | Requirement | Type | Acceptance criteria |
|---|---|---|---|
| FR01 | Customer can view services, prices and shop information | Functional | Home page shows data loaded from the database |
| FR02 | Customer can upload a file (PDF/Word/PowerPoint/JPG/PNG, ≤20 MB) | Functional | File is stored in Supabase Storage. Wrong type or size shows an error |
| FR03 | System shows an instant price estimate as options change | Functional | Total updates immediately when size, paper type, colour, pages, copies or finishing change |
| FR04 | System counts PDF pages automatically | Functional | Uploading a PDF fills in the correct page count |
| FR05 | Customer can submit an order and receive a tracking code | Functional | Order saved in the database. Code in the format PQ-XXXXXX is shown |
| FR06 | Customer can track order status by code | Functional | Correct status, details and history are shown. Invalid code shows a message |
| FR07 | Track page updates automatically | Functional | A status change made by staff appears within 15 seconds without a refresh |
| FR08 | Staff can log in securely | Functional | Only admin accounts can open the dashboard |
| FR09 | Staff can view, filter and search orders | Functional | Filters by status. Search by code, name or phone works |
| FR10 | Staff can update order status | Functional | Status saves, history is logged, and the customer's Track page reflects it |
| FR11 | Staff can download the customer's file | Functional | File downloads through a temporary link |
| FR12 | Dashboard shows new orders in real time | Functional | New order appears with an alert and a sound without a refresh |
| FR13 | Customer can choose a paper type (material) | Functional | Paper type is saved with the order and its extra cost is included in the total |
| FR14 | Customer can order a banner with a preset or custom size | Functional | Width and height (1–50 ft) are saved and the price uses the area in square feet |
| FR15 | Customer can choose a banner material and banner finishing | Functional | Material price per sq ft and finishing price are included in the total |
| FR16 | Banner orders appear on the Track page and staff dashboard | Functional | Banner size, material and finishing are shown, with a "Banner" label on the dashboard |
| FR17 | Track page shows queue position and estimated ready time | Functional | Position matches the number of active orders placed earlier; estimate updates when staff change the queue |
| FR18 | Track page shows the time of each completed step | Functional | Received, Printing, Ready and Collected show the time they happened |
| FR19 | Customer gets a QR code and a WhatsApp link to their tracking page | Functional | Scanning the QR code or opening the WhatsApp link shows the correct order |
| FR20 | Staff can edit prices without changing code | Functional | A saved price appears on the Home and Order pages and is used for new orders |
| NFR01 | Website supports mobile display | Non-functional | All pages usable at 375 px width with no horizontal scrolling |
| NFR02 | Good performance | Non-functional | Lighthouse Performance ≥ 85 on Home page (mobile) |
| NFR03 | Accessibility | Non-functional | No errors in WAVE. Lighthouse Accessibility ≥ 90 |
| NFR04 | Security of customer data | Non-functional | Non-admins can't read orders or files (tested with the anon key) |
| NFR05 | Server-side price integrity | Non-functional | Saved total always matches the database price formula |

**Out of scope:** online payment (pay at the counter), customer accounts, delivery,
SMS/email notifications, editing an order after submission.

## 6. SQA testing plan (at least 2 online tools)

| Tool | What to test | Typical findings to fix |
|---|---|---|
| Google PageSpeed Insights / Lighthouse | Performance, accessibility, best practices, SEO | Font loading, image sizes, contrast, missing labels |
| GTmetrix | Load time and page size | Render-blocking resources |
| WAVE (webaim.org) | Accessibility | Contrast, form labels, heading order |
| W3C Markup Validator | HTML validity | Unclosed tags, invalid attributes |

Record each one as **Tool → Finding → Corrective action → Retest result**, with before and after scores.

## 7. Known limitations (be honest in the Evaluation section)

- Supabase free tier: the project pauses after 7 days of inactivity, 1 GB file storage, 50 MB max file size.
- If the upload succeeds but order submission fails, the uploaded file stays in storage unused. Staff can clean these up.
- Word/PowerPoint page counts are entered by the customer, because only PDF pages are counted automatically.
- The Track page checks for updates every 15 seconds (polling), while the admin dashboard uses true realtime.
- No payment integration (by design, out of scope).

## 8. Q&A preparation

**Why plain HTML/JS instead of React?**
The whole team can read and explain it. The project only has 5 pages, so a framework would add complexity without much benefit, and static files load fast.

**Why Supabase instead of PHP + MySQL?**
It's a real PostgreSQL database, plus file storage, login and realtime in one free service. Free PHP hosting is often slow or unreliable, which is risky for a live demo and bad for performance testing.

**Where is your backend?**
The backend logic lives in the database: RLS security rules, the `submit_order()` and `track_order()` functions, and the status-history trigger. Supabase provides the API automatically.

**What stops someone from changing the price in the browser?**
`submit_order()` ignores any browser price and recalculates it from the price tables.

**What stops someone from reading all orders with the anon key?**
RLS on the `orders` table allows `select` only when `is_admin()` is true.

**How does the dashboard update live?**
Supabase Realtime sends database changes to the browser over a WebSocket. The `orders` table is added to the `supabase_realtime` publication.

**How would you add online payment later?**
Integrate a payment gateway (such as FPX through Billplz or ToyyibPay) and add a `payment_status` column, updated by the gateway's callback.
