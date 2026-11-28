# RoadBeacon

Campus ride sharing and live vehicle tracking for the UG Legon pilot.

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

Remaining work is hardening and pilot verification.

## Setup

### 1. Firebase console

In the new RoadBeacon project:

- **Authentication** → Sign-in method → enable **Email/Password**.
- **Firestore Database** and **Realtime Database** → already enabled.
- **Billing** → upgrade to **Blaze**. Cloud Functions requires it, and you only pay for what you use.
- Cloud Functions and Hosting can stay disabled until you are ready to deploy.

### 2. Local config

Copy `.env.example` to `.env` and fill it from **Project settings → Your apps → Web app → SDK setup**:

```bash
cp .env.example .env
```

`VITE_FIREBASE_DATABASE_URL` is your Realtime Database URL
(`https://<project>-default-rtdb.<region>.firebasedatabase.app`).

Install dependencies (already done once, safe to repeat):

```bash
npm install
cd functions && npm install && cd ..
```

Install the Firebase CLI and select your project:

```bash
npm install -g firebase-tools
firebase login
firebase use --add
```

### 3. Test locally first (recommended)

The app uses emulators by default for local development. In `.env` set:

```env
VITE_USE_EMULATORS=true
```

Then, in two terminals:

```bash
firebase emulators:start
npm run dev
```

Open the Emulator Suite UI and use the app normally. Rider/driver signup, fare seeding, ride requests and payments all work against emulators. Paystack calls will fail until a test key is set, but cash boarding and the rest of the flow can be tested.

To create the first platform admin in the emulator, create a user through the app, then set the claim from the Emulator Suite or by calling `adminSetRole` once Functions are available.

### 4. Deploy to the real project

When the emulator flow is working:

```bash
firebase deploy --only firestore:rules,database
npm run build
firebase deploy --only functions
firebase deploy --only hosting
```

Rules can be deployed before Blaze; Functions cannot.

### 5. Bootstrap the first platform admin

After Functions are deployed:

1. Sign up a rider in the app and copy its UID from Authentication.
2. In the emulator or a trusted admin script, call `adminSetRole` with `{ uid, role: "platformAdmin" }`.
3. Sign in again so the custom claim is refreshed.
4. Open `/admin` and tap **Seed default fares**.

Never set `platformAdmin` from client-side code.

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
QR boarding is optional; the in-app Pay button and "I have paid" confirmation
are always available. Offline cash boarding is recorded by the driver and is
clearly marked as cash in the records.

## Implemented callable functions

- `signupRider`
- `signupDriver`
- `setDriverOnline`
- `adminSetRole`
- `adminUpsertFareRule`, `seedFareRules`
- `requestRide`, `acceptRide`, `cancelRide`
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
