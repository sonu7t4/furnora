# Furnora – Implementation Notes (2026-12-08)

**Date:** 2026-12-08  
**Local time:** 23:24:35 +05:00  
**Scope:** Extend the existing Furnora furniture-store codebase (do not rebuild). Preserve existing design/functionality/AR where possible.

## What was inspected first

- Backend: `server/app.js`, `server/db.js`, `server/schema.sql`, `server/config.js`, `server/middleware.js`, `server/security.js`, `server/http.js`, `server/users.js`, `server/routes/*`, `server/model3d.js`, `server/products.js`.
- Frontend: `signup.html`, `login.html`, `account.html`, `seller.html`, `admin.html`, `orders.html`, `add-listing.html`, `pricing.html`, `js/auth.js`, `js/auth-pages.js`, `js/seller.js`, `js/marketplace.js`, `js/pricing.js`, `js/add-listing.js`, `js/admin.js`.
- Current model: Express + vanilla JS static pages + PostgreSQL (`pg`), cookie sessions, role `customer/admin`, seller flag/plan fields, marketplace routes under `/api/marketplace`, catalog admin under `/api/admin`.

## Changes made (incremental)

### 1) Database/schema (additive, idempotent in `server/schema.sql`)

- Added account/seller registration fields on `users`:
  - `account_type` (`buyer`/`seller`)
  - `cnic`, `residential_address` (private; not exposed publicly)
  - `seller_type` (`individual`/`business`)
  - `business_name`, `business_address`, `business_phone`, `representative_name`
  - `seller_verification_status` (`pending`/`verified`/`rejected`), `seller_verification_note`, `seller_verified_at`, `seller_verified_by`
- Added subscription/conversion tracking fields:
  - `plan_started_at`, `plan_expires_at`, `plan_status`
  - `conversions_period_start`, `conversions_used_period`, `purchased_conversions`
- Backfill: existing sellers marked as seller accounts; previously active sellers backfilled as verified to avoid breaking existing flow.
- Orders extended:
  - status lifecycle expanded to include `processing`, `dispatched`, `cancelled` (kept legacy statuses)
  - `updated_at`, `cancelled_at`, `cancelled_by`, `cancel_reason`, `payment_status`
- New tables:
  - `order_status_history` (order timeline/audit trail for status changes)
  - `audit_logs` (admin/audit trail for important actions)
- `model_jobs` extended with `charged_pkr`, `credit_deducted`, `credit_source` to prevent duplicate/failed-conversion credit deductions.

### 2) Auth/registration API (`server/routes/auth.js`, `server/http.js`, `server/users.js`, `js/auth.js`)

- Added validation helpers for confirm password, phone, CNIC normalization/validation.
- Added explicit endpoints:
  - `POST /api/auth/register/buyer`
  - `POST /api/auth/register/seller`
- Legacy `POST /api/auth/register` kept for compatibility (routes by `accountType`; defaults to buyer).
- Buyer registration requires: full name, email, password+confirm, phone, city (supports existing optional profile fields).
- Seller registration requires: full name, email, password+confirm, phone, CNIC, residential address, city, seller type.
  - Business seller requires: business/shop name, business address, business phone, representative name.
  - Individual seller does not require business fields.
- Seller accounts are created as `is_seller=true`, `seller_verification_status='pending'`, `verified_seller=false`.
- CNIC/residential address are stored but **not returned by public user payload** (`publicUser` exposes only `hasCnic`/`hasResidentialAddress`).
- Audit log entries added for buyer/seller registration.

### 3) Plans/subscriptions/conversions (`server/routes/marketplace.js`, `server/model3d.js`)

- Plans aligned to requested structure:
  - **Basic (Free):** unlimited listings, 3 3D conversions/month, no AR/API, standard visibility.
  - **Pro (Rs. 3000/month):** unlimited listings, 10 conversions/month, AR enabled, boosted visibility.
  - **Premium (Rs. 8000/month):** unlimited listings, unlimited conversions, AR+API, highest/featured visibility.
