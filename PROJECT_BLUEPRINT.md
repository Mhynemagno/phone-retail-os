# Mobile Retail OS — Project Blueprint

**Repository:** `mobile-retail-os`  
**Status:** Agreed product direction; implementation planning pending  
**Market:** Multi-branch mobile phone retailers in the UAE

## 1. Purpose and vision

Build a centralized, browser-based retail management platform for mobile phone stores. Replace manual Excel-based inventory and sales workflows, reduce the time employees spend identifying suitable phones for customers, and give management visibility into stock and financial performance across branches.

The system must connect inventory, product specifications, customer recommendations, comparisons, sales and branch transfers using a single consistent data model. It is not intended to be a full accounting ERP or payment processor in its initial release.

### Core objectives

- Receive and sell phones using IMEI, model numbers, SKUs or barcodes.
- Support both individual device tracking and quantity-based stock tracking.
- Identify phones and enrich their specifications through external product data when available.
- Recommend in-stock phones based on customer budget and intended usage.
- Compare phones with understandable strengths, weaknesses and trade-offs.
- Record sales, discounts, payment methods, VAT and acquisition costs.
- Track stock transfers and centralized branch-level performance.
- Maintain a reliable history of inventory and financial transactions.

## 2. Architectural decisions

Use a modular monolith: one Next.js application, one repository and one Supabase PostgreSQL database per environment. Keep business domains separated in code, but do not introduce microservices, a separate API server, Redis, Kubernetes or a vector database without a demonstrated need.

| Layer | Preferred technology |
|---|---|
| Application | Next.js App Router, TypeScript |
| UI | Tailwind CSS, shadcn/ui, Lucide React |
| Forms and validation | React Hook Form, Zod |
| Server/client state | TanStack Query where useful; Zustand for POS/session state |
| Tables and charts | TanStack Table, Recharts |
| Database | Supabase PostgreSQL, SQL migrations, generated TypeScript types |
| Authentication | Supabase Auth |
| Authorization | PostgreSQL Row Level Security (RLS), server-side checks |
| Business transactions | PostgreSQL functions/RPC, PL/pgSQL |
| Storage and live updates | Supabase Storage and Realtime where needed |
| Camera scanning | `@zxing/browser`; optional native BarcodeDetector |
| Physical scanning | USB/Bluetooth keyboard-wedge scanner |
| Label generation | react-barcode, qrcode if needed |
| Excel migration/export | ExcelJS |
| Optional AI | Vercel AI SDK with structured outputs |
| Testing | Vitest, Playwright, database integration tests |
| Hosting and CI/CD | Vercel, GitHub Actions, Supabase |

Use the Supabase client and SQL directly initially; Prisma is not required. Keep secrets and paid provider credentials server-side. Never expose the Supabase service-role key to browsers. Use separate development and production projects, credentials, databases and deployment environments. Prefer managed services and minimal operating overhead.

## 3. Inventory model

### Product identity hierarchy

Separate the following concepts:

1. **Product model:** brand, model name, shared specifications, manufacturer model numbers and relevant regional differences.
2. **Product variant / SKU:** sellable configuration such as RAM, storage, color, region or condition; pricing and stock are associated with the SKU.
3. **Physical device:** one individually tracked phone with its own identifiers, acquisition cost, stock status and current location.

A model number or TAC alone may not identify RAM, storage, color or regional variant. Require confirmation when lookup is ambiguous. Store specs with source and verification date; allow variant-level overrides for differences.

### Two tracking methods

| Method | Behavior |
|---|---|
| `SERIALIZED` | Each physical phone has an individual device record; stock changes by one per confirmed device. IMEI and/or serial identifiers are checked for duplicates. |
| `QUANTITY` | Each SKU has stock quantities per branch; scanning a matching barcode/model identifier adds or removes one unit per intentional scan. Bulk quantity input is also supported. |

Samsung is expected to use serialized tracking initially based on the store's reported packaging workflow. Other brands may use quantity tracking when individual identifiers are unavailable. Do not hardcode tracking rules by brand; configure them per SKU/product. Validate actual packaging samples before rollout.

