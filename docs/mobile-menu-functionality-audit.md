# Mobile App Menu & Functionality Audit

**Scope:** Expo / React Native customer app  
**Audit state:** Static source review plus focused automated tests. No production API, customer data, store build, or physical-device validation was performed in this audit.  
**Last updated:** 10 December 2026

## How to read the status

| Status | Meaning |
| --- | --- |
| **Implemented — code verified** | A route and its UI/flow exist in source. This is not a claim that it was exercised on a live customer account. |
| **Automated coverage verified** | A focused test exists and was run successfully during this audit. |
| **Needs live E2E verification** | Requires an authenticated app build connected to the intended backend/database before it can be declared production-complete. |
| **Freeze action needed** | Known cleanup, regression test, or design/build task before final product freeze. |

## Architecture used for customer-specific app variants

The app is intentionally configurable per customer rather than being a single fixed UI.

- `/app-visible` controls visibility, page versions, Home section order, bottom-nav style/order, Drawer items, profile options, scheme-type visibility, languages, and feature flags.
- Visibility data is held in the global store and reused while its cache is valid.
- Home selection supports configuration-driven versions and sections; dashboard, rewards, schemes, login, and KYC also expose version/enable flags.
- Shared reference data is cached with in-flight request deduplication: current rates, schemes, branches, about page, and app configuration.
- The Home bundle is also stored in the global state for reuse.

This design is appropriate for multiple customers. A customer configuration must be validated as a whole: hide flags, tab order, center tab, allowed scheme types, and route access must agree.

## Primary navigation

| Menu | Purpose / flow | Configuration | Current evidence | Status |
| --- | --- | --- | --- | --- |
| Home | Customer landing page; rates, posters, quick actions, schemes, savings, support, and other sections. | Home version and individual Home sections are API-configurable. | Code verified. Menu navigation test passed. | Implemented — code verified; needs configuration-matrix E2E test. |
| Savings / My Schemes | Show customer investments and scheme cards; access details, payments, missed-payment information, and joins. | Tab visibility and scheme types are configurable. | Scheme screens and enhanced cards exist; recent TypeScript check previously passed. | Implemented — code verified; needs authenticated E2E test. |
| Quick Join | Begin a new scheme join flow. | Tab visibility; may be the center tab. | Route and cached scheme/branch loading exist. | Implemented — code verified; needs end-to-end join/payment test. |
| Dashboard | Customer dashboard when enabled. | Controlled by dashboard visibility/version flags; may replace Quick Join as centre item. | Route and dynamic tab selection exist. | Implemented — code verified; needs enabled/disabled customer-config test. |
| Rewards | Customer reward area and history. | Rewards tab visibility and version flags. | Routes exist. | Implemented — code verified; needs reward-data E2E test. |
| Profile | Account/profile settings. | Profile subfeatures are individually visibility-controlled. | Route exists. | Implemented — code verified; needs profile-option matrix test. |
| Notifications | Open notifications from Home and notification routes. | Not identified as visibility-controlled in the audited route. | Route exists. | Implemented — code verified; needs live push/deep-link test. |

## Side Drawer menu

| Menu | Purpose / flow | Visibility rule | Current evidence | Status |
| --- | --- | --- | --- | --- |
| Refer & Earn | Referral and earning flow. | `showSideReferEarn` | Drawer route exists. | Implemented — code verified; needs authenticated E2E test. |
| Tickets & Enquiries | Create/view support tickets. | `showSideTickets` | Drawer route exists. | Implemented — code verified; needs create/update ticket E2E test. |
| Gifts | View gifts allocated to the customer. | Both `showSideGifts` and `showGifts` | Drawer visibility test passed. | Automated coverage verified; needs live allocation/handover E2E test. |
| Offers | View available offers. | `showSideOffers` | Drawer route exists. | Implemented — code verified; needs API/content E2E test. |
| Our Stores | Store/branch discovery. | `showSideStores` | Drawer route exists; branches use shared cache. | Implemented — code verified; needs map/location-device test. |
| Contact Us | Contact and support details. | `showSideContactUs` | Drawer route exists; about content uses cache. | Implemented — code verified; needs customer-data content check. |
| FAQ | FAQ/help screens. | `showSideFaq` | Drawer route exists. | Implemented — code verified; needs content and back-navigation test. |
| Privacy Policy | Privacy-policy screen. | `showSidePrivacy` | Drawer route exists. | Implemented — code verified; needs current-content verification. |
| Terms & Conditions | Terms screen. | `showSideTerms` | Drawer route exists. | Implemented — code verified; needs current-content verification. |
| Logout | Secure-store credential cleanup and route to login. | Always shown. | Source verified. | Implemented — code verified; needs login-after-logout E2E test. |

## Other implemented feature routes

