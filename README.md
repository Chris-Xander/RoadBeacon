# RoadBeacon

Campus ride sharing and live vehicle tracking for the UG Legon pilot.

**Project documentation:** See [`PROJECT_DOCUMENTATION.md`](./PROJECT_DOCUMENTATION.md) for the full build details, architecture, data model, rules, functions, flows, testing, deployment runbook and change log. This file must be updated with every new change.

## Current milestone

Foundation plus ride requests:

- React + Vite PWA scaffold with HashRouter
- Firebase Auth, Firestore and Realtime Database wiring
- Rider and driver signup with server-created roles
- Driver vehicle registration and online/offline status
- Role-gated rider, driver and platform-admin screens
- MapLibre map placeholder
- Firestore and Realtime Database security rules
- Admin fare rules with seeded defaults
- Ride requests, driver acceptance, boarding and completion
- Transaction-enforced capacity and solo exclusivity
- Passenger-safe `public_ride_tracking` mirror and driver `driver_ride_requests` mirror (raw `rides` and `ridePayments` are admin-only)
- Paystack test-mode payments with locked fare quotes and split settlement
- Driver subaccounts, signed webhook, optional QR boarding, cash fallback, refunds
- RoadBeacon Places with Fuse.js search and admin-reviewed suggestions
- Driver-defined shuttle routes and destination bus markers
- Live vehicle GPS and rider pings in Realtime Database, rendered on MapLibre
- Map-first rider home with a “Where we headed?” bar, visible active-ride progress and 1-seat ride cards
- Sticky, draggable driver/rider panels (30% collapsed, 80% expanded) over a persistent map
- Active rides restored after reload from the passenger-safe tracking mirror

Remaining work is hardening and pilot verification.

## Fastest local start (no Firebase project, no Blaze)

The repo is preconfigured with a dummy `demo-roadbeacon` project in `.env`.
Firebase emulators treat `demo-` projects as local-only, so no real project,
account, or billing is needed.

```bash
npm run emulators
npm run dev
```

For a one-command end-to-end check of auth, seeding, ride request and cash boarding:

```bash
npm run smoke
```

`VITE_USE_EMULATORS=true` now also applies to `npm run build`, so a build served by the Hosting emulator at `http://localhost:5000/` connects to the same local Auth, Firestore, RTDB and Functions emulators. Set `VITE_USE_EMULATORS=false` before building for a real Firebase deployment.

It creates six test accounts (`admin@`, `rider@`, `driver@`, `cabdriver@`,
`solorider@`, `rejectrider@roadbeacon.test`, password `Pilot123!`) and prints their
UIDs. Each browser tab gets its own session, so you can sign in as the rider in
one tab and the driver in another. The smoke test also verifies duplicate-email
signup blocking, the one-active-ride rule, shared auto-dispatch, solo accept/reject
with rider details, cash boarding, the public tracking mirror and the rider ping.

Replace `.env` with your real web config only when you are ready to deploy.

## Setup

### 1. What requires Blaze and what does not

| Action | Blaze required? |
| --- | --- |
| Run Firebase emulators locally | **No** |
| Deploy Firestore / Realtime Database rules | **No** |
| Deploy Cloud Functions | **Yes** |
| `firebase functions:secrets:set` (Paystack key) | **Yes** |
| Deploy Hosting | **No** |

So you can build and test the entire app locally on the free Spark plan. Upgrade later only when you want to put Functions and Paystack on the live project.

### 2. Firebase console

- **Authentication → Sign-in method → enable Email/Password**.
- Firestore and Realtime Database are already enabled.
- Leave Billing on Spark for now.

### 3. Local config

```bash
cp .env.example .env
```

Fill in the web app config from **Project settings → Your apps → Web app**. Set:

```env
VITE_USE_EMULATORS=true
VITE_FIREBASE_DATABASE_URL=https://<your-project>-default-rtdb.<region>.firebasedatabase.app
```

The database URL is required even in emulator mode because the Firebase SDK reads it at startup. The host does not need to exist while emulators are running.

Install dependencies if needed:

```bash
npm install
cd functions && npm install && cd ..
```

Install the CLI and select the project (Spark is fine):

```bash
npm install -g firebase-tools
firebase login
firebase use --add
```

`firebase emulators:start` also needs **Java 11+** installed for the Firestore and Realtime Database emulators.

### 4. Run locally

Terminal 1:

```bash
firebase emulators:start
```

Terminal 2:

```bash
npm run dev
```

Open the app at the Vite URL and the Emulator Suite UI at `http://127.0.0.1:4000`.
The admin screen is at `/#/admin` (for example `http://localhost:5173/#/admin`).