A dual-SIM phone with IMEI 1 and IMEI 2 represents one physical device, not two units. Maintain a separate device identifier table with uniqueness constraints across branches within the organization. Validate IMEI format and checksum where applicable; preserve leading zeros by storing identifiers as text. Existing devices must be handled through appropriate transfer/return workflows, not re-created as new stock.

## 4. Scanning and product lookup

Support Code 128, Code 39, EAN-13, UPC, QR and Data Matrix as appropriate to actual packaging. A barcode is a data carrier, not necessarily an IMEI. Determine the identifier type using known mappings, symbology, format and employee confirmation when ambiguous.

Preferred hardware for daily store operations: a USB or Bluetooth keyboard-mode 2D scanner. The application receives characters in a focused input and commits a scan on Enter. Provide camera scanning over HTTPS for mobile users and manual entry as fallback. Prevent repeated camera-frame reads from incrementing quantities inadvertently while allowing deliberate repeated scans of identical SKUs. Show audible/visual success and error feedback and a reviewable scan list.

### Local-first lookup flow

```mermaid
flowchart TD
    A[Scan identifier or enter manually] --> B[Normalize and classify identifier]
    B --> C[Search local catalog and device records]
    C --> D{Known product?}
    D -->|Yes| E[Resolve exact SKU]
    D -->|No| F[External lookup if available]
    F --> G[Employee verifies or creates product manually]
    G --> H[Save approved catalog mapping]
    H --> E
    E --> I[Apply receiving or sales workflow]
```

- IMEI: use the first eight digits (TAC) for model identification where supported; the full IMEI identifies the individual device.
- Model number/GTIN: resolve through local aliases or an external product catalog.
- Potential providers to evaluate: GSMA Device Database, HiCellTek, MobileAPI.dev, Open Icecat and official manufacturer data. No provider is selected or guaranteed yet.
- Verify API coverage for UAE variants, accuracy, commercial licensing, caching rights, limits and cost with actual store samples.
- Cache approved data and identifier mappings locally where licensing allows. Do not call a paid lookup on every scan.
- Send only the TAC instead of a full IMEI to third parties when possible. Keep device identifiers restricted and avoid exposing them in logs.
- Manual product creation and existing-product transactions must remain available when external APIs are down.
- If no usable identifier is present, optionally print an internal SKU barcode. If unit-level tracking is needed, generate a unique internal device label instead.

## 5. Stock receiving workflow

```mermaid
flowchart TD
    A[Select branch and receiving session] --> B[Select supplier and purchase reference]
    B --> C[Scan item and resolve SKU]
    C --> D{Tracking method}
    D -->|Serialized| E[Capture device IMEI or serial and check uniqueness]
    D -->|Quantity| F[Add one per intentional scan or enter quantity]
    E --> G[Review batch and acquisition costs]
    F --> G
    G --> H[Confirm receipt atomically]
    H --> I[Update branch stock and movement ledger]
```

A receiving session supports continuous scanning of multiple phones before committing the batch. Allow reviewing counts, removing mistaken scans, capturing supplier/invoice references and entering purchase costs. Draft scans must not increase sellable stock until committed. Provide clear duplicate and invalid-identifier errors. Allow authorized stock counts and corrections with mandatory reasons; never silently overwrite quantities.

## 6. Smart Sales Assistant

An employee enters a customer's budget (AED), intended usage and optional preferences such as brand, storage or battery requirements. The system returns ranked phones that are actually available in the selected branch and within budget, showing verified specifications, current selling price, stock and reasons for the recommendation. Optionally show other branches separately; do not present their stock as locally available.

### Recommendation approach

1. Apply hard filters using PostgreSQL: branch availability, budget, required features and selected brand.
2. Rank eligible products using a transparent, configurable weighted scoring algorithm.
3. Explain the relevant trade-offs using verified product data.
4. If nothing matches, explain why and optionally show separately labeled alternatives outside the budget or in other branches.

| Usage | Ranking considerations |
|---|---|
| Browsing/social media | Processor, RAM, battery, connectivity |
| Gaming | Chipset/GPU, RAM, display refresh rate |
| Photography | Sensor, stabilization, video, credible camera performance evidence |
| Business | Battery, storage, connectivity, software support |
| Everyday use | Price, performance, battery |
| Video consumption | Screen, resolution, battery |
| Accessibility/elderly users | Display size, accessibility features, battery |

