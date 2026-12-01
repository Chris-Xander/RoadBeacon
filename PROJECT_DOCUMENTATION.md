# RoadBeacon — Project Documentation

**Last updated:** 2026-12-01  
**Version:** 0.4.3  
**Scope:** Greenfield RoadBeacon UG Legon pilot. OrderBeacon is reference only; no shared Firebase project, Paystack account, credentials, secrets or domain.

This is the **single source of truth** for how RoadBeacon is built. It must be updated alongside every code, configuration, rule, script or infrastructure change.

---

## 0. Maintenance policy

### Rule

Every future change must update this file in the same pass as the code change.

At minimum, update:

1. **Section 20 — Change log** with a new dated entry.
2. The section that describes the changed behaviour, data model, rule, script, environment variable or deployment step.
3. **Section 18 — Known issues / deferred work** if the change fixes, adds or postpones something.
4. **Section 19 — Decisions log** if the change is architectural or product-level.
5. **Section 15 — Verification** if the change affects how the project is tested.

### Change-log entry format

```md
### YYYY-MM-DD — Short title

- **Area:** UI / backend / rules / infra / docs / test
- **Files:** `path/to/file`, `path/to/other`
- **Change:** What changed and why.
- **Behaviour:** What the user or operator now sees.
- **Verified by:** `npm test`, `npm run smoke`, manual steps, build, etc.
```

Do not commit code changes without this document being current unless the user explicitly asks to skip documentation.

---

## 1. Executive summary

RoadBeacon is a campus ride-sharing and live vehicle-tracking pilot for the University of Ghana, Legon.

The current build is a local-first React/Vite app backed by Firebase emulators. It supports:

- Rider and driver signup with server-assigned roles.
- One email = one account only.
- One active ride per rider account.
- Shuttle, shared cab, campus mobility and solo cab ride modes.
- Fixed per-seat pricing for shared rides and flat pricing for solo cab.
- Passenger-safe ride tracking via a public mirror.
- Driver-only ride request mirror.
- Paystack test-mode payment intent with locked fare quotes.
- Platform-only fare rules.
- Optional QR boarding with an always-available in-app Pay/confirm path.
- Cash fallback recorded by the driver when offline.
- Live vehicle GPS and rider pings in Realtime Database.
- Broadcast/claim dispatch: the rider sends a ride type only; every eligible online driver receives an offer and the first valid claim wins.
- No rider-side or client-side driver preselection; raw `rides` remains admin-only.
- MapLibre map with live-only driver markers at real GPS coordinates, road-snapped route/ping overlays, route line and route/run markers.
- No-map ride planner with **Where we headed?** search, a right-side arrow that confirms the destination and then the current location/GPS, and all three ride products.
- Map-first rider flow: Requesting → Found a driver → Trip started → Heading to destination → Pay/complete.
- Map-first driver flow: broadcast offer/claim, solo detail-aware accept/reject, shuttle “I'm in”, trip start, cash confirm and completion.
- Sticky draggable bottom sheets that default low so the map stays visible.
- Native top-layer confirmation dialogs for trip start and ride end; each is keyed per ride and shown once.
- Driver payout moved out of the map into Settings.
- Profile icon opens its own page with the last 5 trips/jobs, separate from Settings.
- Ended requests leave the ride sheet immediately and live only in profile history; there is no repeated countdown.
- Compact colour-coded toasts: sent/started/completed are green, cancelled/declined are red, all auto-dismiss after 4 seconds.
- Always-visible online vehicle icons, snapped to a local campus road loop and animated smoothly with reduced-motion support.
- Multi-tab accounts using browser-session persistence.
- Clear user-facing errors.

### Product invariants

These must not be broken:

| Invariant | Detail |
| --- | --- |
| Separate identity | RoadBeacon must never reuse OrderBeacon Firebase projects, Paystack accounts or secrets. |
| Server-set fares | Only platform admins can set fares, through backend callables. |
| Fixed platform fee | GHS 0.80 (80 pesewas) per paying passenger/seat, never GHS 8.00. |
| Pay before completion | Payment is confirmed before a started trip can be completed; the Paystack processing fee is shown before payment. |
| QR is optional | The in-app Pay button and cash confirmation path must always remain available. |
| One email one role | An email cannot create both rider and driver accounts. |
| One active ride | A rider cannot hold multiple active ride requests. |
| One seat per shared ride | Shared rides are always fixed to 1 seat and charged per seat. |
| Broadcast dispatch | Riders never choose a vehicle; all eligible online drivers receive an offer and the first valid claim wins. |
| No driver preselection | `requestRide` writes `driverId: null` and `vehicleId: null`; client preselection is ignored. |
| Solo detail-aware claim | Solo cab offers include rider name, phone when available, pickup and destination for Accept/Reject. |
| Shuttle seat at pickup | A shuttle claim neither reserves nor counts a seat; only the driver's “I'm in” action increments it. |
| No stale ended request | A cancelled/declined ride leaves the sheet immediately and is kept only in profile history. |
| One-time confirmations | Trip-start and ride-end dialogs are keyed per ride/status and acknowledged once per browser session. |
| Live-only vehicle markers | A driver marker appears only at a real GPS coordinate broadcast by a signed-in, online driver; the client never invents or animates vehicle positions. |
| Passenger-safe reads | Riders read `public_ride_tracking`, not raw `rides` or `ridePayments`. |
| No local KYC data | No Ghana Card numbers or selfies are stored in Firebase; Paystack handles KYC. |
| Docs follow code | This file is updated with every change. |

---

## 2. Current state

### Milestone

Foundation, backend rules, payment scaffolding, Uber-like ride flow, broadcast/claim dispatch, road-only routes, one-time dialogs and pilot UI are implemented. Local emulator verification passes after the v0.4.3 live-only map-marker cleanup.

### Current environment

- Demo project: `demo-roadbeacon`
- `VITE_USE_EMULATORS=true`
- `VITE_EMULATOR_HOST=auto` — the Web SDK connects to the same hostname the app was opened with.
- All emulator services bind to `0.0.0.0`.
- Current LAN URL example: `http://10.19.100.58:5173/` (the IP can change without a config change).
- Local URL: `http://localhost:5173/`
- Rider planner: `/#/plan`, e.g. `http://localhost:5173/#/plan`
- Profile/history: `/#/profile`
- Settings/payout: `/#/settings`
- Admin URL: `/#/admin`, e.g. `http://localhost:5173/#/admin`

The demo project warning `Detected demo project ID "demo-roadbeacon"` is expected.

### Last verification results

| Check | Result |
| --- | --- |
| `node --check functions/index.js` | Passed |
| `npm test` | 5 tests passed in 2 files |
| `npm run smoke` | Passed after a forced Functions reload; ride/tracking `w7QG5WhaQ0Boi6qpax7H`; verified that going online creates no map position, that a real GPS broadcast is attributed to the signed-in driver, and that cleanup leaves no live locations or rider pings; two-driver broadcast, first claim, losing `taken` offer, second-claim rejection, fee assertion, shuttle seat, cash completion and cancel regression all verified |
| `npm run build` | Passed; large chunk warning only |
| Live-only map state | After `npm run smoke`, RTDB `liveLocations` and `riderPings` are both empty because test drivers are taken offline and their GPS/pings are removed |
| `http://localhost:5173/` | 200 |
| `http://10.19.100.58:5173/` | 200 |
| `http://localhost:5000/` | 200 |
| `http://10.19.100.58:5000/` | 200 |
| `http://10.19.100.58:9099/` | 200 |
| `http://10.19.100.58:8080/` | 200 |
| `http://10.19.100.58:4000/` | 200 |
| Built JS asset | Contains `auto`, `location.hostname`, `9099`, `8080`, `9e3`, `5001`, `Claim ride`, `Ride taken`, `Choose a ride`, `Total due`, `Recenter map on your ride` and `Back to ride planner`; no hard-coded `10.19.100.58`, `192.168.0.3`, `Request again in` or `Refresh fare` |
| Built CSS asset | Contains `.rb-dialog`, `::backdrop`, `prefers-reduced-motion`, `will-change:transform`, `rb-money` and `.rb-map-marker` absolute positioning |
| Headless 390×844 DOM/geometry check | Planner has no `UG Legon` and shows 3 horizontal product rows; rider has no top overlay strings or `Refresh fare`, sheet ratio `0.27`, 3 visible ride cards, absolutely positioned transformed markers, and hit-testable zoom-in/zoom-out/recenter/back controls |
| Auto-host headless check | Dev origins `localhost` and `10.19.100.58` resolved `activeEmulatorHost` to `location.hostname`; built Hosting origins `localhost:5000` and `10.19.100.58:5000` both logged in and reached `#/plan` with no auth/network error |
| Dev-served `/src/firebase/config.js` | Contains `location.hostname` and `auto`; no hard-coded LAN IP |

### Latest smoke-test identities

These UIDs change whenever emulator data is reset.

| Role | Email | UID |
| --- | --- | --- |
| Admin | `admin@roadbeacon.test` | `OAhNu2tlGzEKmm89uwKf31IrFOV2` |
| Rider | `rider@roadbeacon.test` | `H2Ef3js7kUwjgLF8RDqa0TWHBEco` |
| Shuttle driver | `driver@roadbeacon.test` | `zcuZnxUchnOBMA43h5mrqGICvxkN` |
| Second shuttle | `secondshuttle@roadbeacon.test` | `XwuLWCKBOaOrl6Lma8wAGr1eB52m` |
| Cab driver | `cabdriver@roadbeacon.test` | `hMxqK2pqmIAhRzmUUixeyqtZwW4P` |
| Solo rider | `solorider@roadbeacon.test` | `F33P76RL38fe5tGjKsc7XAv1glWk` |
| Reject rider | `rejectrider@roadbeacon.test` | `9vVsFN2WbNWnWa2zyr5UidkNX80P` |

All smoke-test passwords are `Pilot123!`.

Latest smoke IDs: shuttle ride/tracking `bS5KPPSGr7U6dhzlSYkA`, shuttle vehicle `t1DxnQA74BVDWUsLAk0q`, second shuttle vehicle `wdWQ3m0CEognqThspvqq`, cab vehicle `5o7N668VaQ21kucotMWv`.

### Working-tree state

At the time of writing, all RoadBeacon work is uncommitted. The latest commit remains `0f08693 First commit: Projects setup`. No commit or push has been made.

---

## 3. Repository map