These screens exist in the app route structure but are not all primary menus for every customer. Their access must be driven by customer configuration and role/eligibility rules.

| Feature | Purpose | Status |
| --- | --- | --- |
| Scheme catalogue / product details / calculator | Browse and compare schemes, then start an eligible join path. | Implemented — code verified; needs each scheme-type E2E test. |
| KYC | Capture/check customer KYC. | Implemented — code verified; needs approval/rejection E2E test. |
| Payment overview / web view / success / failure | Execute and display payment outcome. | Payment flow automated test passed; needs gateway sandbox/device E2E test. |
| Payment and booking history | Customer payment/booking records. | Implemented — code verified; needs data pagination and empty-state test. |
| Gold advance / old gold / bill payment | Customer financial/product-specific workflows. | Implemented routes found; needs feature-specific E2E verification before calling complete. |
| Lucky Draw | Eligible draw display and participation/result flow. | Implemented route found; needs active/inactive draw and winner-state E2E test. |
| Gifts | Customer gift allocation/status display. | Drawer visibility test passed; needs live allocation/handover test. |
| App visibility | Internal visibility/config route. | Route exists. | **Freeze action needed:** confirm this route is admin-only or excluded from production customer navigation. |

## Test evidence recorded in this audit

The following focused tests were run successfully:

| Area | Result |
| --- | --- |
| API cache and in-flight request deduplication | Passed |
| Menu navigation | Passed |
| Gift visibility in Drawer | Passed |
| Payment flow | Passed |

**Result:** 4 suites, 10 tests passed.

The test run produced test-environment warnings for Expo native modules and asynchronous React updates not wrapped by the test utility. They did not fail the tests or prove a customer-facing defect. They should nevertheless be cleaned up before calling the automated suite freeze-ready, so future real failures are not buried in warning noise.

## Freeze findings and required actions

### 1. Force-update check can create repeated API calls

The root layout checks for an app update when it mounts **and** triggers a forced check whenever navigation reaches Home or root. This may be intentional, but it can create avoidable calls during normal navigation.

**Freeze action:** keep one app-start check and add a short time-to-live / in-flight guard for later Home visits. Add tests for first load, repeated Home visits, and a real required-update response.

### 2. Drawer behavior has two paths

The app-level Drawer is the primary navigation drawer. The Home screen also contains a local modal Drawer fallback. This can be useful for resilience, but it is a duplicate navigation path.

**Freeze action:** test both Drawer paths on Android and iOS, confirm a menu item navigates once only, and decide whether the local fallback remains necessary.

### 3. Customer-configuration matrix needs automated coverage

The configuration system has many combinations: Home versions, tab style/order/centre item, dashboard vs Quick Join, scheme types, Drawer entries, profile entries, and language flags.

**Freeze action:** add a compact matrix test for at least:

1. Dashboard enabled and disabled.
2. Quick Join visible and hidden.
3. Every allowed centre-tab option.
4. One customer with each scheme type hidden.
5. All Drawer entries hidden, then selectively enabled.
6. Empty/failed visibility response using safe defaults.

### 4. Adaptive app icon is not safe for all launcher masks

Android launchers may apply round, square, squircle, or other masks. The current adaptive foreground composition includes a square card/background, so a round launcher can crop its edge artwork.

**Freeze action:** make a separate transparent adaptive-foreground PNG with the logo/seasonal design entirely inside a generous central safe area. Keep the brand background in the adaptive-icon background layer. Keep a separate square icon for iOS and older Android devices. Verify round and square launchers with a preview/production build; a native rebuild is required for icon changes.

### 5. Live end-to-end verification remains required

Static source and unit tests do not prove production API contracts, payment gateway handoff, device permissions, push navigation, visibility configuration, or customer data.

**Freeze action:** run the release candidate against a non-production test customer and record results for login, KYC, each enabled primary tab, join/payment, missed payment, gifts, lucky draw, ticket, logout, and offline recovery.

## Recommended freeze order

1. Add the configuration-matrix and force-update deduplication tests.
2. Fix/clean test-environment warnings.
3. Apply adaptive-icon safe-area assets and build a device-test package.
4. Perform the customer configuration and authenticated release-candidate E2E checklist.
5. Mark only the verified customer/menu combinations as frozen.

## Sources inspected

- `src/common/components/navigation/CustomBottomBar.tsx`
- `src/common/components/navigation/DrawerContent.tsx`
- `src/hooks/useAppVisibility.ts`
- `src/utils/apiCache.ts`
- `src/store/global.store.ts`
- `src/app/_layout.tsx`
- `src/app/(app)/_layout.tsx`
- `src/app/(app)/(tabs)/_layout.tsx`
- `app.config.ts`
- Focused Jest tests under `src/__tests__/`