Start with deterministic scoring. Scores and weights must be configurable and validated; missing specifications must not be fabricated or treated as proven weaknesses. Later, optionally add natural-language input such as “AED 300 for WhatsApp, Facebook and YouTube.” An LLM can extract structured preferences and explain the ranked results, but must never invent prices, specifications, stock or make inventory changes. No AI dependency is needed for MVP.

## 7. Phone comparison

Allow employees to select two or three SKUs from recommendations or inventory and compare them side by side. Include price, local availability, chipset, RAM, storage, battery, display, cameras, connectivity, software support and other verified attributes.

Generate clear strengths, weaknesses and use-case-specific trade-offs with deterministic rules first and optional AI explanations later. Do not assume more megapixels means better camera quality or battery capacity alone means longer battery life. Indicate unknown or unverified data explicitly. Preserve the customer's budget and intended usage when explaining which phone is more suitable.

## 8. Point of sale and sales recording

```mermaid
flowchart TD
    A[Select active branch and cashier] --> B[Scan IMEI or SKU barcode]
    B --> C[Validate availability and add to cart]
    C --> D[Apply permitted discounts]
    D --> E[Record payment method and reference]
    E --> F[Calculate VAT and final total]
    F --> G[Confirm sale atomically]
    G --> H[Deduct stock and record sale and payment]
    H --> I[Generate receipt and update reporting]
```

For serialized stock, sell the exact scanned device only if it is available at the active branch. For quantity-based stock, decrement the SKU quantity by the confirmed quantity. Prevent duplicate devices in the cart and overselling. A draft cart does not itself constitute a sale; validate stock again at completion.

Capture transaction ID, branch, employee, date/time, items, original selling price, discounts, net sales, VAT, gross total, acquisition cost snapshot and payment records. Support cash, card, Tabby, Tamara and configurable other methods, with split payments if required. Initially record payment method and external reference; do not process payments directly or imply a payment was verified by a provider unless it was. Track provider fees and settlement status as needed.

Discount permissions and maximum limits must be enforced server-side. Returns and voids must generate reversing records and stock movements, not delete historical sales. Returned devices must be inspected before being made sellable again.

### VAT and profitability

Assume ordinary UAE retail VAT-inclusive pricing for the initial design; standard VAT is generally 5% for taxable supplies by registered businesses. Confirm actual tax registration, invoice requirements, exemptions and any e-invoicing obligations with the business/accountant before production. Configure organization tax settings and store the applied rate on each sale line. Do not hardcode different rates per emirate.

For VAT-inclusive prices:

```
Gross total = selling price - discount
Net sales = gross total / (1 + VAT rate)
VAT amount = gross total - net sales
Gross profit = net sales - cost of goods sold
Contribution after payment fees = gross profit - payment processing fees
```

Example: AED 39 inclusive of 5% VAT = AED 37.14 net sales + AED 1.86 VAT. Do not simply subtract 5% of AED 39. Use exact decimal money arithmetic, defined rounding rules and consistent invoice totals. Use acquisition cost excluding recoverable VAT where applicable. Preserve historical cost, price, discount and tax snapshots. Use individual device acquisition costs for serialized inventory and an agreed consistent costing method (weighted average or FIFO) for quantity-based inventory. True net profit requires operating expenses and is outside the initial sales margin calculation.

## 9. Branch transfers

All stock, receiving sessions, sales and movements must be branch-aware from day one, even if the pilot has only one branch. Maintain an organization-wide catalog and branch-specific availability and pricing where necessary.

```mermaid
flowchart LR
    A[Requested] --> B[Approved and reserved]
    B --> C[Dispatched / In transit]
    C --> D[Destination verifies receipt]
    D --> E[Received / Available]
    D --> F[Partially received]
    F --> D
```

Source employees request/approve transfers, reserve stock, scan and dispatch the exact serialized devices or quantities. Dispatch removes the stock from the source's on-hand balance and places it in transit. Destination employees verify received items and confirm quantities or IMEIs; only received and accepted stock becomes available there. Handle partial receipts, discrepancies, cancellations before dispatch and controlled reversals after dispatch. Never make in-transit stock sellable at either branch. Transfers preserve acquisition costs and do not count as retail sales.