After sign-in, riders land on a map-first Home screen with the **Where we headed?** bar. Tap it to change pickup/destination, choose a shuttle, shared cab or solo cab card, then request. The panel can be pulled up to 80% of the screen or dropped to 30% while staying pinned to the map. Drivers get the same sticky panel with solo Accept/Reject popups and pulsing **RIDER HERE** pings.

To test on your phone on the same Wi-Fi network, use the LAN address instead:

```bash
npm run emulators
npm run dev:host
```

Then open `http://<your-computer-LAN-IP>:5173/` on your phone. `.env` uses
`VITE_EMULATOR_HOST=auto`, so the app connects to the emulator ports on the same
hostname it was opened with. If DHCP changes the LAN IP, just use the new URL on
the phone — no `.env` edit, rebuild or dev-server restart is needed.

Driver markers come only from authenticated drivers broadcasting a real GPS
fix. Going online does not invent a position, and a driver without location
permission stays off the map until the browser sends a real coordinate. Going
offline removes the live position. The smoke test takes its test drivers
offline and deletes their GPS when it finishes, so test accounts do not linger
as live traffic.

### 5. Create the first platform admin in the emulator

1. In the app, register a rider account.
2. Copy that UID from **Emulator Suite UI → Authentication**.
3. Run:

   ```bash
   npm run admin:claim -- <uid>
   ```

4. Sign out and sign back in so the new custom claim is loaded.

Never set `platformAdmin` from client-side code.

### 6. Seed pilot data

Sign in as the admin and open `/admin`:

1. Tap **Seed default fares**.
2. Tap **Seed UG places**.
3. Verify the seeded coordinates with `adminUpsertPlace` or approve accurate suggestions.

### 7. Deploy later, when Blaze is available

```bash
firebase deploy --only firestore:rules,database
npm run build
firebase deploy --only functions
firebase functions:secrets:set ROADBEACON_PAYSTACK_SECRET_KEY
firebase deploy --only hosting
```

Rules and Hosting can go out before Blaze; Functions and the secret cannot.

## Payment configuration

RoadBeacon uses its **own** Paystack account, separate from OrderBeacon. Start in test mode.
Never reuse OrderBeacon's `PAYSTACK_SECRET_KEY`.

```bash
firebase functions:secrets:set ROADBEACON_PAYSTACK_SECRET_KEY
```

After deploying, register the webhook in the Paystack dashboard using the deployed
`paystackWebhook` URL and set the webhook event types to `charge.success`,
`charge.failed` and `refund.processed`.

Fares are quoted with a 10-minute lock that snapshots `fareRuleId` and `version`.
Passengers pay the Paystack processing fee so the net settlement is exactly
base fare + GHS 0.80 platform fee. The driver subaccount receives the base fare.
Shared rides are one seat per rider (fixed, not selectable) and are charged per
seat; cab solo is a flat vehicle price. Platform and processing fees follow the
same per-seat / flat model. QR boarding is optional; the in-app Pay button and
"I have paid" confirmation are always available. Offline cash boarding is
recorded by the driver and is clearly marked as cash in the records.

Shuttles and shared cabs dispatch automatically: the driver sees the rider name,
destination and pickup ping, and the vehicle moves toward the rider. Only solo
cab requests require an explicit driver **Accept** or **Reject** after reviewing
the rider's name, phone number and destination.

## Implemented callable functions

- `signupRider`
- `signupDriver`
- `setDriverOnline`
- `adminSetRole`
- `adminUpsertFareRule`, `seedFareRules`
- `requestRide`, `acceptRide`, `rejectRide`, `cancelRide`
- `boardRider`, `completeRide`
- `setSeatsFull`, `setOnboardCount`
- `getRideQuote`, `initiatePayment`, `paystackWebhook`
- `createDriverSubaccount`, `refreshDriverSubaccount`
- `createBoardingToken`, `recordScan`, `confirmBoarding`, `markCashBoarding`
- `requestRefund`, `approveRefund`, `overrideRefundDecision`
- `adminUpsertPlace`, `seedUgPlaces`, `suggestPlace`, `reviewPlaceSuggestion`
- `upsertShuttleRoute`, `startShuttleRun`, `endShuttleRun`, `updateDriverLocation`

All sensitive writes are backend-only; client rules default to deny.

## Repository structure

```text
src/
  features/        auth, passenger, driver, bookings, tracking, places, maps, admin
  components/      shared UI
  context/         app/session state
  firebase/        Firebase initialization
  hooks/           shared hooks
  pages/           routed screens
  services/        auth, vehicle, location, search
  utils/           helpers
functions/         Firebase Cloud Functions
```