```text
RoadBeacon/
├── .env                         Local web config; currently demo-roadbeacon
├── .env.example                 Template for real or local config
├── firebase.json                Hosting, Firestore, RTDB, Functions and emulator ports
├── firestore.rules              Firestore security rules
├── database.rules.json          Realtime Database security rules
├── index.html                   HTML shell, theme color, mobile status-bar color
├── package.json                 Root scripts and web dependencies
├── vite.config.js               Vite config; excludes MapLibre from dep prebundling
├── tailwind.config.js           Tailwind/PostCSS theme and custom utilities
├── src/
│   ├── App.jsx                  HashRouter, routes, lazy map screen, error boundary
│   ├── main.jsx                 React entry point
│   ├── index.css                Global white/amber theme, sheets, map marker CSS
│   ├── context/AppContext.jsx   Auth/session context
│   ├── firebase/config.js       Firebase init, emulator connections, per-tab persistence
│   ├── components/
│   │   ├── ErrorBoundary.jsx    Catches render errors
│   │   ├── ProtectedRoute.jsx   Role gates
│   │   └── ui/
│   │       ├── MapCanvas.jsx    Shared MapLibre canvas, road loop and smooth markers
│   │       ├── PlacePicker.jsx  Clickable place cards + map pin fallback
│   │       ├── RequestPopup.jsx White/amber broadcast offer and trip popup
│   │       └── primitives.jsx   Cards, sheets, native dialogs, toasts, alerts, driver card
│   ├── config/campusRoads.js    Local road loop, snapping and route path helpers
│   ├── config/rides.js          Shared ride products and default campus points
│   ├── features/                Feature barrels: auth, passenger, driver, bookings, tracking, places, maps, admin
│   ├── hooks/useAuth.js         Auth hook
│   ├── pages/
│   │   ├── Landing.jsx          Public landing page
│   │   ├── Login.jsx            Sign-in and role-based redirect
│   │   ├── Signup.jsx           Rider/driver signup
│   │   ├── PlanRide.jsx         No-map Uber-like planner and recent destinations
│   │   ├── RiderHome.jsx        Map-first rider request/ride flow
│   │   ├── DriverHome.jsx       Map-first driver popup/sheet controls
│   │   ├── ProfilePage.jsx      Profile and last 5 rider trips / driver jobs
│   │   ├── SettingsPage.jsx     Payout, payments and app settings
│   │   ├── AdminHome.jsx        Fares, places, roles, seed actions
│   │   ├── MapScreen.jsx        Standalone map view
│   │   └── NotFound.jsx         404 screen
│   ├── services/
│   │   ├── authService.js       Auth session hydration and callable signup
│   │   ├── rideService.js       Ride callables plus rider/driver history subscriptions
│   │   ├── vehicleService.js    Driver online/offline callable
│   │   ├── locationService.js   GPS watch and RTDB live-location subscription
│   │   ├── paymentService.js    Paystack/QR/cash/refund callables
│   │   ├── placeService.js      Place suggestions and subscriptions
│   │   ├── routeService.js      Shuttle routes and runs
│   │   ├── adminService.js      Admin-only callables
│   │   ├── search/index.js      Fuse.js place search
│   │   ├── firebase/index.js    Service barrels
│   │   └── location/index.js    Location barrels
│   └── utils/
│       ├── errors.js            Friendly error mapping
│       └── index.js             Shared helpers + tests
├── functions/
│   ├── index.js                 All Cloud Functions and backend business logic
│   ├── paystack.js              Paystack HTTP helper, signature check, fare breakdown
│   └── package.json             Functions dependencies and Node engine
├── scripts/
│   ├── emulators.cjs            Java-aware Firebase emulator launcher
│   ├── setAdminClaim.cjs        Trusted Admin SDK path for local platformAdmin claim
│   └── smokeTest.cjs            End-to-end emulator smoke test
└── PROJECT_DOCUMENTATION.md     This file
```

---

## 4. Architecture

### High-level flow

```text
Browser tabs
  React + Vite + Tailwind + MapLibre
        |
        | Firebase Web SDK
        v
Firebase Auth ----------- Firestore ----------- Realtime Database
  role claims              durable records       liveLocations
  per-tab sessions         mirrors               riderPings
                           driver_ride_offers    ridesMeta
                                                  vehicleDrivers
        ^
        |
Cloud Functions v2 (Node 22)
  signup, rides, payments, places, routes, GPS validation
        |
        v
Paystack API (test mode, RoadBeacon-only secret)
  checkout, subaccounts, webhooks, refunds
```

### Separation from OrderBeacon

| Resource | RoadBeacon value |
| --- | --- |
| Firebase project | Dedicated project required for production; local demo uses `demo-roadbeacon` |
| Paystack account | Dedicated test-mode account required; never reuse `PAYSTACK_SECRET_KEY` |
| Secret name | `ROADBEACON_PAYSTACK_SECRET_KEY` |
| Domain | Separate pilot domain to be configured later |
| Admin bootstrap | Trusted Admin SDK only; no client-side `platformAdmin` writes |

OrderBeacon was used only as a reference implementation.

### Tenancy

- `operators/{operatorId}` owns vehicles and driver membership.
- `driverProfiles/{uid}` links a driver to an operator and vehicle.
- Passengers are global under `users/{uid}`.
- `vehicles/{vehicleId}` carries `driverId`, `operatorId`, `type`, `capacity`, `status`, `occupiedSeats`, `reservedSeats` and `seatsFull`.

---

## 5. Environment and configuration

### Root `.env` variables

| Variable | Purpose |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | Web API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Auth domain |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project ID |
| `VITE_FIREBASE_STORAGE_BUCKET` | Storage bucket placeholder |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | FCM sender; push deferred |
| `VITE_FIREBASE_APP_ID` | Web app ID |
| `VITE_FIREBASE_DATABASE_URL` | RTDB URL; required even in emulator mode |
| `VITE_USE_EMULATORS` | `true` connects Web SDK to local emulators in **both** the Vite dev server and `npm run build` output served by the Hosting emulator |
| `VITE_EMULATOR_HOST` | `auto` uses `window.location.hostname`; a fixed bare host or URL overrides it for unusual setups |

Current local values:

```env
VITE_FIREBASE_PROJECT_ID=demo-roadbeacon
VITE_FIREBASE_DATABASE_URL=https://demo-roadbeacon-default-rtdb.firebaseio.com
VITE_USE_EMULATORS=true
VITE_EMULATOR_HOST=auto
```

`auto` resolves once at module load: `localhost` in a local browser, the current
LAN IP in a phone browser, and the Hosting emulator host when using port 5000.
An explicit value is still supported if the emulators live at a different
address from the page.

### Secrets

| Secret | Scope | Status |
| --- | --- | --- |
| `ROADBEACON_PAYSTACK_SECRET_KEY` | Cloud Functions | Not configured locally unless `functions/.secret.local` is added manually |
| `PAYSTACK_SECRET_KEY` | OrderBeacon | Must never be reused |

For local Paystack checkout testing, use a RoadBeacon test key in `functions/.secret.local`:

```env
ROADBEACON_PAYSTACK_SECRET_KEY=sk_test_...
```

Never commit this file or any live secret.

### Blaze requirement

| Action | Blaze required? |
| --- | --- |
| Run Firebase emulators locally | No |
| Deploy Firestore / RTDB rules | No |
| Deploy Hosting | No |
| Deploy Cloud Functions | Yes |
| `firebase functions:secrets:set` | Yes |
| Production Paystack webhook | Requires deployed Functions |

The local pilot therefore runs entirely on Spark-compatible features.

### Emulator data vs real Firebase console

Emulators are **local substitutes**, not proxies. When `VITE_USE_EMULATORS=true`, the Firebase Web SDK sends Auth, Firestore, RTDB and Functions calls to the local emulator ports. Nothing is forwarded to the real Firebase project, so the Firebase console stays empty. The `demo-` project ID is explicitly treated by Firebase as local-only.

View local emulator data in:

- `http://127.0.0.1:4000/auth`
- `http://127.0.0.1:4000/firestore`
- `http://127.0.0.1:4000/database`
- LAN equivalent: `http://10.19.100.58:4000/`

Local rules are loaded from `firestore.rules` and `database.rules.json` by the emulators. They only appear in the Firebase console after deploying rules to a real project:

```bash
firebase deploy --only firestore:rules,database
```

| Mode | `.env` | Where data lives | Console visible? |
| --- | --- | --- | --- |
| Local pilot | `VITE_USE_EMULATORS=true`, `demo-roadbeacon` | This machine's emulators | No |
| Real backend | Real project config, `VITE_USE_EMULATORS=false` | Real Firebase project | Yes |

A single app instance cannot simultaneously write the same Firestore call to both the emulator and the real project. Use separate env files/builds if both modes are needed. Real end-to-end signup/rides/payments also require deployed Cloud Functions, which need Blaze.

---

## 6. Local development

### Install

```bash
npm install
cd functions && npm install && cd ..
```

Firebase CLI:

```bash
npm install -g firebase-tools
firebase login
```

Java 11+ is required for Firestore and RTDB emulators. The Windows launcher `scripts/emulators.cjs` prepends this JDK to `PATH`:

```text
C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot
```

### Run

Terminal 1:

```bash
npm run emulators
```

Terminal 2:

```bash
npm run dev:host
```

Then open:

- `http://localhost:5173/`
- `http://10.19.100.58:5173/`
- `http://localhost:4000/` for Emulator Suite UI
- `http://localhost:5173/#/admin` for admin

`npm run dev` also works for local-only access.

For the built app served by the Hosting emulator at `http://localhost:5000/`, keep `VITE_USE_EMULATORS=true` when running `npm run build`. Before a real deployment, set it to `false` so the production bundle talks to the real Firebase project.

### Emulator ports

From `firebase.json`:

| Service | Host | Port |
| --- | --- | ---: |
| Auth | `0.0.0.0` | 9099 |
| Firestore | `0.0.0.0` | 8080 |
| RTDB | `0.0.0.0` | 9000 |
| Functions | `0.0.0.0` | 5001 |
| Hosting | `0.0.0.0` | 5000 |
| Emulator UI | `0.0.0.0` | 4000 |
| Vite | `::` | 5173 |

### LAN/phone testing

Use `npm run dev:host` and open `http://<current-LAN-IP>:5173/` on the phone.

`VITE_EMULATOR_HOST=auto` makes the Web SDK use `window.location.hostname` for Auth, Firestore, RTDB and Functions. Opening the app at `10.19.100.58:5173` connects to `10.19.100.58:9099/8080/9000/5001`; opening it at `localhost:5173` connects to `localhost` on those ports. If DHCP assigns a new IP, only the URL on the phone changes — no `.env` edit, rebuild or dev-server restart is required. A fixed `VITE_EMULATOR_HOST` still overrides this behavior when needed.

### Bootstrap local platform admin

Client-side admin bootstrap is forbidden. Use:

```bash
npm run admin:claim -- <uid>
```

This uses the Admin SDK to set:

```json
{
  "role": "platformAdmin",
  "platformAdmin": true
}
```

The user must sign out and sign in again so the claim is refreshed.

### Seed pilot data

Sign in as admin and open `/#/admin`:

1. Seed default fares.
2. Seed UG places.
3. Verify place coordinates with `adminUpsertPlace` or approve accurate suggestions.

Smoke test also seeds fares and places idempotently.

---

## 7. Identity and roles

### Roles