## 10. Business Central (internal management module)

Provide a centralized operational dashboard (not a requirement to integrate Microsoft Dynamics 365 Business Central). Owners can view all branches; managers see authorized branches. Reports should use consistent definitions and allow date/branch/product filters.

Key metrics: net and gross sales, VAT collected, gross profit and margin, units sold, inventory value at cost, stock availability, best-selling models and brands, slow-moving products, stock aging, low stock, pending transfers, employee sales, discounts, payment method breakdown, payment fees and daily cash reconciliation. Track returns and cancellations correctly. Revenue by branch should be based on the selling branch, not the receiving branch. Use Asia/Dubai for business dates and store timestamps consistently, preferably in UTC.

## 11. Conceptual database design

This is a conceptual entity list, not a finalized schema. Claude should refine relationships, constraints, indexes and RLS before implementing migrations.

| Entity | Responsibility |
|---|---|
| organizations | Company settings, tax configuration |
| branches | Store locations |
| profiles, branch_memberships | Employees, roles, branch access |
| brands, product_models | Product catalog and specifications |
| product_variants | Sellable SKU configurations and tracking method |
| product_identifiers, device_tacs | Catalog identifier aliases and TAC mappings |
| branch_prices | Optional branch-level price overrides |
| device_units, device_identifiers | Physical units, IMEIs, serials, status and location |
| branch_inventory | Current stock balances, reservations |
| inventory_movements | Append-only inventory movement ledger |
| suppliers | Supplier records |
| purchase_receipts, purchase_receipt_items | Receiving batches and acquisition costs |
| sales, sale_items | Sales and historical item/financial snapshots |
| payments | Payment method, amount, reference and fees |
| stock_transfers, stock_transfer_items | Transfer workflow and item tracking |
| audit_logs | Sensitive actions, actor, reason and timestamps |

Add relational links for serialized sale/receipt/transfer items, returns and stock adjustments as needed. Model many-to-one device identifier relationships so multiple IMEIs map to one device. Include organization scoping consistently in tenant-owned tables; use foreign keys and constraints to prevent cross-organization references. Enforce unique stock rows for branch/SKU and identifier uniqueness across the organization. Derive available stock from on-hand stock minus reservations; exclude in-transit and damaged/quarantined devices.

### Inventory ledger and transactional integrity

Maintain a current stock balance for fast reads and an append-only ledger for audit and reconciliation. Update both together with the underlying business document in one database transaction. For serialized stock, device status/location and aggregate counts must remain consistent. No unrestricted direct client edits to stock balances.

Example operations (names illustrative): `receive_stock`, `complete_sale`, `process_return`, `void_sale`, `request_transfer`, `approve_transfer`, `dispatch_transfer`, `receive_transfer`, `adjust_stock`.

Implement authorization checks, row locking or equivalent concurrency controls, nonnegative quantity constraints, unique identifiers and idempotency keys. If two cashiers attempt to sell the last available unit, only one can succeed. Retrying a successful request must not add stock or create another sale. Transfers and partial receipt operations must also be idempotent. Realtime is a UI convenience, not the correctness mechanism. Test reconciliation between the ledger, balances and device records.

## 12. Access control and security

| Role | Responsibilities |
|---|---|
| Owner/admin | All authorized branches, analytics, settings, staff and financial information |
| Branch manager | Assigned branch operations, approvals, adjustments, permitted financial reports |
| Salesperson | Local stock, recommendations, comparisons, checkout and limited discounts |
| Stock clerk | Receiving, counts, authorized transfers and stock management |

Enforce organization/branch access through RLS and server/database-side authorization, not just frontend visibility. Protect acquisition cost and profit data from users without permission (including API responses). Carefully secure privileged RPC functions, grants and search paths. Audit sensitive operations. Restrict access to IMEIs and avoid unnecessary customer personal data collection. Use authenticated employee accounts rather than shared logins.

## 13. Existing Excel migration and operational reliability

