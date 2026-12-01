// End-to-end smoke test against the local Firebase emulators.
// Usage: npm run smoke
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const functionsRequire = createRequire(path.resolve(__dirname, '..', 'functions', 'package.json'));
const { initializeApp } = functionsRequire('firebase-admin/app');
const { getAuth } = functionsRequire('firebase-admin/auth');
const { getFirestore } = functionsRequire('firebase-admin/firestore');
const { getDatabase } = functionsRequire('firebase-admin/database');

const envPath = path.resolve(__dirname, '..', '.env');
const envText = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
const envValue = (key) => {
  const match = envText.match(new RegExp(`^${key}\\s*=\\s*(.+)$`, 'm'));
  return match ? match[1].trim().replace(/^["']|["']$/g, '') : null;
};

const projectId = envValue('VITE_FIREBASE_PROJECT_ID') || 'demo-roadbeacon';
const apiKey = envValue('VITE_FIREBASE_API_KEY') || 'demo-api-key';
const FUNCTIONS_URL = `http://127.0.0.1:5001/${projectId}/us-central1`;
const AUTH_URL = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';

process.env.GCLOUD_PROJECT = projectId;
process.env.GOOGLE_CLOUD_PROJECT = projectId;
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_DATABASE_EMULATOR_HOST = '127.0.0.1:9000';

initializeApp({
  projectId,
  databaseURL: envValue('VITE_FIREBASE_DATABASE_URL')
    || `https://${projectId}-default-rtdb.firebaseio.com`,
});
const adminAuth = getAuth();
const db = getFirestore();
const rtdb = getDatabase();

const USERS = {
  admin: { email: 'admin@roadbeacon.test', password: 'Pilot123!', displayName: 'Pilot Admin' },
  rider: { email: 'rider@roadbeacon.test', password: 'Pilot123!', displayName: 'Pilot Rider', phone: '0240000001' },
  driver: { email: 'driver@roadbeacon.test', password: 'Pilot123!', displayName: 'Pilot Driver', phone: '0240000002' },
  secondDriver: { email: 'secondshuttle@roadbeacon.test', password: 'Pilot123!', displayName: 'Pilot Shuttle Two', phone: '0240000006' },
  cabDriver: { email: 'cabdriver@roadbeacon.test', password: 'Pilot123!', displayName: 'Pilot Cab Driver', phone: '0240000003' },
  soloRider: { email: 'solorider@roadbeacon.test', password: 'Pilot123!', displayName: 'Pilot Solo Rider', phone: '0240000004' },
  rejectRider: { email: 'rejectrider@roadbeacon.test', password: 'Pilot123!', displayName: 'Pilot Reject Rider', phone: '0240000005' },
};

const ORIGIN = { id: 'commonwealth_hall', name: 'Commonwealth Hall', latitude: 5.6501, longitude: -0.1874 };
const DESTINATION = { id: 'main_campus_gate', name: 'Main Campus Gate', latitude: 5.6494, longitude: -0.1867 };

// Smoke accounts are real Auth-backed accounts, but they are test data. Track
// them so the run always takes them offline and removes their GPS on exit.
const testDriverSessions = [];
const testRiderUids = [];

async function cleanupTestDrivers() {
  const sessions = testDriverSessions.splice(0);
  for (const session of sessions) {
    try {
      await db.collection('vehicles').doc(session.vehicleId).update({
        status: 'offline',
        updatedAt: new Date(),
      });
      await db.collection('driverProfiles').doc(session.user.uid).set({
        online: false,
        updatedAt: new Date(),
      }, { merge: true });
      await rtdb.ref(`liveLocations/${session.vehicleId}`).remove();
    } catch (error) {
      console.error(`Cleanup failed for ${session.vehicleId}: ${error.message}`);
    }
  }

  const pingsSnapshot = await rtdb.ref('riderPings').get();
  if (pingsSnapshot.exists()) {
    const testUids = new Set(testRiderUids);
    await Promise.all(Object.entries(pingsSnapshot.val()).map(([rideId, ping]) => (
      testUids.has(ping?.passengerId)
        ? rtdb.ref(`riderPings/${rideId}`).remove()
        : Promise.resolve()
    )));
  }
}

async function broadcastTestGps(token, vehicleId, point) {
  await call('updateDriverLocation', {
    vehicleId,
    latitude: point.latitude,
    longitude: point.longitude,
    heading: 0,
    speed: 0,
  }, token);
}

async function findUser(email) {
  try {
    return await adminAuth.getUserByEmail(email);
  } catch (error) {
    if (error.code === 'auth/user-not-found') return null;
    throw error;
  }
}

async function signIn(email, password) {
  const response = await fetch(`${AUTH_URL}/accounts:signInWithPassword?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`Auth sign-in failed for ${email}: ${JSON.stringify(body)}`);
  return body.idToken;
}

async function call(name, data, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${FUNCTIONS_URL}/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data }),
  });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`${name} returned non-JSON (${response.status}): ${text.slice(0, 200)}`);
  }
  if (!response.ok) throw new Error(`${name} failed: ${JSON.stringify(body)}`);
  return body.result;
}

async function expectFailure(name, data, token, snippet) {
  try {
    await call(name, data, token);
  } catch (error) {
    if (error.message.includes(snippet)) return;
    throw new Error(`${name} failed unexpectedly: ${error.message}`);
  }
  throw new Error(`${name} unexpectedly succeeded.`);
}

async function ensureRider(key) {
  let user = await findUser(USERS[key].email);
  if (!user) {
    const result = await call('signupRider', USERS[key]);
    user = await adminAuth.getUser(result.uid);
  }
  return user;
}

async function ensureDriver(key, vehicle) {
  let user = await findUser(USERS[key].email);
  let vehicleId;
  if (!user) {
    const result = await call('signupDriver', { ...USERS[key], vehicle });
    user = await adminAuth.getUser(result.uid);
    vehicleId = result.vehicleId;
  } else {
    const profile = await db.collection('users').doc(user.uid).get();
    vehicleId = profile.get('vehicleId');
  }
  if (!vehicleId) throw new Error(`${key} has no assigned vehicle.`);
  return { user, vehicleId };
}

async function resetRider(uid, vehicleIds = []) {
  const previousRides = await db.collection('rides').where('passengerId', '==', uid).get();
  for (const rideDoc of previousRides.docs) {
    if (!['requested', 'accepted', 'onboard'].includes(rideDoc.get('status'))) continue;
    const rideId = rideDoc.id;
    const offerIds = rideDoc.get('offerIds') || [];
    await rideDoc.ref.update({
      status: 'cancelled',
      cancelReason: 'smoke reset',
      cancelledAt: new Date(),
    });
    for (const offerId of offerIds) {
      await db.collection('driver_ride_offers').doc(offerId).set({
        status: 'cancelled',
        updatedAt: new Date(),
      }, { merge: true });
    }
    await rtdb.ref(`riderPings/${rideId}`).remove();
    await rtdb.ref(`ridesMeta/${rideId}`).remove();
  }
  for (const vehicleId of vehicleIds.filter(Boolean)) {
    await db.collection('vehicles').doc(vehicleId).update({
      reservedSeats: 0,
      occupiedSeats: 0,
      seatsFull: false,
    });
  }
}

async function offerDoc(rideId, driverId) {
  const snap = await db.collection('driver_ride_offers').doc(`${rideId}__${driverId}`).get();
  return snap.exists ? snap.data() : null;
}

async function main() {
  console.log(`Project: ${projectId}`);

  // Admin claims are granted through the trusted Admin SDK path, never by a client.
  let adminUser = await findUser(USERS.admin.email);
  if (!adminUser) adminUser = await adminAuth.createUser(USERS.admin);
  await adminAuth.setCustomUserClaims(adminUser.uid, { role: 'platformAdmin', platformAdmin: true });
  await db.collection('users').doc(adminUser.uid).set({
    uid: adminUser.uid,
    role: 'platformAdmin',
    email: USERS.admin.email,
    displayName: USERS.admin.displayName,
    updatedAt: new Date(),
  }, { merge: true });

  const riderUser = await ensureRider('rider');
  const soloRiderUser = await ensureRider('soloRider');
  const rejectRiderUser = await ensureRider('rejectRider');

  const shuttleDriver = await ensureDriver('driver', {
    type: 'shuttle', capacity: 36, registration: 'UG-Pilot-1',
  });
  const secondShuttleDriver = await ensureDriver('secondDriver', {
    type: 'shuttle', capacity: 30, registration: 'UG-Pilot-2',
  });
  const cabDriver = await ensureDriver('cabDriver', {
    type: 'cab', capacity: 4, registration: 'UG-Pilot-Cab',
  });

  const allVehicleIds = [shuttleDriver.vehicleId, secondShuttleDriver.vehicleId, cabDriver.vehicleId];
  await resetRider(riderUser.uid, allVehicleIds);
  await resetRider(soloRiderUser.uid, allVehicleIds);
  await resetRider(rejectRiderUser.uid, allVehicleIds);

  const adminToken = await signIn(USERS.admin.email, USERS.admin.password);
  const riderToken = await signIn(USERS.rider.email, USERS.rider.password);
  const shuttleToken = await signIn(USERS.driver.email, USERS.driver.password);
  const secondShuttleToken = await signIn(USERS.secondDriver.email, USERS.secondDriver.password);
  const cabDriverToken = await signIn(USERS.cabDriver.email, USERS.cabDriver.password);
  const soloRiderToken = await signIn(USERS.soloRider.email, USERS.soloRider.password);
  const rejectRiderToken = await signIn(USERS.rejectRider.email, USERS.rejectRider.password);

  testDriverSessions.push(
    { user: shuttleDriver.user, vehicleId: shuttleDriver.vehicleId },
    { user: secondShuttleDriver.user, vehicleId: secondShuttleDriver.vehicleId },
    { user: cabDriver.user, vehicleId: cabDriver.vehicleId },
  );
  testRiderUids.push(riderUser.uid, soloRiderUser.uid, rejectRiderUser.uid);

  await expectFailure('signupRider', USERS.rider, null, 'already exists');

  // 1. Seed platform-owned fares and campus places.
  const fares = await call('seedFareRules', {}, adminToken);
  const places = await call('seedUgPlaces', {}, adminToken);

  // 2. Every eligible online shuttle receives the same offer.
  await call('setDriverOnline', { vehicleId: shuttleDriver.vehicleId, online: true }, shuttleToken);
  await call('setDriverOnline', { vehicleId: secondShuttleDriver.vehicleId, online: true }, secondShuttleToken);

  // Going online must not invent a marker. The driver appears only after a real
  // GPS broadcast, and that broadcast must be attributed to the driver account.
  const beforeGps = await rtdb.ref(`liveLocations/${shuttleDriver.vehicleId}`).get();
  if (beforeGps.exists()) throw new Error('Going online created a synthetic map position.');
  await broadcastTestGps(shuttleToken, shuttleDriver.vehicleId, ORIGIN);
  const liveLocation = await rtdb.ref(`liveLocations/${shuttleDriver.vehicleId}`).get();
  if (!liveLocation.exists()) throw new Error('Real GPS broadcast did not create a map position.');
  const livePoint = liveLocation.val();
  if (livePoint.demo === true) throw new Error('Driver location is still a demo point.');
  if (livePoint.driverId !== shuttleDriver.user.uid) {
    throw new Error('Live location is not attributed to the signed-in driver.');
  }
  if (Math.abs(Number(livePoint.latitude) - ORIGIN.latitude) > 0.0001
    || Math.abs(Number(livePoint.longitude) - ORIGIN.longitude) > 0.0001) {
    throw new Error('Live location does not match the real GPS broadcast.');
  }

  const shuttleRequest = {
    rideType: 'shuttle',
    requestedSeats: 1,
    origin: ORIGIN,
    destination: DESTINATION,
  };
  const shuttleRide = await call('requestRide', shuttleRequest, riderToken);
  if (shuttleRide.status !== 'requested') throw new Error('Broadcast ride was not left pending.');
  if (shuttleRide.offerCount < 2) throw new Error('Ride was not broadcast to all eligible drivers.');
  await expectFailure('requestRide', shuttleRequest, riderToken, 'active ride');

  const firstOffer = await offerDoc(shuttleRide.rideId, shuttleDriver.user.uid);
  const secondOffer = await offerDoc(shuttleRide.rideId, secondShuttleDriver.user.uid);
  if (!firstOffer || !secondOffer) throw new Error('Broadcast offers are missing.');
  if (firstOffer.status !== 'offered' || secondOffer.status !== 'offered') {
    throw new Error('Broadcast offers are not pending for both drivers.');
  }

  const rawRide = await db.collection('rides').doc(shuttleRide.rideId).get();
  if (rawRide.get('driverId') || rawRide.get('vehicleId')) {
    throw new Error('Rider preselected a driver in a broadcast request.');
  }

  // The platform fee is GHS 0.80, never GHS 8.00.
  const quote = await call('getRideQuote', { rideId: shuttleRide.rideId }, riderToken);
  if (quote.platformFeePesewas !== 80) throw new Error(`Expected an 80-pesewa fee, got ${quote.platformFeePesewas}.`);
  if (quote.baseFarePesewas !== 350) throw new Error(`Expected a 350-pesewa shuttle fare, got ${quote.baseFarePesewas}.`);

  const pingSnap = await rtdb.ref(`riderPings/${shuttleRide.rideId}`).get();
  if (!pingSnap.exists()) throw new Error('Rider ping is missing in RTDB.');
  if (pingSnap.val().origin?.latitude == null) throw new Error('Rider ping is missing map coordinates.');
  if (pingSnap.val().minimal !== true) throw new Error('Shuttle rider ping is not minimal.');

  // First valid claim wins; the losing driver's offer is marked "taken".
  await call('acceptRide', { rideId: shuttleRide.rideId }, shuttleToken);
  const afterClaim = await db.collection('driver_ride_offers').doc(`${shuttleRide.rideId}__${secondShuttleDriver.user.uid}`).get();
  if (afterClaim.get('status') !== 'taken') throw new Error('Losing driver did not see "Ride taken".');
  await expectFailure(
    'acceptRide',
    { rideId: shuttleRide.rideId },
    secondShuttleToken,
    'Another driver accepted',
  );

  const driverMirror = await db.collection('driver_ride_requests').doc(shuttleRide.rideId).get();
  if (driverMirror.get('driverId') !== shuttleDriver.user.uid) {
    throw new Error('Claiming driver was not assigned to the ride.');
  }
  if (driverMirror.get('passengerName') !== USERS.rider.displayName) {
    throw new Error('Driver mirror is missing the rider name.');
  }
  if (driverMirror.get('passengerPhone') !== USERS.rider.phone) {
    throw new Error('Driver mirror is missing the rider phone.');
  }

  // Claiming does not count a shuttle seat. Only "I'm in" does.
  const vehicleBeforePickup = await db.collection('vehicles').doc(shuttleDriver.vehicleId).get();
  if (Number(vehicleBeforePickup.get('reservedSeats') || 0) !== 0
    || Number(vehicleBeforePickup.get('occupiedSeats') || 0) !== 0) {
    throw new Error('Shuttle claim reserved or counted a seat before pickup.');
  }

  await call('confirmShuttlePickup', { rideId: shuttleRide.rideId }, shuttleToken);
  const vehicleAfterPickup = await db.collection('vehicles').doc(shuttleDriver.vehicleId).get();
  if (Number(vehicleAfterPickup.get('occupiedSeats') || 0) !== 1) {
    throw new Error('Shuttle pickup did not increment onboard seats.');
  }

  await call('markCashBoarding', { rideId: shuttleRide.rideId }, shuttleToken);
  await call('startRide', { rideId: shuttleRide.rideId }, riderToken);
  await call('completeRide', { rideId: shuttleRide.rideId }, shuttleToken);

  const rideSnap = await db.collection('rides').doc(shuttleRide.rideId).get();
  const trackingSnap = await db.collection('public_ride_tracking').doc(shuttleRide.trackingId).get();
  const vehicleAfterComplete = await db.collection('vehicles').doc(shuttleDriver.vehicleId).get();

  if (rideSnap.get('status') !== 'completed') throw new Error('Shuttle ride did not complete.');
  if (!rideSnap.get('passengerName')) throw new Error('Rider details missing from ride.');
  if (rideSnap.get('paymentStatus') !== 'cash') throw new Error('Cash payment was not recorded.');
  if (Number(vehicleAfterComplete.get('occupiedSeats') || 0) !== 0) {
    throw new Error('Shuttle seat was not released after completion.');
  }
  if (!trackingSnap.exists) throw new Error('Public tracking document is missing.');
  if (trackingSnap.get('passengerId') !== riderUser.uid) throw new Error('Tracking is missing the passenger id.');
  if (!trackingSnap.get('driverName')) throw new Error('Tracking is missing the driver name.');
  if (trackingSnap.get('paymentStatus') !== 'cash') throw new Error('Tracking is missing payment status.');

  // A second shuttle can still be cancelled after pickup but before the trip starts.
  const cancellationRide = await call('requestRide', shuttleRequest, riderToken);
  await call('acceptRide', { rideId: cancellationRide.rideId }, shuttleToken);
  await call('confirmShuttlePickup', { rideId: cancellationRide.rideId }, shuttleToken);
  await call('cancelRide', { rideId: cancellationRide.rideId, reason: 'Smoke cancellation' }, riderToken);
  const vehicleAfterCancel = await db.collection('vehicles').doc(shuttleDriver.vehicleId).get();
  if (Number(vehicleAfterCancel.get('occupiedSeats') || 0) !== 0) {
    throw new Error('Cancelled shuttle seat was not released.');
  }

  // 3. Solo cab keeps explicit Accept/Reject with full rider details.
  await call('setDriverOnline', { vehicleId: cabDriver.vehicleId, online: true }, cabDriverToken);
  const soloRequest = {
    rideType: 'solo',
    requestedSeats: 1,
    origin: ORIGIN,
    destination: DESTINATION,
  };
  const soloRide = await call('requestRide', soloRequest, soloRiderToken);
  if (soloRide.status !== 'requested') throw new Error('Solo cab ride was not left pending.');

  const soloOffer = await offerDoc(soloRide.rideId, cabDriver.user.uid);
  const shuttleDriverSoloOffer = await offerDoc(soloRide.rideId, shuttleDriver.user.uid);
  if (!soloOffer || shuttleDriverSoloOffer) throw new Error('Solo offers were not limited to cab drivers.');
  if (soloOffer.passengerName !== USERS.soloRider.displayName
    || soloOffer.passengerPhone !== USERS.soloRider.phone
    || !soloOffer.destinationName || !soloOffer.originName) {
    throw new Error('Solo offer is missing rider name, phone, pickup or destination.');
  }

  await call('acceptRide', { rideId: soloRide.rideId }, cabDriverToken);
  const acceptedSnap = await db.collection('rides').doc(soloRide.rideId).get();
  const acceptedMirror = await db.collection('driver_ride_requests').doc(soloRide.rideId).get();
  if (acceptedSnap.get('status') !== 'accepted') throw new Error('Driver accept did not accept the ride.');
  if (!acceptedSnap.get('driverName') || !acceptedSnap.get('vehicleRegistration')) {
    throw new Error('Accepted ride is missing driver contact details.');
  }
  if (acceptedMirror.get('passengerPhone') !== USERS.soloRider.phone) {
    throw new Error('Driver mirror lost the rider phone after claim.');
  }

  await call('startRide', { rideId: soloRide.rideId }, soloRiderToken);
  await expectFailure(
    'cancelRide',
    { rideId: soloRide.rideId, reason: 'Too late' },
    soloRiderToken,
    'Trip already started',
  );
  await call('markCashBoarding', { rideId: soloRide.rideId }, cabDriverToken);
  await call('completeRide', { rideId: soloRide.rideId }, cabDriverToken);
  const completedSnap = await db.collection('rides').doc(soloRide.rideId).get();
  if (completedSnap.get('status') !== 'completed') throw new Error('Solo ride did not complete.');

  const rejectRideResult = await call('requestRide', soloRequest, rejectRiderToken);
  if (rejectRideResult.status !== 'requested') throw new Error('Reject ride was not left pending.');
  await call('rejectRide', { rideId: rejectRideResult.rideId, reason: 'Test rejection' }, cabDriverToken);
  const rejectedSnap = await db.collection('rides').doc(rejectRideResult.rideId).get();
  if (rejectedSnap.get('status') !== 'cancelled') throw new Error('Driver reject did not cancel the ride.');

  // Test accounts must not linger online as live map traffic after verification.
  await cleanupTestDrivers();
  const remainingLocations = await rtdb.ref('liveLocations').get();
  const remaining = remainingLocations.exists() ? remainingLocations.val() : {};
  for (const vehicleId of allVehicleIds) {
    if (remaining[vehicleId]) throw new Error(`Test vehicle ${vehicleId} still has a live map position.`);
    const vehicleSnap = await db.collection('vehicles').doc(vehicleId).get();
    if (vehicleSnap.get('status') !== 'offline') {
      throw new Error(`Test vehicle ${vehicleId} was left online.`);
    }
  }

  console.log('Smoke test passed.');
  console.log(`Admin UID: ${adminUser.uid}`);
  console.log(`Rider UID: ${riderUser.uid}`);
  console.log(`Shuttle driver UID: ${shuttleDriver.user.uid}`);
  console.log(`Second shuttle UID: ${secondShuttleDriver.user.uid}`);
  console.log(`Cab driver UID: ${cabDriver.user.uid}`);
  console.log(`Solo rider UID: ${soloRiderUser.uid}`);
  console.log(`Reject rider UID: ${rejectRiderUser.uid}`);
  console.log(`Shuttle vehicle: ${shuttleDriver.vehicleId}`);
  console.log(`Second shuttle vehicle: ${secondShuttleDriver.vehicleId}`);
  console.log(`Cab vehicle: ${cabDriver.vehicleId}`);
  console.log(`Shuttle ride/tracking: ${shuttleRide.rideId} / ${shuttleRide.trackingId}`);
  console.log(`Fares seeded: ${fares.seeded}; places seeded: ${places.seeded}`);
  process.exit(0);
}

main().catch(async (error) => {
  console.error(error);
  try {
    await cleanupTestDrivers();
  } catch (cleanupError) {
    console.error(`Test-driver cleanup failed: ${cleanupError.message}`);
  }
  process.exit(1);
});