| Role | Value | Home route |
| --- | --- | --- |
| Rider | `rider` | `/rider` |
| Driver | `driver` | `/driver` |
| Operator | `operator` | `/driver` |
| Platform admin | `platformAdmin` | `/admin` |

### Signup rules

`signupRider` and `signupDriver`:

- Validate email, password and display name.
- Lowercase and trim email.
- Check both Firebase Auth and `users/{email}` before creating an account.
- Reject duplicate emails with friendly errors.
- Create the Firebase Auth user and set role claims server-side.
- Write the user profile to Firestore.

Driver signup also:

- Creates `operators/{operatorId}`.
- Creates `driverProfiles/{uid}`.
- Creates `vehicles/{vehicleId}` with the chosen vehicle type, capacity and registration.
- Stores `vehicleId` on the driver profile.

### Sessions

`src/firebase/config.js` uses `browserSessionPersistence` and exposes `authReady`. This allows different accounts in different tabs of the same browser, e.g. rider in one tab and driver in another.

`src/services/authService.js` hydrates sessions from:

1. Firebase Auth custom claims.
2. `users/{uid}` profile.
3. Fresh ID token result.

### Friendly errors

`src/utils/errors.js` maps Firebase and Functions error codes to human-readable messages. `ErrorBoundary` catches render-time crashes.

---

## 8. Data model

### Firestore collections

| Collection | Written by | Read by | Purpose |
| --- | --- | --- | --- |
| `users/{uid}` | Functions only | Self, platform admin | Profile, role, phone, vehicle link |
| `operators/{operatorId}` | Functions only | Owner, members, platform admin | Operator/team ownership |
| `driverProfiles/{uid}` | Functions only | Self, platform admin | Driver operator/vehicle link, online flag |
| `vehicles/{vehicleId}` | Functions only | Any signed-in user | Vehicle directory and capacity state |
| `fareRules/{ruleId}` | Platform admin callable | Signed-in users | Active fare, model, version |
| `places/{placeId}` | Admin callable | Public | UG pickup/destination catalog |
| `placeSuggestions/{id}` | Signed-in users | Submitter, admin | Admin-reviewed place suggestions |
| `routes/{routeId}` | Driver/admin callable | Signed-in users | Shuttle route definition |
| `shuttleRuns/{runId}` | Functions only | Signed-in users | Active/completed shuttle runs |
| `rides/{rideId}` | Functions only | Platform admin only | Raw ride record |
| `driver_ride_requests/{rideId}` | Functions only | Assigned driver only | Safe driver-facing ride card for the claim winner |
| `driver_ride_offers/{offerId}` | Functions only | Matching driver only | Broadcast offer state (`offered`, `accepted`, `taken`, `declined`, `cancelled`) |
| `rideQuotes/{quoteId}` | Functions only | Owning passenger only | Locked fare quote |
| `ridePayments/{paymentId}` | Functions/webhook | Platform admin only | Payment records |
| `public_ride_tracking/{trackingId}` | Functions only | Public read by design | Passenger-safe ride mirror |
| `boardingTokens/{tokenId}` | Functions only | Passenger and assigned driver | QR boarding tokens |
| `refunds/{refundId}` | Functions only | Passenger or admin | Refund state |
| `audit_logs/{logId}` | Functions only | Platform admin only | Audit trail |
| `payment_logs/{logId}` | Functions only | Platform admin only | Paystack/raw payment logs |

### Public tracking mirror

`public_ride_tracking/{trackingId}` is readable without auth by design. It must never contain payment secrets, raw phone numbers, Ghana Card data or selfies.

Important fields:

```text
trackingId, rideId, passengerId
vehicleId, vehicleType, rideMode, requestedSeats
passengerName, driverName, vehicleRegistration
rideTypeLabel, arrivalEtaMinutes, capacity, effectiveOnboard
origin, destination, originName, destinationName
status, paymentStatus, pickupConfirmed, minimalRequest
tripStartedAt, startedBy
lastUpdated
```

The `passengerId` and `lastUpdated` fields allow the rider screen to restore the latest active ride after reload:

```js
query(collection(db, 'public_ride_tracking'), where('passengerId', '==', passengerId))
```

### Driver request mirror

`driver_ride_requests/{rideId}` contains:

```text
rideId, driverId, passengerId
passengerName, passengerPhone
driverName, driverPhone, vehicleRegistration
vehicleId, vehicleType, rideMode
rideTypeLabel, arrivalEtaMinutes
requestedSeats, reservedSeatCount
seatCounted, pickupConfirmed, minimalRequest
tripStartedAt, startedBy
origin, destination, originName, destinationName
status, paymentStatus, cancellationSide
createdAt, updatedAt
```

This gives the claim-winning driver the rider name, phone when available, pickup and destination without exposing raw `rides`. Before a claim, drivers read only their own `driver_ride_offers/{rideId}__{driverId}` document. Solo offers carry the same rider identity fields; shuttle/shared offers are minimal by design.

### Realtime Database paths

| Path | Writes | Reads | Purpose |
| --- | --- | --- | --- |
| `liveLocations/{vehicleId}` | Owning driver via `vehicleDrivers` ownership check | Any authenticated user | Current real GPS position; never a seeded/demo point |
| `vehicleDrivers/{vehicleId}` | Functions only | Any authenticated user | Maps vehicle to driver UID for write authorization |
| `riderPings/{rideId}` | Owning passenger via `ridesMeta` ownership check | Any authenticated user | Pickup/destination ping for map |
| `ridesMeta/{rideId}` | Functions only | Any authenticated user | Maps ride to passenger/driver for RTDB rules |

`riderPings/{rideId}` starts with `vehicleId: null` and a `vehicleIds` list of eligible vehicles. It includes `minimal: true` for shuttles. MapCanvas renders those as small amber dots without the loud `RIDER HERE` label; solo/shared pings keep the red pulsing marker. `acceptRide` updates `vehicleId` for the claim winner only.

### Ride statuses

```text
requested → accepted → onboard → completed
                 ↘ cancelled / rejected
```

There is deliberately no separate `arrived` status. Arrival is represented by the payment confirmation at the end of the trip; this keeps the status machine small while still enforcing pay-before-complete.

### Ride modes

| Ride type | Eligible vehicle types | Dispatch | Seats | Price |
| --- | --- | --- | --- | --- |
| `shuttle` | `shuttle` | Broadcast to all eligible online shuttles, first claim wins | Fixed 1, counted only on “I'm in” | Per seat |
| `shared` | `cab`, `campus_mobility` | Broadcast to all eligible online vehicles, first claim wins | Fixed 1 | Per seat |
| `solo` | `cab` | Broadcast to online cabs; explicit Accept/Reject with rider details | Whole vehicle | Flat |

No ride type preselects a driver. `rideId` is the offer key, and `rideId__driverId` is the per-driver offer document.

### Seat accounting

Backend fields:

- `reservedSeatCount` — shared/solo cab seats held when a driver claims; zero for shuttle.
- `seatCounted` — true after the trip starts (or after a shuttle driver taps “I'm in”).
- `driverReportedOnboard` / `occupiedSeats` — manual driver count plus counted seats.
- `seatsFull`
- `effectiveOnboard = max(vehicle.occupiedSeats, vehicle.reservedSeats)`

Shuttle requests and claims use `reservedSeatCount = 0`, `seatCounted = false` and `pickupConfirmed = false`. `confirmShuttlePickup` increments `occupiedSeats`; `startRide` converts a shared/solo cab reservation into an onboard count.

Display format:

```text
X/36 onboard
```

---

## 9. Security rules

### Firestore

Key rules:

- `users`, `driverProfiles`, `operators`, `vehicles`, `fareRules`, `routes`, `shuttleRuns`: signed-in reads as appropriate; no client writes.
- `rides`, `ridePayments`, `audit_logs`, `payment_logs`: platform admin only.
- `driver_ride_requests`: assigned driver only.
- `driver_ride_offers`: matching `driverId` only; no client writes.
- `rideQuotes`: owning passenger only.
- `public_ride_tracking`: public read; no client write.
- `boardingTokens`: passenger or assigned driver.
- `refunds`: passenger or platform admin.
- Final wildcard: `allow read, write: if false`.

All sensitive writes go through backend callables.

### RTDB

```json
{
  "liveLocations": {
    "$vehicleId": {
      ".read": "auth != null",
      ".write": "auth != null && root.child('vehicleDrivers/' + $vehicleId).val() === auth.uid"
    }
  },
  "riderPings": {
    "$rideId": {
      ".read": "auth != null",
      ".write": "auth != null && root.child('ridesMeta/' + $rideId + '/passengerId').val() === auth.uid"
    }
  }
}
```

`vehicleDrivers` and `ridesMeta` are server-written and client-read only.

---

## 10. Backend callable functions

All functions are v2 HTTPS callables unless noted.

### Auth and admin

| Function | Purpose |
| --- | --- |
| `signupRider` | Creates rider account with duplicate-email guard |
| `signupDriver` | Creates driver, operator, profile and vehicle |
| `setDriverOnline` | Toggles driver/vehicle online state; going offline removes the live RTDB location, going online never creates one |
| `adminSetRole` | Changes a user role, platform admin only |
| `adminUpsertFareRule` | Creates/updates fare rule with version bump, platform admin only |
| `seedFareRules` | Seeds default fares idempotently |

### Rides

| Function | Purpose |
| --- | --- |
| `requestRide` | Broadcasts a ride type only; creates raw ride, safe mirrors, RTDB ping and one offer per eligible driver; enforces one active ride and 1 seat |
| `acceptRide` | Atomically claims an offered ride; losing offers become `taken`; assigns driver/vehicle and updates mirrors |
| `rejectRide` | Declines one offer; cancels the ride for the rider if every offered driver declined |
| `cancelRide` | Cancels before trip start only; releases reserved or counted seats |
| `startRide` | Starts trip for either party; converts shared reservation to onboard count |
| `boardRider` | Driver alias of `startRide` |
| `confirmShuttlePickup` | Driver's “I'm in”; counts one shuttle seat at pickup |
| `updateRidePickup` | Rider adjusts pickup before trip start; updates mirrors and RTDB ping |
| `completeRide` | Completes a started, paid/cash ride and updates mirrors |
| `setSeatsFull` | Driver marks vehicle full |
| `setOnboardCount` | Driver reports manual onboard count |
| `updateDriverLocation` | Validates and broadcasts driver GPS to RTDB |

### Payments

| Function | Purpose |
| --- | --- |
| `getRideQuote` | Creates/reuses a 10-minute locked fare quote |
| `initiatePayment` | Starts Paystack checkout with RoadBeacon secret |
| `paystackWebhook` | Signed `onRequest` webhook for success/failure/refund events |
| `createDriverSubaccount` | Creates Paystack subaccount for driver payout |
| `refreshDriverSubaccount` | Refreshes subaccount details |
| `createBoardingToken` | Creates optional QR boarding token |
| `recordScan` | Records a QR scan |
| `confirmBoarding` | Rider confirms paid/cash then starts the trip |
| `markCashBoarding` | Driver records offline cash payment only; does not start the trip |
| `requestRefund` | Rider requests refund |
| `approveRefund` | Platform admin approves/declines via Paystack |
| `overrideRefundDecision` | Platform admin override |

### Places and routes

| Function | Purpose |
| --- | --- |
| `adminUpsertPlace` | Creates/updates UG place |
| `seedUgPlaces` | Seeds default places idempotently |
| `suggestPlace` | Rider/operator suggestion |
| `reviewPlaceSuggestion` | Admin approve/reject |
| `upsertShuttleRoute` | Driver/admin defines shuttle route |
| `startShuttleRun` | Starts a live shuttle run |
| `endShuttleRun` | Ends a shuttle run |

---

## 11. Ride lifecycle

### Request

`requestRide` performs:

1. Require `rider` role.
2. Validate origin and destination.
3. Enforce no other active ride for the passenger.
4. Force `requestedSeats = 1`.
5. Normalise the ride type (`shuttle`, `shared`, `solo`) from the client payload. A vehicle ID, if present, is ignored.
6. Query eligible online vehicles by type and available room.
7. Create raw `rides` with `driverId: null`, `vehicleId: null`, `status: requested`, `offerIds` and `offerCount`.
8. Create one `driver_ride_offers/{rideId}__{driverId}` document per eligible driver, all with `status: offered`.
9. Write passenger-safe `public_ride_tracking` **without** phone numbers or driver identity until a claim.
10. Write RTDB `riderPings/{rideId}` with `origin`, `destination`, `passengerName`, `vehicleId: null`, `vehicleIds`, `rideMode`, `vehicleType`, `minimal` and `createdAt`.
11. Write RTDB `ridesMeta/{rideId}` with `driverId: null` for ping ownership.
12. Reserve nothing. Shuttle/shared/solo seats are only held when a driver claims.

The rider UI shows **Requesting your ride**, then **Waiting for a driver** until a claim arrives. It never shows or selects a vehicle in the request step.

### Driver view

Every eligible driver subscribes to `driver_ride_offers` where `driverId == auth.uid`. The claim winner additionally receives `driver_ride_requests`.

- Pending offers appear in `RequestPopup` with Claim/Decline. Solo offers include rider name, phone when available, pickup and destination; shuttle/shared offers stay minimal.
- A losing driver sees a short **Ride taken** card instead of the offer silently disappearing.
- Shuttle alerts use a small amber rider dot and **Shuttle rider nearby** wording; solo/shared use the larger pulsing rider pin.
- `RequestPopup` sits above the sheet/dropdown in a white/amber surface with an obvious close button and **Locate rider**; after pickup/trip start it shows start/cash/complete controls.

### Accept / reject

- `acceptRide` verifies that this driver was offered the ride, then atomically assigns the driver/vehicle. Other offers become `taken`; the driver request mirror and tracking receive driver name, plate and ETA.
- `rejectRide` declines one offer with a reason. If no other driver still has an `offered` state, the ride is cancelled for the rider.
- Both rider and claim-winning driver may cancel only in `requested` or `accepted`; cancellation releases reserved or counted seats and removes RTDB ping/meta.
- Cancellation is blocked after `startRide`.

### Pickup and trip start

- `updateRidePickup` lets the rider move the pickup pin before trip start.
- Shuttle: driver taps **I'm in** (`confirmShuttlePickup`) only at the pickup point; this increments `occupiedSeats` and sets `pickupConfirmed`, `seatCounted` and `pickupConfirmedAt`.
- Shared cab: `startRide` converts the reserved seat to an onboard count.
- Solo cab: either side can call `startRide` after acceptance.
- `startRide` sets `status = onboard`, `tripStartedAt` and `startedBy` in ride, driver request and tracking mirrors.
- Both sides get a one-time closeable **Trip started** alert. The rider sheet then shows **Heading to destination** with the Pay button; the map shows an amber route line and eases the vehicle toward the destination.

### Payment and completion

- Payment is separate from trip start. Quote/pay are allowed in `requested`, `accepted` or `onboard`; quote status is locked for 10 minutes and snapshots fare rule ID and version.
- In-app Pay button is always available. QR via `createBoardingToken` / `recordScan` remains optional.
- Offline cash: driver calls `markCashBoarding`, which records `paymentStatus = cash` only.
- `confirmBoarding` requires paid/cash and starts the trip if it has not started.
- `completeRide` requires `status = onboard` and `paymentStatus = paid|cash`. The rider can tap **Finish ride** or the driver can tap **Complete trip**.
- Completion releases the counted seat, marks mirrors complete and removes live pings.

---

## 12. Fares and payments

### Default fare rules

Seeded in `functions/index.js`:

| Rule ID | Vehicle type | Fare model | Amount |
| --- | --- | --- | ---: |
| `shuttle` | `shuttle` | `per_seat` | GHS 3.50 |
| `cab_shared` | `cab_shared` | `per_seat` | GHS 5.00 |
| `campus_mobility` | `campus_mobility` | `per_seat` | GHS 5.00 |
| `cab_solo` | `cab_solo` | `flat` | GHS 15.00 |

Only platform admins can change these values.

### Platform and processing fees

- Platform fee: fixed **GHS 0.80 / 80 pesewas** per paying passenger/seat. This was corrected from an earlier GHS 8.00 mistake in both the callable backend and the shared client helper; unit tests assert `80` and a `GHS 3.50` shuttle settlement of `430` pesewas.
- Passenger pays the Paystack processing fee.
- Driver subaccount receives the base fare.
- Platform net is the fixed platform fee.

Gross-up formula from `functions/paystack.js`:

```js
settlement = baseFare + platformFee
processingFee = ceil((settlement * rate) / (1 - rate))
totalPayable = settlement + processingFee
```

This ensures the net settlement is exactly base fare + platform fee.

### Quote lock

`getRideQuote` stores a quote with:

- `fareRuleId`
- `version`
- fare breakdown
- expiry of 10 minutes
- passenger and ride IDs

### Paystack webhook

Configured path: `paystackWebhook`.

Expected events:

- `charge.success`
- `charge.failed`
- `refund.processed`

Signature verification uses HMAC SHA-512 with `ROADBEACON_PAYSTACK_SECRET_KEY` and `timingSafeEqual`.

### Driver payout

- `createDriverSubaccount` and `refreshDriverSubaccount` manage RoadBeacon Paystack subaccounts.
- No driver bank/KYC data is stored in Firebase; Paystack handles it.

---

## 13. Maps and realtime tracking

### MapCanvas

`src/components/ui/MapCanvas.jsx` renders:

- Online vehicle markers with original inline SVG car/bus glyphs.
- Vehicle markers only when the vehicle is online, the RTDB writer matches its assigned driver account, and a real GPS coordinate exists.
- No deterministic fallback station, seeded demo point or synthetic movement.
- Rider pickup pings.
- Minimal amber shuttle rider dots.
- A dashed amber route line made only from snapped road-loop points.
- Shuttle destination markers.
- Place markers when picking on the map.
- Selected-point marker.

Marker details:

| Marker | Visual |
| --- | --- |
| Vehicle | White SVG car/bus glyph inside an amber circle with registration or `YOUR DRIVER` label, placed at the real broadcast GPS coordinate |
| Rider ping | Red pulsing SVG pin with `RIDER HERE` label |
| Shuttle rider | Small pulsing amber `•` dot, no large label |
| Active route | Dashed amber `LineString` along the local campus road loop, between the nearest road stations to pickup and destination |
| Shuttle destination | Dark bus marker |
| Place | Small slate dot |
| Selected point | Red `+` |

### Marker source and licence

- Vehicle, rider and pin glyphs in `MapCanvas.jsx` are original simple SVG paths authored for RoadBeacon. They are dedicated to the project under CC0 1.0, so the pilot has no third-party marker asset to attribute or license.
- Markers are plain DOM elements inside MapLibre's native `Marker` layer. This is deliberately lighter than loading GLB models through a custom Three.js layer.
- The raster basemap remains OpenStreetMap tiles with `© OpenStreetMap contributors` attribution in the map control.
- A more realistic 3D vehicle is deferred: Kenney's CC0 vehicle/city GLB assets plus a MapLibre/Three.js custom layer is the researched upgrade path. It would add bundle size and rendering complexity and is not needed for the local pilot.

### Live subscriptions

| Data | Source | Subscription |
| --- | --- | --- |
| Online vehicles | Firestore `vehicles` | `subscribeOnlineVehicles` |
| Vehicle GPS | RTDB `liveLocations` | `subscribeLiveLocations` |
| Rider pings | RTDB `riderPings` | `subscribeRiderPings` |
| Offer cards | Firestore `driver_ride_offers` | `subscribeToDriverOffers` |
| Driver ride cards | Firestore `driver_ride_requests` | `subscribeToDriverRides` |
| Driver job history | Firestore `driver_ride_requests` | `subscribeToDriverRideHistory` |
| Rider active summary | Firestore `public_ride_tracking` | `subscribeToMyRideSummaries` |
| Places | Firestore `places` | `subscribePlaces` |
| Shuttle runs | Firestore `shuttleRuns` | `subscribeActiveShuttleRuns` |

One-time `getOnlineVehicles()` still exists as a helper but screens use the live subscription.

### Live-only driver positions

When `setDriverOnline({ online: true })` runs:

1. Vehicle status becomes `online`.
2. Driver profile `online` becomes true.
3. No RTDB location is written. A driver without location permission does not appear on the map.
4. `updateDriverLocation` writes the browser's real GPS fix, attributed to the signed-in driver.
5. Going offline removes `liveLocations/{vehicleId}`.

`subscribeLiveLocations` discards legacy `demo: true` records and malformed coordinates. `MapCanvas` further shows a vehicle only when the Firestore vehicle is `online`, its assigned `driverId` matches the RTDB `driverId`, and that real coordinate exists. Test accounts are taken offline and have their live locations removed by `npm run smoke`, so they do not linger as live traffic.

### Road-only routes

`src/config/campusRoads.js` owns the local route geometry:

- `CAMPUS_ROAD_LOOP` is a short, unverified two-point/road-loop approximation around UG Legon.
- `snapToCampusRoad(point)` projects pickup/ping or route endpoints onto the nearest loop segment.
- `roadPathBetween(from, to)` returns the shorter sequence of loop stations between two points.

Vehicle markers are not snapped or animated by the client. They move only when the driver's device broadcasts a new real coordinate. Rider pickup pings and route/run destination markers still pass through `snapToCampusRoad` so the route overlay does not cut through campus buildings. There is no `requestAnimationFrame` marker-motion loop, no deterministic next station and no simulated travel toward pickup or destination.

`.rb-map-marker` is forced to `position: absolute; top: 0; left: 0`, matching MapLibre's projection model. This prevents custom marker styles from returning pins to normal document flow, so they stay anchored to their coordinates while zooming or panning.

The focused vehicle is shown at its real GPS broadcast and recentered when `focusToken` changes. No paid routing or map-matching service is used; a production upgrade to Valhalla/OSRM road routing or map matching is deferred because public demo servers have fair-use limits.

### MapLibre worker fix

`vite.config.js` excludes `maplibre-gl` from Vite dependency prebundling:

```js
optimizeDeps: { exclude: ['maplibre-gl'] }
```

Without this, dev logs showed missing `maplibre-gl-worker.mjs` and markers could fail to render.

---

## 14. UI/UX

### Routes

| Route | Access | Screen |
| --- | --- | --- |
| `/` | Public | Landing |
| `/login` | Public | Login |
| `/signup` | Public | Signup |
| `/plan` | `rider` | PlanRide (no-map planner) |
| `/rider` | `rider` | RiderHome (map flow) |
| `/profile` | Signed in | ProfilePage (identity + last 5 trips/jobs) |
| `/settings` | Signed in | SettingsPage (payout, payments, app settings) |
| `/driver` | `driver`, `operator` | DriverHome |
| `/admin` | `platformAdmin` | AdminHome |
| `/map` | Signed in | MapScreen |
| `*` | Public | NotFound |

### Theme

- White/off-white background.
- Amber accent.
- Mobile status bar `theme-color`: `#fffdf8`.
- No teal status-bar color remains.
- Small, neat clickable cards instead of dropdowns.
- Dialogs use an off-white surface, amber border, visible close control and top-layer backdrop; no dark clashing headers or ambiguous close icons.
- Fare amounts are content, rendered by `.rb-money` on a light surface with dark numerals; non-status labels such as Edit, distance and seat count are plain text. Only real statuses and transient toasts remain pills.
- Marker glyphs use `will-change: transform` and are moved directly by MapLibre; global reduced-motion CSS disables decorative animation and pulse effects.
- Admin route reachable directly from role-appropriate UI.

### Ride planner (`/plan`)

Features:

- No map, Uber-like landing after rider sign-in.
- The **Go where you need.** heading has no `UG Legon` eyebrow above it.
- Top search bar placeholder **Where we headed?** with a right-side arrow button.
- The arrow confirms the typed/selected destination, then asks the rider to confirm the current location/GPS. A friendly fallback lets the rider continue if GPS permission is denied.
- Settings button top left and profile icon top right.
- Last 3 previous destinations from `subscribeToMyRideHistory`.
- Product cards for shuttle, shared cab and solo cab with fixed prices. Every ride product is shown under **Choose a ride** as a horizontal row: icon on the left, title/description/price stacked neatly to its right. Driver avatars are never selectable there, and **Fixed fares** is plain text rather than a pill.
- Tapping a product card opens `/rider?ride=<id>` with that ride type preselected. This preselects only the product, never a driver or vehicle.
- Sign out and admin link are available but separated from the map.

### Rider home (`/rider`)

Features:

- Persistent map underneath; no large active-ride text block at the top.
- The only top-of-map control is a left-pointing **Back to ride planner** arrow. The former `Where we headed?` / `Commonwealth Hall` / `From My current location` / `1 seat` overlay card is gone forever.
- MapLibre `+`, `−` and recenter/geolocate controls stay visible and hit-testable. The back-button wrapper is `inline-flex`, so it cannot intercept a tap on the zoom-in control.
- Settings, Profile and the active-ride **Center** action live in the sheet header instead of covering the map.
- All three ride products appear in a responsive grid under **Choose a ride** with no horizontal scroll; drivers are still never selectable.
- Pickup/destination cards or pin-on-map use plain text labels, not status pills.
- The active fare shows as **Total due** with a light `.rb-money` amount and a small fee breakdown. The **Refresh fare** button is removed.
- Request button with short **Requesting** animation.
- Active ride lives only in the bottom sheet:
  - **Requesting your ride** / **Waiting for a driver**
  - **Found a driver** with `DriverCard` (name, plate, ride type, ETA) after a driver claims
  - **Heading to destination** with Pay button and road-only route/car animation
  - Pay, QR, cash, Finish ride, Cancel request and Adjust pickup controls
  - Native one-time **Trip started** and **Ride complete/Request ended** dialogs
- Cancelled, declined and completed rides leave the sheet immediately. Their IDs are remembered so they never return to the active sheet; history lives under `/profile`. There is no dropdown or sheet countdown.
- Active ride restored after reload via `public_ride_tracking`.
- Map toasts are compact colour-coded pills: green for sent/started/completed, red for cancelled/declined, auto-dismissed after 4 seconds.

### Driver home (`/driver`)

Features:

- Persistent map and compact top bar.
- Online/offline control, GPS status and manual onboard count.
- Seats-full control and rider ping count/locate button.
- White/amber `RequestPopup` above the sheet with rider name, phone when available, destination, pickup ping, locate and phase-specific actions.
- Broadcast offers show **Claim ride / Decline**; a losing driver sees a one-time **Ride taken** card.
- Solo offers include rider identity and route details for explicit Accept/Reject.
- Shuttle offers stay minimal: small **Shuttle rider nearby** alert plus **I'm in — count seat** after claiming.
- Shared cab offers use the same claim flow, then Start trip.
- Trip controls: Start trip, Confirm cash, Complete trip, Cancel before start.
- Dismissals are tracked per ride ID, so dismissing one offer never hides a later one.
- Rider pins are backed by a local fallback from the active offer/request while RTDB catches up.
- No payout section anywhere on the driver map; payout lives in `/settings`.
- Map toasts are compact colour-coded pills with a 4-second auto-dismiss.
- Sticky draggable sheet:
  - Collapsed: `30dvh`
  - Expanded: `80dvh`
  - Pull/drag/tap handle with sticky behavior.
  - Tabs: Work, Routes, Tools.

### Profile (`/profile`)

- Opened by the profile icon on the map and planner.
- Shows account identity only; Settings keeps payout, payments and app preferences.
- Riders see **Your last 5 trips** with destination, driver name, date and status.
- Drivers see **Your last 5 jobs** with rider name, ride type, payment mode, date and status.
- History source: `public_ride_tracking` for riders and `driver_ride_requests` for drivers.
- Sign out and admin link remain here; they are no longer duplicated in Settings' profile block.

### Toast and notice behavior

Implemented in `src/components/ui/primitives.jsx`:

- `Toast` renders a small rounded pill with a coloured dot, not a long rectangle.
- `toastTone` maps cancel/decline/error wording to red, sent/started/completed wording to green, everything else to amber.
- Toasts auto-dismiss after 4 seconds and can be dismissed manually.
- Persistent in-panel `Notice` remains for non-transient states such as an unassigned vehicle or GPS error.

### Sheet behavior

Implemented in `src/components/ui/primitives.jsx`:

- `draggable` prop enables pointer drag and tap toggle.
- `collapsedHeight` / `expandedHeight` accept CSS lengths.
- `didDrag` prevents a drag from also firing click toggle.
- Content area scrolls internally while the sheet stays pinned.
- `ModalDialog` uses native `<dialog>.showModal()` so popups render in the browser top layer above sheets and dropdowns, with Esc/backdrop handling and a visible close button.
- `TripStartedAlert` and `RideEndedAlert` are one-time, session-scoped dialogs keyed by ride ID and status; they never replay on later requests.
- `DriverCard` provides the compact found-driver card with a professional car icon instead of an emoji avatar.

Rider sheet uses `27dvh` collapsed / `80dvh` expanded. Driver sheet uses `30dvh` / `80dvh`.

---

## 15. Verification

### Automated

```bash
npm test
npm run smoke
npm run build
```

`npm test` covers the shared client fare helper and the backend fare breakdown/signature helper (5 tests in 2 files).

`npm run smoke` verifies:

- Admin/rider/driver/second-shuttle/cab driver/solo rider/reject rider signup.
- Duplicate email signup failure.
- One-active-ride failure.
- Two-driver shuttle broadcast, first-claim-wins, `taken` losing offer, and a rejected second claim with **Another driver accepted this ride**.
- Shuttle claim does not reserve or count a seat; only “I'm in” increments it.
- Minimal shuttle rider ping in RTDB with `vehicleIds` and no preselected `vehicleId`.
- Cancellation rollback for reserved/counted seats.
- Start trip separate from cash payment.
- Cash payment recorded, then ride completes.
- Cancellation blocked after trip start.
- Rider details in the claim winner's driver request and driver name in public tracking.
- Solo offer details, Accept/Reject and solo completion.
- Fixed 80-pesewas platform fee and 430-pesewas shuttle settlement.
- Public tracking with `passengerId` and payment status, never driver phone.
- Seeded online vehicle location.

`npm run build` checks the production bundle. Large chunk warning is expected because Firebase and MapLibre are large. With `VITE_USE_EMULATORS=true`, the built asset must contain the emulator connection calls plus the `auto` host logic and `window.location.hostname`; it must not contain a stale hard-coded LAN IP. If the emulator calls are stripped, the built app talks to the nonexistent real `demo-roadbeacon` project and appears empty.

### Manual multi-tab matrix

Use separate browser tabs:

| Tab | URL | Account |
| --- | --- | --- |
| Rider planner | `http://localhost:5173/#/plan` | `rider@roadbeacon.test` |
| Rider map | `http://localhost:5173/#/rider` | `rider@roadbeacon.test` |
| Rider profile | `http://localhost:5173/#/profile` | `rider@roadbeacon.test` |
| Driver | `http://localhost:5173/#/driver` | `driver@roadbeacon.test` |
| Driver profile | `http://localhost:5173/#/profile` | `driver@roadbeacon.test` |
| Cab driver | `http://localhost:5173/#/driver` | `cabdriver@roadbeacon.test` |
| Admin | `http://localhost:5173/#/admin` | `admin@roadbeacon.test` |
| Phone | `http://<current-LAN-IP>:5173/` (currently `10.19.100.58`) | Any |

Check:

1. Planner shows last destinations and horizontal product rows under **Choose a ride** with no `UG Legon` eyebrow; the right-side arrow confirms destination and current location/GPS before opening the map. No driver avatars are selectable.
2. Going driver online alone does not create a marker; after location permission produces a real GPS broadcast, an amber vehicle marker appears at that coordinate on the rider map.
3. Two online drivers both receive the same solo broadcast; each sees Claim/Decline with rider name, phone and destination. The first claim assigns the ride; the loser sees **Ride taken**.
4. Shuttle requests show only a small amber rider dot and **Shuttle rider nearby**; claiming does not count a seat, and **I'm in** increments it.
5. Shared cab requests use the same broadcast/claim flow; no client preselects a vehicle.
6. Requesting shows **Requesting your ride**, then **Waiting for a driver**, then **Found a driver** with plate and ETA after a claim.
7. Starting the trip shows the one-time native OK dialog on both sides; rider sheet changes to **Heading to destination** with Pay button and a road-only route line.
8. Vehicle markers move only when a newer real GPS broadcast arrives; the client does not animate or interpolate fake travel toward pickup or destination.
9. Reload rider tab; active ride remains visible in the sheet.
10. Pay/QR/cash controls are visible as applicable; completion is blocked until paid/cash.
11. Panels expand to 80% and default/collapse to 27–30% without leaving the map.
12. Mobile/status bar area is off-white, not teal; dialogs open above the dropdown/sheet with an obvious close button.
13. An online driver with no GPS has no map marker; granting location shows the real position, and toggling offline removes it.
14. A request shows a pulsing rider pin on the driver map, with a local fallback if RTDB is slow.
15. Cancelling shows a red toast for about 4 seconds; the ride leaves the sheet immediately and no countdown appears on later requests.
16. Sent/accepted/started/completed toasts are green and also clear after 4 seconds.
17. Trip-start and ride-end dialogs appear once per ride/status and never replay on later requests.
18. Profile icon opens `/#/profile`: riders see last 5 trips, drivers see last 5 jobs; Settings no longer repeats the profile identity block.
19. Driver payout is not on the driver map; it is available at `/#/settings`.
20. Admin fare and place controls work at `/#/admin`.
21. Rider map top shows only the back arrow; `+`, `−` and recenter are tappable; Settings/Profile/Center are in the sheet header; fare uses the light **Total due** display with no **Refresh fare** button; all three ride cards are visible without sideways scrolling.

### Headless 390×844 DOM/geometry check

A temporary Chrome DevTools Protocol script against the live Vite app confirmed the phone-sized layout without relying on visual inspection alone:

- Planner: heading is **Go where you need.**, `UG Legon` is absent, and all three **Choose a ride** rows are horizontal with the text block to the right of the icon (`iconLeft 29`, `textLeft 85`, `sameRow true`).
- Rider map: no `Where we headed?`, `From ` line, standalone `1 seat` pill or `Refresh fare`; back link reports `Back to ride planner` with an `ArrowLeft` icon; all three ride products are visible in a grid; sheet height ratio is `0.27`.
- Markers: every `.rb-map-marker` is `absolute` and transformed; zooming changed the marker transform from `matrix(1, 0, 0, 1, 180, 394)` to `matrix(1, 0, 0, 1, 222, 398)`, and the marker remained in the viewport after recenter.
- Controls: zoom-in, zoom-out, geolocate/recenter and the back arrow all passed centre-point hit tests after the wrapper was changed to `inline-flex`.

These checks are temporary verification helpers and are not part of the committed app source.

### Payload sizes measured 2026-11-28

JSON-equivalent sizes from current emulator data:

| Item | Size |
| --- | ---: |
| Driver GPS callable body | 111 B |
| Driver GPS stored RTDB node | 152–180 B |
| Tracking status update | 95 B |
| Rider ping RTDB node | 339 B |
| `vehicles` document | 357 B |
| `public_ride_tracking` snapshot | 740 B |
| `driver_ride_requests` snapshot | 740 B |
| `rides` document | 923–1,026 B |

Full network packets are larger:

- RTDB small updates: roughly 250–500 B on the wire.
- Firestore document snapshots: roughly 0.8–1.3 KB.
- Driver GPS Callable request: about 903 B before TCP/TLS; roughly 1 KB on the wire because each request carries an ID token.
- Map tiles dominate real bandwidth, not these pings.

`DriverHome` throttles `updateDriverLocation` to at most once every 3 seconds. Further distance-based throttling could reduce data and battery usage.

---

## 16. Deployment runbook

Production deployment is blocked until a dedicated Firebase project and Blaze are available.

### Rules and Hosting (Spark-compatible)

```bash
firebase use --add
firebase deploy --only firestore:rules,database
npm run build
firebase deploy --only hosting
```

### Functions and secret (Blaze required)

```bash
firebase deploy --only functions
firebase functions:secrets:set ROADBEACON_PAYSTACK_SECRET_KEY
firebase deploy --only functions
```

Set the deployed Paystack webhook URL in the Paystack dashboard for:

- `charge.success`
- `charge.failed`
- `refund.processed`

### Production checklist

1. Replace `.env` with the dedicated RoadBeacon web config and set `VITE_USE_EMULATORS=false` before building the deployed bundle.
2. Select the dedicated Firebase project with `firebase use --add`.
3. Enable Email/Password auth.
4. Deploy rules/database.
5. Build and deploy Hosting.
6. Upgrade project to Blaze.
7. Deploy Functions.
8. Set `ROADBEACON_PAYSTACK_SECRET_KEY`.
9. Redeploy Functions so the secret is bound.
10. Configure Paystack webhook.
11. Verify first driver subaccount payout in Paystack test mode.
12. Verify duplicate-email, one-active-ride and role gates in production emulator-like conditions before pilot users.

---

## 17. Known harmless warnings

| Warning | Meaning |
| --- | --- |
| `Detected demo project ID "demo-roadbeacon"` | Expected local-only emulator mode |
| `MetadataLookupWarning ... ETIMEDOUT, ENOTFOUND` | Firebase Admin trying cloud metadata; local functions still load |
| Functions requested Node 22, host Node 26 | Emulator warning; functions still run |
| `Failed to load function definition ... Timeout after 10000` during a restart | Transient emulator reload race; final definitions load and `npm run smoke` passes |
| Large chunk warning from Vite | Firebase + MapLibre bundle size; acceptable for pilot |
| Raw Functions/RTDB root HTTP 400/404 in manual curl checks | Endpoint root is not an app route; smoke/functions calls work |

---

## 18. Known issues / deferred work

| Item | Status | Notes |
| --- | --- | --- |
| Dedicated Firebase project | Blocked | CLI currently only sees `orderbeacon-9c4e1`; RoadBeacon project not visible to `christiandokyi1973@gmail.com` |
| Blaze plan | Blocked | Required for deployed Functions and Secret Manager |
| Paystack secret | Pending | Use RoadBeacon test-mode key; never reuse OrderBeacon key |
| Paystack webhook | Pending | Configure after Functions deployment |
| Production payment test | Pending | Requires secret, webhook and deployed Functions |
| First driver subaccount payout | Pending | Must verify in Paystack test mode |
| Place coordinates | Approximate | Seeded UG places are unverified; verify before pilot |
| LAN IP | Automatic | The IP is still DHCP-assigned, but `VITE_EMULATOR_HOST=auto` follows the page hostname; only the phone URL changes when it renews |
| Background service lifetime | Managed | Long-running shell commands are stopped at their timeout. The emulator process hit its 24-hour limit on 2026-12-01 and was restarted; emulator data is in memory, so `npm run smoke` was rerun to reseed it. Services may need another restart after the next timeout. |
| Push notifications | Deferred | FCM sender ID is configured in env shape; tokens can be added later |
| GPS throttling | Partial | `DriverHome` throttles to 3 seconds; distance-based throttling is still deferred |
| Live-only driver markers | Implemented | A driver appears only after a real GPS broadcast matched to the signed-in driver. Going online alone does not create a marker. Legacy demo records are ignored, and smoke-test drivers are taken offline and cleared. |
| Driver online but no map marker | Expected behaviour | The driver has not granted location permission or has not sent a fresh GPS fix. The driver tile shows **Online — waiting for GPS** until a real coordinate arrives. |
| Demo road loop | Unverified | `CAMPUS_ROAD_LOOP` is a local two-point/road-loop approximation, not surveyed UG road geometry; it is used only for route and pickup-ping geometry, not synthetic driver movement |
| 3D/professional markers | Deferred | Current markers are original CC0 inline SVG DOM markers. Kenney CC0 GLB assets with a MapLibre/Three.js custom layer are the documented upgrade path |
| Real road routing | Deferred | Valhalla/OSRM map matching would replace the local loop; public demo servers have fair-use limits and need an authenticated/self-hosted service for production |
| Raw tracking read | Open by design | `public_ride_tracking` is public-readable; monitor if sensitive fields are added |
| Bundle size | Warning only | Consider lazy Firebase/MapLibre splitting later |

---

## 19. Decisions log

| Date | Decision | Reason |
| --- | --- | --- |
| Initial | Greenfield RoadBeacon; OrderBeacon reference only | Avoid sharing credentials, project and configuration |
| Initial | Local demo project `demo-roadbeacon` | Emulators work without a real Firebase project or billing |
| Initial | Emulators bind `0.0.0.0` | Phone/LAN testing must work |
| Initial | `browserSessionPersistence` | Multiple tabs with different accounts |
| Initial | Roles set server-side | Prevent client-side privilege escalation |
| Initial | Raw `rides` admin-only | Passenger-safe mirrors reduce data exposure |
| Initial | Public tracking mirror includes `passengerId` | Allows rider active-ride restore after reload |
| Initial | Shared rides forced to 1 seat | Simpler fixed per-seat pilot billing |
| Initial | Solo-only Accept/Reject | Shared dispatch should be automatic |
| Initial | Driver manual onboard count | Cash fallback when offline |
| Initial | Paystack fee grossed up by passenger | Net settlement equals base fare + platform fee |
| Initial | QR optional, in-app Pay always available | Avoid blocking boarding on QR scan |
| Initial | Admin bootstrap through Admin SDK | Never grant `platformAdmin` from client code |
| 2026-11-28 | Live subscriptions replaced one-time online vehicle fetch | Late-online drivers must appear without reload |
| 2026-11-28 | Demo vehicle position seeded on going online (superseded 2026-12-01) | Vehicle markers visible before GPS permission |
| 2026-11-28 | Sticky panels at 30/38/80dvh | Uber/Bolt-like constant-map experience |
| 2026-11-28 | MapLibre excluded from Vite prebundling | Fix missing worker and blank markers in dev |
| 2026-11-28 | White `#fffdf8` theme color | Mobile status bar must not be teal |
| 2026-11-28 | This documentation file is source of truth | Every future change must be recorded |
| 2026-11-28 | Separate no-map planner at `/plan` | Uber-like destination search before entering the map |
| 2026-11-28 | Ride products centralized in `src/config/rides.js` | Planner, map and backend labels stay consistent |
| 2026-11-28 | Start trip is separate from payment | Trip can begin before arrival; payment is confirmed at the end |
| 2026-11-28 | No `arrived` status | Payment confirmation represents arrival without expanding the status machine |
| 2026-11-28 | Shuttle seat counted only on driver “I'm in” | Request must be a minimal notification, not a seat reservation |
| 2026-11-28 | Driver sheet defaults to 30dvh, rider to 27dvh | Map must stay visible during the journey |
| 2026-11-28 | Active ride info only in draggable sheet | Remove the large top-of-map ride block |
| 2026-11-28 | One-time closeable trip-started alert | Both sides get clear confirmation without blocking the map permanently |
| 2026-11-28 | Payout moved to `/settings` | Driver map stays uncluttered |
| 2026-11-29 | Profile history separated from Settings | Avoid duplicate profile/history sections on two pages |
| 2026-11-29 | Ended requests self-clear after 3 seconds | Cancelled ride info must not persist in the ride sheet |
| 2026-11-29 | Toasts auto-dismiss after 4 seconds | Status feedback must not stay on screen forever |
| 2026-11-29 | Cancelled/declined = red, sent/started = green | Immediate colour-coded feedback |
| 2026-11-29 | Deterministic fallback vehicle positions (superseded 2026-12-01) | Online car icons must stay visible before GPS permission or when test GPS is outside UG |
| 2026-11-29 | Broadcast/claim replaced auto-dispatch and driver preselection | Every eligible driver must see the request and the first claim must win |
| 2026-11-29 | Fixed platform fee corrected to 80 pesewas | GHS 8.00 was a unit mistake; settlement must be base fare + GHS 0.80 per seat |
| 2026-11-29 | Planner arrow confirms destination then current location/GPS | Match the requested two-step confirmation flow without hiding ride products |
| 2026-11-29 | Native top-layer dialogs replace custom overlays | Popups must appear above sheets/dropdowns, be keyboard-accessible and have obvious close controls |
| 2026-11-29 | Ended rides leave the sheet immediately | The dropdown countdown complained about by the user must never reappear |
| 2026-11-29 | Road-loop snapping plus requestAnimationFrame interpolation (client marker animation removed 2026-12-01) | Vehicle pins must only occupy roads and move smoothly instead of jumping |
| 2026-11-29 | Original CC0 inline SVG markers | Keep the pilot licence-safe and offline-capable; defer GLB/Three.js realism |
| 2026-11-30 | Rider top overlay removed; back arrow and sheet-header actions | Repeated user request; map controls must remain unobstructed and hit-testable |
| 2026-11-30 | Horizontal icon-left/text-right ride rows | All three products must be visible with labels stacked neatly, not hidden off-screen |
| 2026-11-30 | Fare shown as light content, not a pill; refresh removed | Professional amount display with no redundant control |
| 2026-11-30 | Absolute marker CSS and road-snapped pings/runs | Pins stay anchored through zoom and every demo point stays on the road loop |
| 2026-12-01 | `VITE_EMULATOR_HOST=auto` resolves from `window.location.hostname` | DHCP changes must not cause phone login network errors or require `.env` edits/rebuilds |
| 2026-12-01 | Live-only map markers for real driver/rider accounts | Remove synthetic vehicles and client-side travel animation; a marker must reflect a real authenticated GPS broadcast |
| 2026-12-01 | Smoke test cleans up test drivers and pings | Test accounts must not remain online as fake live traffic after verification |

---

## 20. Change log

### 2026-12-01 — Removed synthetic drivers; map shows only real live accounts

- **Area:** Backend / maps / smoke test / UI / docs
- **Files:** `functions/index.js`, `src/components/ui/MapCanvas.jsx`, `src/services/locationService.js`, `src/config/campusRoads.js`, `src/pages/RiderHome.jsx`, `src/pages/DriverHome.jsx`, `scripts/smokeTest.cjs`, `README.md`, `PROJECT_DOCUMENTATION.md`
- **Change:** Deleted `demoVehicleLocation`, the `UG_DEMO_ROAD_STATIONS` fallback table and the synthetic `liveLocations` write from `setDriverOnline`; removed `deterministicRoadStation`, `nextRoadPoint`, `roadDistance` and the `requestAnimationFrame` marker-motion loop; `MapCanvas` now renders a vehicle only when the Firestore vehicle is online, its `driverId` matches the RTDB broadcaster and a real coordinate exists; `subscribeLiveLocations` drops legacy `demo: true` and malformed records; driver UI distinguishes “online, waiting for GPS” from “live on the map”; smoke test now broadcasts real test GPS, asserts no synthetic position and takes test drivers offline and deletes their locations/pings on exit.
- **Behaviour:** Riders see only real online drivers at their actual GPS coordinates. Going online without location permission produces no marker, idle vehicles no longer drift along the road loop, and smoke accounts no longer linger as fake traffic.
- **Verified by:** `node --check functions/index.js` and `node --check scripts/smokeTest.cjs` passed; `npm test` 5/5 passed; `npm run smoke` passed with ride/tracking `w7QG5WhaQ0Boi6qpax7H`; RTDB `liveLocations` and `riderPings` returned `null` after cleanup; `npm run build` passed with only the large chunk warning.

### 2026-12-01 — Auto-configuring emulator host fixes phone login after DHCP changes

- **Area:** Frontend config / local development / docs
- **Files:** `src/firebase/config.js`, `.env`, `.env.example`, `README.md`, `PROJECT_DOCUMENTATION.md`
- **Change:** The previous emulators process hit its 24-hour shell timeout and stopped, so the phone saw a login connection error. Restarted all emulators. Replaced the hard-coded `VITE_EMULATOR_HOST=10.19.100.58` with `auto`: the Web SDK now resolves the emulator host from `window.location.hostname` at module load. A fixed host still overrides `auto` for unusual setups, and IPv6 literals are bracketed correctly. Updated env templates, README instructions and this document.
- **Behaviour:** `http://localhost:5173` connects to emulators on `localhost`; `http://10.19.100.58:5173` connects to emulators on `10.19.100.58`. When DHCP assigns a new IP, only the phone URL changes — no `.env` edit, rebuild or dev-server restart is needed. Built output served by the Hosting emulator behaves the same way.
- **Verified by:** Emulators restarted on all required ports; a transient Functions definition-load timeout was cleared with a forced reload; `npm run smoke` passed after reseed with ride `bS5KPPSGr7U6dhzlSYkA`; `npm test` 5/5 passed; `npm run build` passed with only the large chunk warning; local, LAN, Hosting (both localhost and LAN), Auth, Firestore and Emulator UI URLs returned 200; built JS contains `auto`, `location.hostname` and all emulator ports with no hard-coded LAN IP; headless checks confirmed dev-origin host resolution matches `location.hostname` and both built Hosting origins logged in to `#/plan` without auth/network errors.

### 2026-11-30 — Rider/planner map cleanup and verified control hit areas

- **Area:** UI / maps / docs
- **Files:** `src/pages/RiderHome.jsx`, `src/pages/PlanRide.jsx`, `src/components/ui/MapCanvas.jsx`, `src/index.css`, `src/components/ui/primitives.jsx`, `PROJECT_DOCUMENTATION.md`
- **Change:** Removed the rider top overlay card and replaced the search icon with an `ArrowLeft` back link; moved Center/Settings/Profile into the sheet header; changed the back wrapper to `inline-flex` so it cannot cover the zoom-in control; removed the `Refresh fare` button; replaced fare and minor-label pills with light text/`.rb-money`; rendered all three ride products in a responsive grid; removed the `UG Legon` eyebrow from the planner and made **Choose a ride** cards horizontal rows; snapped rider pings and run markers to the campus road loop; forced MapLibre marker CSS to `absolute`.
- **Behaviour:** Phone-sized riders see the map controls, all ride products and a professional fare amount. Popups, dialogs and history behaviour are unchanged.
- **Verified by:** `npm test` 5/5 passed; `npm run smoke` passed with ride `E4mN8YyL8rC7tEEILQaX`; `npm run build` passed with only the large chunk warning; local/LAN/Auth/Firestore/Hosting/Emulator UI URLs returned 200; built JS contains `Total due`, `Recenter map on your ride`, `Back to ride planner` and no `Refresh fare`; built CSS contains `rb-money` and absolute marker positioning; a 390×844 headless DOM/geometry check confirmed no planner `UG Legon`, three horizontal planner rows, no rider top overlay strings, a `0.27` sheet ratio, three visible rider ride cards, transformed absolute markers, working zoom/recenter/back hit tests, and marker transform changes through zoom/recenter.

### 2026-11-30 — LAN IP updated again after DHCP change

- **Area:** Infra / local development / docs
- **Files:** `.env`, `PROJECT_DOCUMENTATION.md`
- **Change:** Emulators were still listening on all required ports, but the Wi-Fi LAN IP changed from `192.168.0.3` to `10.19.100.58`. Updated `VITE_EMULATOR_HOST`, rebuilt the production bundle, refreshed documented URLs/current-state checks, and recorded the start command in the support response. No emulator restart or smoke reseed was needed.
- **Behaviour:** Phone/LAN clients now call the live emulator host instead of the stale address, which resolves the “network error” seen while the computer was online.
- **Verified by:** `npm run build` passed with only the large chunk warning; HTTP 200 for `localhost:5173`, `10.19.100.58:5173`, `10.19.100.58:9099`, `10.19.100.58:8080`, `localhost:5000` and `10.19.100.58:4000`; built JS contains `10.19.100.58`, `9099`, `8080`, `9e3`, `5001`, `Claim ride`, `Ride taken`, `Choose a ride` and `rb-dialog`, with no `192.168.0.3`, `192.168.100.51` or `Request again in`; dev-served `/src/firebase/config.js` contains `10.19.100.58` and no old IP.

### 2026-11-29 — Services restarted, LAN IP updated and emulator data reseeded

- **Area:** Infra / local development / docs
- **Files:** `.env`, `PROJECT_DOCUMENTATION.md`
- **Change:** The Vite dev server survived the session restart but the Firebase emulators stopped. Restarted all emulators, detected that the Wi-Fi LAN IP changed from `192.168.100.51` to `192.168.0.3`, updated `VITE_EMULATOR_HOST`, rebuilt the production bundle, forced a Functions reload after the known transient `Timeout after 10000` definition-load race, reran smoke to reseed in-memory data, and refreshed documented URLs, IDs and verification results.
- **Behaviour:** Local and phone URLs work on the current LAN IP; built output connects to the correct emulator host; multi-tab rider/driver/admin testing can resume with fresh seeded accounts.
- **Verified by:** `node --check functions/index.js` passed; `npm test` 5/5 passed; `npm run smoke` passed with ride `NUR9HciFCJP4LzLt0dYG`; `npm run build` passed with only the large chunk warning; HTTP 200 for `localhost:5173`, `192.168.0.3:5173`, `192.168.0.3:9099`, `192.168.0.3:8080`, `localhost:5000` and `192.168.0.3:4000`; built JS contains `192.168.0.3`, `9099`, `8080`, `9e3`, `5001`, `Claim ride`, `Ride taken`, `Choose a ride`, road-snapping text and `rb-dialog`, and no longer contains `192.168.100.51` or `Request again in`; built CSS contains dialog/backdrop, reduced-motion and marker transform rules; dev-served `/src/firebase/config.js` also contains `192.168.0.3` and no old IP.

### 2026-11-29 — Broadcast dispatch, correct fee, road-only smooth markers and one-time dialogs

- **Area:** Backend / UI / rules / scripts / docs
- **Files:** `functions/index.js`, `firestore.rules`, `src/pages/RiderHome.jsx`, `src/pages/DriverHome.jsx`, `src/pages/PlanRide.jsx`, `src/components/ui/MapCanvas.jsx`, `src/components/ui/RequestPopup.jsx`, `src/components/ui/primitives.jsx`, `src/config/campusRoads.js`, `src/index.css`, `src/services/rideService.js`, `src/utils/index.js`, `src/utils/index.test.js`, `functions/paystack.test.js`, `scripts/smokeTest.cjs`, `PROJECT_DOCUMENTATION.md`
- **Change:** Corrected the platform fee to 80 pesewas everywhere; replaced client/backend driver preselection with `driver_ride_offers` broadcast and atomic first-claim acceptance; kept shuttle seats uncounted until the driver's “I'm in”; added planner arrow destination/current-location confirmation; removed the repeated ended-ride countdown and sheet state; added native one-time trip-start/ride-end dialogs; rebuilt the map with road-loop snapping, road-only route geometry and `requestAnimationFrame` marker interpolation; removed the unused `hasRole` Firestore rules helper that caused emulator lint warnings; documented original CC0 SVG marker licensing and deferred GLB/Three.js and real road-routing upgrades.
- **Behaviour:** Riders request a ride type only, every eligible online driver receives the same offer, the first claim wins, and losing drivers see **Ride taken**. Solo offers retain rider identity details. Ended rides appear once as a dialog and then live only in profile history. Vehicle markers stay on the local road loop and glide instead of jumping. All popup surfaces are light/off-white with obvious close controls.
- **Verified by:** `node --check functions/index.js` passed; `npm test` 5/5 passed; `npm run smoke` passed after an emulator restart and rules cleanup with ride `kJCxVI3esaWdutFBEZZn`; `npm run build` passed with only the large chunk warning; local, LAN, Auth, Firestore, Hosting and Emulator UI URLs returned 200; built JS contains emulator host/ports, `Claim ride`, `Ride taken`, `Choose a ride`, road-snapping text and `rb-dialog`, and no longer contains `Request again in`; built CSS contains dialog/backdrop, reduced-motion and marker transform rules.

### 2026-11-29 — Ride feedback cleanup and always-visible vehicle icons

- **Area:** UI / docs
- **Files:** `src/pages/RiderHome.jsx`, `src/pages/DriverHome.jsx`, `src/pages/PlanRide.jsx`, `src/pages/SettingsPage.jsx`, `src/pages/ProfilePage.jsx`, `src/components/ui/MapCanvas.jsx`, `src/components/ui/primitives.jsx`, `src/services/rideService.js`, `src/App.jsx`, `src/index.css`, `PROJECT_DOCUMENTATION.md`
- **Change:** Added a 3-second animated **Request again** countdown that removes cancelled/declined ride cards from the rider sheet; added separate `/profile` history for the last 5 rider trips or driver jobs; moved profile identity out of Settings; replaced long green notice rectangles with compact colour-coded auto-dismissing toasts; added deterministic fallback positions and drawn SVG car/bus icons so online vehicle markers stay visible and roam until offline; added local rider-pin fallback from active driver requests; made shuttle dots pulse.
- **Behaviour:** Cancelled requests no longer persist in the ride sheet, red/green feedback disappears after 4 seconds, rider and driver histories live only under the profile icon with role-specific wording, and online cab/shared car icons are visible/moving on the rider map even before GPS permission or when test GPS falls outside UG. Rider pins now appear on the driver map while RTDB catches up.
- **Verified by:** `npm test` 5 passed; `npm run smoke` passed with ride `OjawNXyx9Sda56xRtIPn`; `npm run build` passed with only the large chunk warning; local, LAN, Hosting and Emulator UI URLs returned 200; built asset contains request-countdown text, fallback vehicle marker code, `/profile` and `192.168.100.51`/`9099`/`8080`/`9e3`/`5001`.

### 2026-11-28 — Uber-like ride flow and lifecycle redesign

- **Area:** Backend / UI / docs / smoke test
- **Files:** `functions/index.js`, `src/pages/RiderHome.jsx`, `src/pages/DriverHome.jsx`, `src/pages/PlanRide.jsx`, `src/pages/SettingsPage.jsx`, `src/components/ui/MapCanvas.jsx`, `src/components/ui/RequestPopup.jsx`, `src/components/ui/primitives.jsx`, `src/config/rides.js`, `src/services/rideService.js`, `src/App.jsx`, `src/components/ProtectedRoute.jsx`, `src/pages/Landing.jsx`, `src/pages/Login.jsx`, `src/pages/Signup.jsx`, `src/pages/MapScreen.jsx`, `scripts/smokeTest.cjs`, `PROJECT_DOCUMENTATION.md`
- **Change:** Split trip start from payment; added `startRide`, `confirmShuttlePickup`, `updateRidePickup`, shuttle no-seat-at-request, seat rollback on cancellation, minimal shuttle ping, driver contact mirrors, passenger-safe payment status, horizontal ride cards, Requesting/Found/Heading-to-destination states, closeable trip-started alert, route line/car easing, no-map planner with recent destinations, settings/payout page, and removed payout from the driver map.
- **Behaviour:** Riders get an Uber/Bolt-like flow with the map always visible and active ride details in a low draggable sheet. Drivers get compact phase-aware popups, “I'm in” for shuttles, and start/cash/complete controls. Payment is required before completion; cancellation is blocked after trip start.
- **Verified by:** `npm test` 5 passed; `npm run smoke` passed with shuttle pickup, start, cash, complete and post-start cancellation guard; `npm run build` passed with only the large chunk warning; local, LAN, Hosting emulator and Emulator UI URLs returned 200; built asset contains `192.168.100.51`, ports `9099`, `8080`, `9e3` (9000) and `5001`.

### 2026-11-28 — Clarified emulator vs real Firebase storage

- **Area:** Docs / architecture
- **Files:** `PROJECT_DOCUMENTATION.md`
- **Change:** Added an explicit section explaining that emulators store data locally and never write to the real Firebase console, why `demo-` projects are local-only, where to view emulator data, and what is required to switch to a real project.
- **Behaviour:** Contributors can distinguish local emulator verification from real Firebase deployment and know why the console appears empty.
- **Verified by:** Admin SDK count against local emulators: 7 Auth users; Firestore `users` 7, `rides` 4, `public_ride_tracking` 4, `vehicles` 2, `fareRules` 4, `places` 5; RTDB `liveLocations` 2, `riderPings` 2, `ridesMeta` 2, `vehicleDrivers` 2.

### 2026-11-28 — Built app now connects to emulators

- **Area:** Frontend config / build / docs
- **Files:** `src/firebase/config.js`, `PROJECT_DOCUMENTATION.md`, `README.md`
- **Change:** Removed the `import.meta.env.DEV` gate from emulator initialization. `VITE_USE_EMULATORS` is now the single source of truth and is honored by `npm run build` output served through the Firebase Hosting emulator.
- **Behaviour:** The built app under `http://localhost:5000/` now connects to local Auth/Firestore/RTDB/Functions instead of the nonexistent real `demo-roadbeacon` project. Production deployments must explicitly set `VITE_USE_EMULATORS=false`.
- **Verified by:** `npm run build` passed; rebuilt asset contains `192.168.100.51`, ports `9099`, `8080`, `9000` (`9e3` minified) and `5001` emulator connection calls.

### 2026-11-28 — Services restarted and LAN IP updated

- **Area:** Infra / local development / docs
- **Files:** `.env`, `PROJECT_DOCUMENTATION.md`
- **Change:** Both background services hit the 1-hour shell timeout and stopped. Restarted emulators and Vite with 24-hour timeouts. Detected that the Wi-Fi LAN IP changed from `10.107.50.167` to `192.168.100.51`, updated `VITE_EMULATOR_HOST`, restarted Vite, reran smoke to reseed in-memory emulator data, and refreshed documented URLs/UIDs.
- **Behaviour:** Local and phone URLs work again on the current LAN IP; multi-tab testing can resume.
- **Verified by:** `npm run smoke` passed; HTTP 200 for `localhost:5173`, `192.168.100.51:5173`, `192.168.100.51:9099`, `192.168.100.51:8080`.

### 2026-11-28 — Project documentation created

- **Area:** Docs / project governance
- **Files:** `PROJECT_DOCUMENTATION.md`, `README.md`
- **Change:** Created this full build/technical reference and added a pointer from the README. Established the rule that every future change updates this file.
- **Behaviour:** Contributors have one place to find architecture, data model, rules, functions, flows, testing, deployment, blockers and decisions.
- **Verified by:** File creation and README link check.

### 2026-11-28 — Map-first rider and driver UX

- **Area:** UI / maps / realtime
- **Files:** `src/pages/RiderHome.jsx`, `src/pages/DriverHome.jsx`, `src/components/ui/MapCanvas.jsx`, `src/components/ui/RequestPopup.jsx`, `src/components/ui/primitives.jsx`, `src/index.css`, `src/services/rideService.js`, `functions/index.js`, `vite.config.js`, `index.html`
- **Change:** Added “Where we headed?” bar, ride progress, active-ride restore, live online-vehicle subscription, seeded demo GPS, rider/vehicle labels, locate buttons, draggable sticky sheets and white theme color. Fixed MapLibre worker prebundling.
- **Behaviour:** Riders always see their active ride and driver marker; drivers see rider pings and request popups; panels stay pinned over the map with pull-up/down behavior.
- **Verified by:** `npm test`, `npm run smoke`, `npm run build`, local/LAN HTTP 200 checks.

### 2026-11-28 — Passenger-safe tracking and smoke coverage

- **Area:** Backend / rules / tests
- **Files:** `functions/index.js`, `firestore.rules`, `scripts/smokeTest.cjs`
- **Change:** Added `passengerId`, `origin`, `destination`, names and payment status to `public_ride_tracking`; smoke now verifies tracking ownership, ping coordinates, driver request names and seeded vehicle location.
- **Behaviour:** Rider can restore a ride after reload and driver sees pickup/destination context.
- **Verified by:** `npm run smoke` passed.

### 2026-11-28 — Earlier foundation and backend hardening

- **Area:** Full project foundation
- **Files:** Root config, `src/`, `functions/`, `scripts/`, rules
- **Change:** Built the React/Vite app, Firebase wiring, auth/roles, callables, fares, rides, payments, places, routes, map, admin UI, emulator scripts and friendly errors.
- **Behaviour:** RoadBeacon pilot works locally without Blaze or a real Firebase project.
- **Verified by:** `npm test`, `npm run smoke`, `npm run build`.

---

## 21. Quick reference

```bash
# Start everything
npm run emulators
npm run dev:host

# Verify everything
npm test
npm run smoke
npm run build

# Admin claim
npm run admin:claim -- <uid>

# Important URLs
http://localhost:5173/
http://<current-LAN-IP>:5173/
http://localhost:5173/#/plan
http://localhost:5173/#/profile
http://localhost:5173/#/settings
http://localhost:5173/#/admin
http://localhost:4000/

# Secret name
ROADBEACON_PAYSTACK_SECRET_KEY
```

When in doubt: **change code → update this file → run tests → report verification.**