Import the existing catalog and inventory through a staged preview with column mapping, normalization, SKU resolution, duplicate detection and an error report. Establish opening balances per branch through audited opening movements; do not invent missing IMEIs or historical costs. Reconcile against physical stock before go-live. Support Excel/CSV exports for reporting and business continuity.

Use HTTPS, backups and tested restoration procedures, error monitoring, migration review, and development/staging data separated from real customer/device records. MVP is online-first; offline sales synchronization is not part of the agreed scope. Define a manual outage procedure and reconciliation workflow before live rollout. Evaluate production load with realistic concurrent transactions.

## 14. Development sequence and scope

This sequence expresses priorities, not a deadline or a finalized page list.

1. **Foundation:** repository, Supabase environments, migrations, authentication, permissions, branch-aware model and Excel import design.
2. **Inventory:** catalog, variants, local lookup, physical/camera scanning, receiving, duplicate protection, movement history and adjustments.
3. **Sales assistance:** verified specs, budget/use-case filtering, ranking and comparison.
4. **POS:** cart, sales recording, VAT, discounts, payment methods, stock deductions, receipts and returns.
5. **Multi-branch:** reservations, transfers, in-transit stock and discrepancy handling.
6. **Management:** dashboards, reporting, reconciliation, security tests and pilot rollout.

Branch awareness and transaction integrity are foundational, not deferred to later phases. Optional future scope: AI natural-language assistant, direct payment integrations, deeper accounting, advanced analytics, offline support and other retail categories. Do not implement these by default.

## 15. Hosting and cost approach

Use Vercel for the web application and Supabase for backend services. Use the developer's own domain or deployment URL for a permitted prototype; use the retailer's existing domain for production when approved. Vercel Hobby is for personal non-commercial usage, so confirm appropriate terms for a commercial pitch/deployment; do not assume free hosting is permitted for client operations. A paid commercial plan and Supabase Pro are preferred for production reliability and backups. Earlier illustrative base estimate: USD 45/month (~AED 165), excluding API fees, taxes, seats and usage overages; confirm actual prices and limits before purchase. Minimize external API calls through local catalog reuse.

## 16. Pitch demonstration and acceptance scenarios

Use fictional/sample inventory (approximately 20–30 models and three sample branches) rather than real business data unless authorized.

- Receive a Samsung device via IMEI; the stock increases by one and a duplicate scan is rejected.
- Record both IMEIs of a dual-SIM unit without creating a second device.
- Receive multiple quantity-tracked Xiaomi units by intentional scans; stock increases by the correct quantity.
- Enter a customer budget of AED 300 and browsing usage; recommendations contain eligible in-stock products and correct prices.
- Compare two available phones and explain their trade-offs using known specifications.
- Record a discounted sale paid through Tabby with VAT; stock, movement history and sales reporting update exactly once.
- Transfer stock to another branch; it is unavailable during transit and becomes available only after confirmed receipt.
- Verify that simultaneous sales of the last unit cannot oversell, retries are safe and unauthorized users cannot access another branch or restricted financial data.

## 17. Open decisions and validation before implementation

- Obtain representative retail boxes, barcodes, IMEIs/model numbers and existing Excel inventory; confirm scanning hardware and which products require individual tracking.
- Test external APIs and their rights to use/cache specs commercially; select providers only after coverage and cost evaluation.
- Confirm business tax registration, VAT and invoice requirements, returns, discount permissions, costing method, payment recording/settlement, and transfer approval rules.
- Confirm branch count, employee concurrency, product volume, outage expectations, backup requirements and production hosting budget.
- Decide detailed navigation, pages, layouts, component architecture, database schema, migrations, tests and implementation milestones with Claude Code.

## 18. Handoff instructions for Claude Code

Treat this blueprint as the agreed product direction. First inspect the repository and actual Supabase environment access. Propose an implementation plan, domain boundaries, route/page structure, database schema, migration sequence, RLS strategy and tests before writing substantial code. Flag conflicts or assumptions rather than silently changing business requirements. Preserve serialized and quantity-based inventory behavior, local-first lookup, branch awareness, transactional stock integrity and grounded recommendations. Do not create or modify production infrastructure or run destructive migrations without explicit approval. Update this document or a decision log when material product or architecture decisions change.