- Seller usage now tracks monthly conversion window (`conversions_period_start` / `conversions_used_period`) and purchased credits.
- Conversion request endpoint (`POST /api/marketplace/listings/:id/generate-3d`):
  - Requires verified seller.
  - Fails with clear 503 when AI provider is not configured (no fake success/demo conversion).
  - Prevents duplicate active conversion jobs.
  - Credits/charges are applied only on successful conversion (worker deducts on success; no deduction on failure).
- Added seller GLB upload endpoint:
  - `POST /api/marketplace/listings/:id/model` (multipart `file`, .glb)
  - Verified seller only.
  - Stores GLB and attaches model to product.
  - Does **not** consume conversion credits.
- Listing creation requires verified seller; listings remain unlimited by plan.

### 4) Orders / tracking / admin audit (`server/routes/marketplace.js`, `server/audit.js`)

- Unique human order IDs changed to `ORD-YYYY-000001` format (stored in `orders.number`, unique).
- Order status history recorded:
  - on order placement (`placed`)
  - on seller status updates
  - on admin status updates
- Order detail APIs now include `history` timeline.
- Seller order status updates now write `order_status_history` + `audit_logs`.
- Admin marketplace endpoints expanded:
  - list users/sellers with filters
  - seller detail (admin access-controlled; sensitive fields not public)
  - seller verification status update (`pending/verified/rejected`) with audit log
  - order search/filter (`q`, status, buyer, seller, product, date range)
  - admin order detail + admin status update with audit log
  - audit log listing endpoint
  - admin plan/credit adjustment endpoints (audited)

## Important behavior/security notes

- CNIC and residential address are never exposed in public user payloads.
- Passwords remain scrypt-hashed (existing mechanism).
- Role/seller checks remain server-side; seller selling actions require verification.
- Conversion credits are not deducted on failed conversions; duplicate active jobs blocked.
- No payment gateway credentials were invented and no fake “payment succeeded” flow was added.

## Files changed/added in this pass

- Changed: `server/schema.sql`, `server/http.js`, `server/users.js`, `server/routes/auth.js`, `server/routes/marketplace.js`, `server/model3d.js`, `js/auth.js`, `js/auth-pages.js` (partial rule support).
- Added: `server/audit.js`, `README-2026-12-08-implementation-notes.md`.

## Still required to fully complete the requested product UX

These backend foundations are in place, but the UI/workflow still needs completion/testing:

1. **Signup UI**: replace single mixed form with clear Buyer/Seller registration choice and separate forms/fields (including confirm password, CNIC, residential address, seller type conditional business fields). Current UI still has old “Sell on Furnora” toggle flow.
2. **Seller dashboard/account UI**: show verification status (Pending/Verified/Rejected), plan status/expiry, monthly conversion usage + purchased credits; block/gate actions with clear messaging.
3. **Add-listing UI**: wire GLB upload to new endpoint; keep “upload GLB uses no credits” explicit; handle unavailable conversion API gracefully.
4. **Order tracking UI**: render `ORD-YYYY-000001` and real status timeline from `history`; expose full allowed statuses.
5. **Admin UI**: add searchable/filterable order management view, order detail+timeline, seller verification controls, audit log viewer, subscription/credit controls (APIs added; UI not fully wired).
6. **Subscription renewal/expiry/payment**: status/expiry fields added; real payment integration must only be enabled where actual gateway config exists.
7. **Testing/migration run**: run app against DB to apply schema migration and manually test buyer/seller registration, verification, listing, GLB upload, conversion success/fail, order lifecycle, and admin logs.

## Validation run

- Syntax checks passed:
  - `node --check server/audit.js`

No DB runtime/end-to-end tests were executed in this pass.
ver/http.js`
  - `node --check server/routes/auth.js`
  - `node --check server/routes/marketplace.js`
  - `node --check server/model3d.js`
  - `node --check server/users.js`
  - `node --check ser

## Owner dashboard improvements (follow-up pass)

These changes focus on the **owner/admin dashboard** only. No git commit or push was made.

### 1) Fixed and expanded reporting (`server/routes/marketplace.js`)

- `buildReports()` + `resolveRange()` replace the old all-time-only `/admin/reports` query.
- Supported periods: `today`, `7d`, `30d`, `90d`, `month`, `all` (default `30d`), applied consistently.
- Reports now return server-computed values (no more client-side guesses / "—" tiles):
  - `salesTotal`, `commissionTotal`, `netPayoutTotal`, `ordersCount`, `cancelledCount`, `takeRate`
  - `prev` + `deltas` (period-over-period % change) for sales, commission and orders
  - `usersCount`, `sellersCount`, `buyersCount`, `liveListings`, `pendingListings`
  - `pendingSellerVerifications`, `pendingApprovals`, `openDisputes`, `resolvedDisputes`
  - `lowStock[]` and `stuckOrders[]` (placed/confirmed older than 48h)
  - `trend[]` (hour/day/week/month buckets via `date_trunc`), `byCategory[]` (category label joined),
    `topSellers[]`, `payouts[]` (per-seller gross/commission/net payout owed), `orderStatusBreakdown[]`.
- Cancelled orders are excluded from financial totals but still reported via `cancelledCount`.

### 2) New `/admin/overview` endpoint

- One call returns `{ reports, attention, activity }`:
  - `attention` = counts for seller verifications, listings to review, open disputes, stuck orders, low stock.
  - `activity` = the 10 most recent `audit_logs` entries (who did what to which entity).

### 3) Orders list: N+1 removed + pagination

- `/admin/orders` no longer calls `orderWithItems()` per row (was N+1).
- Added `page`/`pageSize` (default 50, max 100) and returns `{ orders, total, page, pageSize, pages }`.
- Item counts are aggregated in SQL (`sum(qty)` per order); product filter uses `EXISTS` to avoid row duplication.

### 4) Audit logging completed

- Added the missing `const { logAudit } = require("../audit")` import in `marketplace.js`
  (it was already *called* but never imported, which would have thrown at runtime).
- Now logs: listing approve/reject, dispute resolution, platform-settings changes,
  user suspend/reinstate, and full-CNIC reveals.

### 5) Seller verification + account suspension

- `GET /admin/sellers/:id` masks CNIC by default; the full CNIC is returned only with `?reveal=1`
  and that reveal is written to the audit log.
- New `PATCH /admin/users/:id/suspend` (`{ suspended, reason }`), audited; admin accounts are protected.
- Schema (additive): `users.suspended_at`, `users.suspension_reason`.
- Enforcement: `requireAuth` blocks suspended users; login returns `ACCOUNT_SUSPENDED`.
- `/admin/users` payload now exposes `status`, `suspended`, `sellerVerificationStatus` (no public PII added).

### 6) Dashboard UI (`admin.html`, `js/admin.js`)

- **Overview** rebuilt around server data: KPI cards with period deltas, a **Needs attention** queue
  (click-through to the relevant tab), a **sales-trend** bar chart, and a **recent activity** feed.
- **Reports**: period selector, deltas, sales trend, orders-by-status, sales-by-category, top sellers,
  and a **seller payouts** table (net payout owed).
- **CSV exports are now row-level** (per-day sales/commission; per-seller commission/payouts) instead of summary-only.
- **Users**: drawer now has Verify / Reject seller and Suspend / Reinstate actions.
- **Orders**: pagination controls + item-count column; shows total across pages.
- Removed the duplicated category/top-seller blocks from Overview (they live in Reports now).
- Added styles for trend bars, delta badges, attention cards and the period selector.

### 7) Validation performed this pass

- `node --check` passed for: `server/routes/marketplace.js`, `server/middleware.js`,
  `server/routes/auth.js`, `server/users.js`, `js/admin.js`.
- Ran the app end-to-end against the embedded dev database:
  - logged in as owner; `/admin/reports`, `/admin/overview`, `/admin/orders` (paginated) returned expected data
  - suspend → reinstate a seller; confirmed `user_suspended` / `user_reinstated` audit rows
  - confirmed admin accounts cannot be suspended (403)
  - inserted a temporary delivered order and verified totals, trend, category label, payouts,
    status breakdown and order item count computed correctly; then removed the temporary data.

### 8) Known limitation

- Monetary **refund** totals are not modeled (there is no refunds/ledger table). Dispute outcomes are
  recorded and counted (`openDisputes`, `resolvedDisputes`), but a per-refund amount would need a new table.


### 9) Launch-period monetization (no fees for 3 months)

Business decision: during a launch window Furnora charges **nothing** to sellers or buyers; subscriptions
(Basic/Pro/Premium) remain the only monetization and are shown as the product, but are free for now.
Implemented as a configurable window rather than a hard-coded switch so charging can be resumed later.

- **New setting** `platform_settings.launch_free_until` (date, `YYYY-MM-DD`), seeded once to **3 months from
  first migration**. A past date re-enables charging immediately.
- **`getSettings()`** now returns `launchFree`, `launchFreeUntil` and `effectiveCommissionRate` (0 during launch);
  the configured `commissionRate` is preserved so the admin form is not overwritten with 0.
- **Orders**: during launch `commission = 0`, `net_payout = subtotal`, and sellers' `free_sales_used` counter is
  **not** consumed (so the 3 free sales still apply after launch). COD wallet commission debit is skipped.
- **Subscriptions**: `POST /plans/upgrade` is free during launch — no wallet check/debit; the plan is still set,
  `plan_status = 'active'`, and `plan_expires_at` is set to the end of the launch window.
- **Promotions**: free during launch (no wallet requirement, no debit, promotion recorded at price 0).
- **Photo-to-3D**: extra conversions beyond the plan allowance are free during launch (`credit_source =
  'launch_free'`); no wallet charge.
- **Public config** (`GET /config`): exposes `launchFree`, `launchFreeUntil`, `configuredCommissionRate`,
  effective `commissionRate`/prices, and plans with `price = 0` plus `regularPrice` while launch is active.
- **Admin**: Commission & plans tab shows the window status, a **Free launch period ends** date field, and lets
  admins change it; `PUT /admin/settings` validates `launchFreeUntil` as a date.
- **Frontend copy**: pricing, signup, add-listing and seller dashboard now describe the launch offer instead of
  the 7% commission; plan cards show “Free during launch”.

Verification: `node --check` on `server/routes/marketplace.js`, `js/seller.js`, `js/pricing.js`, `js/admin.js`;
restarted the dev server (migration seeded `launch_free_until` = 3 months out) and confirmed via API:
`/config` reports `launchFree: true`; a temporary user upgraded to Pro with **wallet 0** and **no wallet
transaction**, `planStatus: active`, `planExpiresAt` = launch end; setting the date to the past flipped
`launchFree` false and `commissionRate` back to 0.07, then restored. Temp user removed afterwards.

### 10) Buyer/seller auth flow + required address (bug fix)

- **Bug**: buyer sign-up failed because `createBuyer` requires `phone` and `city`, but `signup.html` had no phone field and hid the address inside an optional
  `<details>`; server validation errors pointed at fields that weren't on the form, so the submit appeared to do nothing.
- **Role choice**: `signup.html` and `login.html` now start with a buyer/seller chooser. The choice (`?role=buyer|seller`) changes the
  heading, copy, submit label and visible fields, and is remembered when switching between sign-in and sign-up.
- **Buyer sign-up** (`/auth/register/buyer`) now collects and **requires** phone, street address, city, postal code and country (DOB stays optional).
  `server/routes/auth.js` enforces these and returns errors keyed to the actual form fields (`addressStreet`, `addressCity`, `addressPostal`, `residency`).
- **Seller sign-up** uses the same buyer account + address, with additional required store name, store city and store phone; after registration it calls
  `/marketplace/seller/onboard`, then redirects to `seller.html` (or `account.html` if the store upgrade did not complete).
- **Seller sign-in** uses the same credentials; after login the role choice sends sellers to `seller.html` (or `account.html` when not yet a seller) and
  buyers to the original `next` destination.
- The old “I want to sell” checkbox flow in `signup.html` was removed; `js/auth-pages.js` now owns role selection and onboarding. `js/seller.js`'s
  registration wrapper becomes a no-op because the checkbox is gone.
- Added `.auth__role*` styles (decision cards + buyer/seller tabs) in `css/pages.css`.

Verification: `node --check` on `server/routes/auth.js` and `js/auth-pages.js`; API-tested against the dev server — missing address fields returned
`400` with `addressStreet`/`addressPostal`/`residency`, a complete buyer payload returned `201`, and `/marketplace/seller/onboard` upgraded that account
to a seller. Temporary users were removed afterwards.
