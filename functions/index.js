'use strict';

const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const crypto = require('crypto');
const { paystackRequest, verifyPaystackSignature, computeFareBreakdown } = require('./paystack');
const { initializeApp } = require('firebase-admin');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getDatabase, ServerValue } = require('firebase-admin/database');
const { getAuth } = require('firebase-admin/auth');

// Pin the project so local emulator startup never waits on cloud metadata.
// Deployed Cloud Functions always provide GCLOUD_PROJECT.
const projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID;
initializeApp(projectId ? {
  projectId,
  databaseURL: process.env.DATABASE_URL
    || process.env.FIREBASE_DATABASE_URL
    || `https://${projectId}-default-rtdb.firebaseio.com`,
} : undefined);

const db = getFirestore();
const authAdmin = getAuth();

function rtdb() {
  return getDatabase();
}

const ROLES = Object.freeze({
  RIDER: 'rider',
  DRIVER: 'driver',
  OPERATOR: 'operator',
  PLATFORM_ADMIN: 'platformAdmin',
});

function now() {
  return FieldValue.serverTimestamp();
}

function requireAuth(request) {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'You must be signed in.');
  }
  return request.auth;
}

function requireRole(request, role) {
  const auth = requireAuth(request);
  if (auth.token.role !== role) {
    throw new HttpsError('permission-denied', `Requires ${role} role.`);
  }
  return auth;
}

function requirePlatformAdmin(request) {
  const auth = requireAuth(request);
  if (auth.token.platformAdmin !== true) {
    throw new HttpsError('permission-denied', 'Platform admin access required.');
  }
  return auth;
}

function validateCredentials(data) {
  const email = String(data.email || '').trim().toLowerCase();
  const password = String(data.password || '');
  const displayName = String(data.displayName || '').trim();

  if (!/^\S+@\S+\.\S+$/.test(email)) {
    throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  }
  if (password.length < 6) {
    throw new HttpsError('invalid-argument', 'Password must be at least 6 characters.');
  }
  if (displayName.length < 2) {
    throw new HttpsError('invalid-argument', 'Enter your name.');
  }

  return { email, password, displayName };
}

function validateVehicle(data) {
  const type = String(data.type || '').trim();
  const capacity = Number(data.capacity);
  const registration = String(data.registration || '').trim().toUpperCase();

  if (!['shuttle', 'cab', 'campus_mobility'].includes(type)) {
    throw new HttpsError('invalid-argument', 'Choose a valid vehicle type.');
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) {
    throw new HttpsError('invalid-argument', 'Capacity must be between 1 and 100.');
  }
  if (registration.length < 3) {
    throw new HttpsError('invalid-argument', 'Enter the vehicle registration.');
  }

  return { type, capacity, registration };
}

async function createAuthUser({ email, password, displayName }, role, extraClaims = {}) {
  let userRecord;
  try {
    userRecord = await authAdmin.createUser({
      email,
      password,
      displayName,
    });
  } catch (error) {
    if (error.code === 'auth/email-already-exists') {
      throw new HttpsError(
        'already-exists',
        'An account with this email already exists. Please sign in instead.',
      );
    }
    throw error;
  }

  await authAdmin.setCustomUserClaims(userRecord.uid, {
    role,
    ...extraClaims,
  });

  return userRecord;
}

async function assertEmailAvailable(email) {
  let authUser = null;
  try {
    authUser = await authAdmin.getUserByEmail(email);
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
  }

  const profileSnap = await db.collection('users').where('email', '==', email).limit(1).get();
  const existingRole = profileSnap.empty ? null : profileSnap.docs[0].get('role');

  if (authUser || !profileSnap.empty) {
    if (existingRole === ROLES.DRIVER) {
      throw new HttpsError(
        'already-exists',
        'This email is already registered as a driver. Sign in to your driver account.',
      );
    }
    throw new HttpsError(
      'already-exists',
      'An account with this email already exists. Please sign in instead.',
    );
  }
}

exports.signupRider = onCall(async (request) => {
  const credentials = validateCredentials(request.data || {});
  const phone = String(request.data.phone || '').trim();

  await assertEmailAvailable(credentials.email);
  const userRecord = await createAuthUser(credentials, ROLES.RIDER);

  await db.collection('users').doc(userRecord.uid).set({
    uid: userRecord.uid,
    role: ROLES.RIDER,
    email: credentials.email,
    displayName: credentials.displayName,
    phone,
    createdAt: now(),
    updatedAt: now(),
  });

  return { uid: userRecord.uid, role: ROLES.RIDER };
});

exports.signupDriver = onCall(async (request) => {
  const credentials = validateCredentials(request.data || {});
  const phone = String(request.data.phone || '').trim();
  const vehicle = validateVehicle(request.data.vehicle || {});

  await assertEmailAvailable(credentials.email);
  const userRecord = await createAuthUser(credentials, ROLES.DRIVER);

  const operatorRef = db.collection('operators').doc();
  const vehicleRef = db.collection('vehicles').doc();
  const driverProfileRef = db.collection('driverProfiles').doc(userRecord.uid);

  const batch = db.batch();

  batch.set(operatorRef, {
    ownerUid: userRecord.uid,
    memberUids: [userRecord.uid],
    name: `${credentials.displayName} Operations`,
    createdAt: now(),
    updatedAt: now(),
  });

  batch.set(driverProfileRef, {
    uid: userRecord.uid,
    operatorId: operatorRef.id,
    displayName: credentials.displayName,
    email: credentials.email,
    phone,
    kycStatus: 'not_started',
    paystackSubaccountCode: null,
    subaccountVerified: false,
    online: false,
    createdAt: now(),
    updatedAt: now(),
  });

  batch.set(vehicleRef, {
    operatorId: operatorRef.id,
    driverId: userRecord.uid,
    type: vehicle.type,
    capacity: vehicle.capacity,
    registration: vehicle.registration,
    status: 'offline',
    reservedSeats: 0,
    occupiedSeats: 0,
    seatsFull: false,
    createdAt: now(),
    updatedAt: now(),
  });

  batch.set(db.collection('users').doc(userRecord.uid), {
    uid: userRecord.uid,
    role: ROLES.DRIVER,
    operatorId: operatorRef.id,
    vehicleId: vehicleRef.id,
    email: credentials.email,
    displayName: credentials.displayName,
    phone,
    createdAt: now(),
    updatedAt: now(),
  });

  await batch.commit();

  await rtdb().ref(`vehicleDrivers/${vehicleRef.id}`).set(userRecord.uid);

  return {
    uid: userRecord.uid,
    role: ROLES.DRIVER,
    operatorId: operatorRef.id,
    vehicleId: vehicleRef.id,
  };
});

exports.setDriverOnline = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const vehicleId = String(request.data.vehicleId || '').trim();
  const online = request.data.online === true;

  if (!vehicleId) {
    throw new HttpsError('invalid-argument', 'vehicleId is required.');
  }

  const vehicleRef = db.collection('vehicles').doc(vehicleId);
  const vehicleSnap = await vehicleRef.get();

  if (!vehicleSnap.exists || vehicleSnap.data().driverId !== auth.uid) {
    throw new HttpsError('permission-denied', 'This vehicle is not assigned to you.');
  }

  await vehicleRef.update({
    status: online ? 'online' : 'offline',
    updatedAt: now(),
  });

  await db.collection('driverProfiles').doc(auth.uid).update({
    online,
    updatedAt: now(),
  });

  // Going online never creates a map position. The driver appears only after
  // the browser sends a real GPS fix through updateDriverLocation. Going
  // offline removes the live position so no stale marker is left behind.
  if (!online) {
    await rtdb().ref(`liveLocations/${vehicleId}`).remove();
  }

  return { vehicleId, online };
});

exports.adminSetRole = onCall(async (request) => {
  requirePlatformAdmin(request);

  const uid = String(request.data.uid || '').trim();
  const role = String(request.data.role || '').trim();

  if (!uid || !Object.values(ROLES).includes(role)) {
    throw new HttpsError('invalid-argument', 'Valid uid and role are required.');
  }

  await authAdmin.setCustomUserClaims(uid, {
    role,
    platformAdmin: role === ROLES.PLATFORM_ADMIN,
  });

  await db.collection('users').doc(uid).set(
    { role, updatedAt: now() },
    { merge: true },
  );

  return { uid, role };
});

const FARE_MODELS = Object.freeze(['per_seat', 'flat']);

exports.adminUpsertFareRule = onCall(async (request) => {
  requirePlatformAdmin(request);

  const ruleId = String(request.data.ruleId || '').trim();
  const vehicleType = String(request.data.vehicleType || '').trim();
  const fareModel = String(request.data.fareModel || '').trim();
  const amountPesewas = Number(request.data.amountPesewas);
  const active = request.data.active !== false;

  if (!ruleId || !vehicleType) {
    throw new HttpsError('invalid-argument', 'ruleId and vehicleType are required.');
  }
  if (!FARE_MODELS.includes(fareModel)) {
    throw new HttpsError('invalid-argument', 'Invalid fare model.');
  }
  if (!Number.isInteger(amountPesewas) || amountPesewas < 0) {
    throw new HttpsError('invalid-argument', 'Amount must be a non-negative integer in pesewas.');
  }

  const auth = requireAuth(request);
  const ref = db.collection('fareRules').doc(ruleId);

  const version = await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    const nextVersion = snap.exists ? Number(snap.data().version || 0) + 1 : 1;

    transaction.set(ref, {
      ruleId,
      vehicleType,
      fareModel,
      amountPesewas,
      active,
      version: nextVersion,
      effectiveFrom: now(),
      updatedBy: auth.uid,
      updatedAt: now(),
    });

    return nextVersion;
  });

  return { ruleId, version };
});

exports.seedFareRules = onCall(async (request) => {
  requirePlatformAdmin(request);

  const auth = requireAuth(request);
  const defaults = [
    { ruleId: 'shuttle', vehicleType: 'shuttle', fareModel: 'per_seat', amountPesewas: 350 },
    { ruleId: 'cab_shared', vehicleType: 'cab_shared', fareModel: 'per_seat', amountPesewas: 500 },
    { ruleId: 'campus_mobility', vehicleType: 'campus_mobility', fareModel: 'per_seat', amountPesewas: 500 },
    { ruleId: 'cab_solo', vehicleType: 'cab_solo', fareModel: 'flat', amountPesewas: 1500 },
  ];

  const refs = defaults.map((rule) => db.collection('fareRules').doc(rule.ruleId))
  const snaps = await Promise.all(refs.map((ref) => ref.get()))
  const batch = db.batch()

  defaults.forEach((rule, index) => {
    if (snaps[index].exists) return
    batch.set(refs[index], {
      ...rule,
      active: true,
      version: 1,
      effectiveFrom: now(),
      updatedBy: auth.uid,
      updatedAt: now(),
    })
  })

  await batch.commit()

  return { seeded: defaults.length - snaps.filter((snap) => snap.exists).length }
});

const RIDE_STATUS = Object.freeze({
  REQUESTED: 'requested',
  ACCEPTED: 'accepted',
  ONBOARD: 'onboard',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
});

const RIDE_MODES = Object.freeze(['shared', 'solo']);
const RIDE_TYPES = Object.freeze(['shuttle', 'shared', 'solo']);

function normalizeRideType(data) {
  const raw = String(data?.rideType || data?.category || '').trim().toLowerCase();
  if (RIDE_TYPES.includes(raw)) return raw;
  // Older clients sent a vehicle id and ride mode. Keep them working without
  // allowing the client to preselect a driver in the new broadcast flow.
  if (String(data?.rideMode || '').trim().toLowerCase() === 'solo') return 'solo';
  return 'shared';
}

function rideTypeLabel(rideType) {
  if (rideType === 'solo') return 'Solo cab';
  if (rideType === 'shuttle') return 'Shuttle';
  return 'Shared cab';
}

function vehicleMatchesRide(vehicle, rideType) {
  const type = String(vehicle?.type || '').toLowerCase();
  if (rideType === 'shuttle') return type === 'shuttle';
  if (rideType === 'solo') return type === 'cab';
  return type === 'cab' || type === 'campus_mobility';
}

function vehicleHasRoom(vehicle, rideType) {
  if (String(vehicle?.status || '') !== 'online' || vehicle?.seatsFull === true) return false;
  if (!vehicle?.driverId) return false;
  const capacity = Number(vehicle.capacity || 0);
  const reserved = Number(vehicle.reservedSeats || 0);
  const occupied = Number(vehicle.occupiedSeats || 0);
  if (capacity < 1) return false;
  if (rideType === 'solo') return reserved === 0 && occupied === 0;
  return Math.max(reserved, occupied) + 1 <= capacity;
}

function offerId(rideId, driverId) {
  return `${rideId}__${driverId}`;
}

function offerRef(rideId, driverId) {
  return db.collection('driver_ride_offers').doc(offerId(rideId, driverId));
}

function validateLocation(value, label) {
  const location = value || {};
  const name = String(location.name || '').trim();
  const latitude = Number(location.latitude ?? location.lat);
  const longitude = Number(location.longitude ?? location.lng);

  if (!name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new HttpsError('invalid-argument', `${label} must include a name and coordinates.`);
  }

  return {
    id: location.id || null,
    name,
    latitude,
    longitude,
  };
}

function trackingRef(trackingId) {
  return db.collection('public_ride_tracking').doc(trackingId);
}

function driverRequestRef(rideId) {
  return db.collection('driver_ride_requests').doc(rideId);
}

async function driverContact(driverId, vehicle = {}) {
  const [userSnap, profileSnap] = await Promise.all([
    db.collection('users').doc(driverId).get(),
    db.collection('driverProfiles').doc(driverId).get(),
  ]);
  const user = userSnap.data() || {};
  const profile = profileSnap.data() || {};
  return {
    driverName: String(user.displayName || profile.displayName || 'RoadBeacon driver'),
    driverPhone: String(user.phone || profile.phone || ''),
    vehicleRegistration: String(vehicle.registration || ''),
    arrivalEtaMinutes: 3,
  };
}

exports.requestRide = onCall(async (request) => {
  const auth = requireRole(request, ROLES.RIDER);
  const rideType = normalizeRideType(request.data);
  const rideMode = rideType === 'solo' ? 'solo' : 'shared';
  const origin = validateLocation(request.data.origin, 'Origin');
  const destination = validateLocation(request.data.destination, 'Destination');

  // One rider = one seat. Shared rides are one seat by default; cab solo is a
  // flat price for the whole vehicle. Clients cannot change the seat count.
  const requestedSeats = 1;

  const passengerSnap = await db.collection('users').doc(auth.uid).get();
  const passenger = passengerSnap.data() || {};
  const passengerName = String(passenger.displayName || auth.token.name || auth.token.email || 'Rider');
  const passengerPhone = String(passenger.phone || '');

  // The rider asks for a ride type only. Every eligible online driver receives
  // an offer, and the first valid claim wins atomically in acceptRide.
  const onlineSnap = await db.collection('vehicles').where('status', '==', 'online').get();
  const candidateIds = onlineSnap.docs
    .map((doc) => ({ id: doc.id, vehicle: doc.data() }))
    .filter(({ vehicle }) => vehicleMatchesRide(vehicle, rideType) && vehicleHasRoom(vehicle, rideType))
    .map(({ id }) => id);

  if (!candidateIds.length) {
    throw new HttpsError(
      'failed-precondition',
      `No ${rideType === 'shuttle' ? 'shuttles' : 'drivers'} are available right now. Please try again shortly.`,
    );
  }

  const rideRef = db.collection('rides').doc();
  const trackingId = rideRef.id;

  await db.runTransaction(async (transaction) => {
    const activeRidesSnap = await transaction.get(
      db.collection('rides').where('passengerId', '==', auth.uid),
    );
    const hasActiveRide = activeRidesSnap.docs.some((doc) => (
      [RIDE_STATUS.REQUESTED, RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONBOARD].includes(doc.get('status'))
    ));
    if (hasActiveRide) {
      throw new HttpsError(
        'failed-precondition',
        'You already have an active ride. Complete or cancel it before requesting another.',
      );
    }

    // Re-read candidates inside the transaction so a driver going offline or
    // becoming full between the query and the write cannot receive the offer.
    const candidates = [];
    for (const vehicleId of candidateIds) {
      const vehicleSnap = await transaction.get(db.collection('vehicles').doc(vehicleId));
      if (vehicleSnap.exists && vehicleHasRoom(vehicleSnap.data(), rideType)) {
        candidates.push({ id: vehicleId, vehicle: vehicleSnap.data() });
      }
    }
    if (!candidates.length) {
      throw new HttpsError('failed-precondition', 'No drivers are available right now.');
    }

    const acceptedOfferIds = candidates.map(({ id, vehicle }) => offerId(rideRef.id, vehicle.driverId));
    const label = rideTypeLabel(rideType);

    transaction.set(rideRef, {
      rideId: rideRef.id,
      trackingId,
      passengerId: auth.uid,
      passengerName,
      passengerPhone,
      driverId: null,
      vehicleId: null,
      vehicleType: null,
      rideType,
      rideMode,
      requestedSeats,
      reservedSeatCount: 0,
      seatCounted: false,
      pickupConfirmed: false,
      tripStartedAt: null,
      startedBy: null,
      rideTypeLabel: label,
      origin,
      destination,
      originName: origin.name,
      destinationName: destination.name,
      status: RIDE_STATUS.REQUESTED,
      paymentStatus: 'unpaid',
      offerIds: acceptedOfferIds,
      eligibleVehicleIds: candidates.map(({ id }) => id),
      offerCount: acceptedOfferIds.length,
      acceptedAt: null,
      createdAt: now(),
      updatedAt: now(),
    });

    candidates.forEach(({ id, vehicle }) => {
      transaction.set(db.collection('driver_ride_offers').doc(offerId(rideRef.id, vehicle.driverId)), {
        offerId: offerId(rideRef.id, vehicle.driverId),
        rideId: rideRef.id,
        driverId: vehicle.driverId,
        vehicleId: id,
        vehicleType: vehicle.type,
        rideType,
        rideMode,
        requestedSeats,
        passengerId: auth.uid,
        passengerName,
        passengerPhone,
        origin,
        destination,
        originName: origin.name,
        destinationName: destination.name,
        rideTypeLabel: label,
        minimalRequest: rideType === 'shuttle',
        status: 'offered',
        createdAt: now(),
        updatedAt: now(),
      });
    });

    transaction.set(trackingRef(trackingId), {
      trackingId,
      rideId: rideRef.id,
      passengerId: auth.uid,
      vehicleId: null,
      vehicleType: null,
      rideType,
      rideMode,
      requestedSeats,
      passengerName,
      driverName: null,
      vehicleRegistration: null,
      rideTypeLabel: label,
      arrivalEtaMinutes: 3,
      capacity: null,
      effectiveOnboard: 0,
      pickupConfirmed: false,
      minimalRequest: rideType === 'shuttle',
      tripStartedAt: null,
      origin,
      destination,
      originName: origin.name,
      destinationName: destination.name,
      status: RIDE_STATUS.REQUESTED,
      paymentStatus: 'unpaid',
      createdAt: now(),
      lastUpdated: now(),
    });
  });

  const rtdbRef = rtdb();
  await rtdbRef.ref(`ridesMeta/${rideRef.id}`).set({
    passengerId: auth.uid,
    driverId: null,
  });
  await rtdbRef.ref(`riderPings/${rideRef.id}`).set({
    rideId: rideRef.id,
    passengerId: auth.uid,
    passengerName,
    vehicleId: null,
    vehicleIds: candidateIds,
    vehicleType: rideType === 'shuttle' ? 'shuttle' : 'cab',
    rideType,
    rideMode,
    minimal: rideType === 'shuttle',
    origin,
    destination,
    createdAt: Date.now(),
  });

  return { rideId: rideRef.id, trackingId, status: RIDE_STATUS.REQUESTED, offerCount: candidateIds.length };
});

exports.acceptRide = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const rideId = String(request.data.rideId || '').trim();
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }

  // Every online driver receives an offer. The transaction below makes the
  // first valid claim win; every other offer becomes "taken".
  const winningOfferRef = offerRef(rideId, auth.uid);
  const preOfferSnap = await winningOfferRef.get();
  if (!preOfferSnap.exists) {
    throw new HttpsError('permission-denied', 'You were not offered this ride.');
  }

  const vehicleId = String(preOfferSnap.get('vehicleId') || '');
  const vehicleRef = db.collection('vehicles').doc(vehicleId);
  const preVehicleSnap = await vehicleRef.get();
  const contact = preVehicleSnap.exists
    ? await driverContact(auth.uid, preVehicleSnap.data())
    : { driverName: 'RoadBeacon driver', driverPhone: '', vehicleRegistration: '', arrivalEtaMinutes: 3 };
  const rideType = String(preOfferSnap.get('rideType') || 'shared');
  const label = rideTypeLabel(rideType);

  await db.runTransaction(async (transaction) => {
    const rideSnap = await transaction.get(db.collection('rides').doc(rideId));
    if (!rideSnap.exists) {
      throw new HttpsError('not-found', 'Ride not found.');
    }
    const ride = rideSnap.data();
    if (ride.driverId && ride.driverId !== auth.uid) {
      throw new HttpsError('failed-precondition', 'Another driver accepted this ride.');
    }
    if (ride.status !== RIDE_STATUS.REQUESTED) {
      throw new HttpsError('failed-precondition', 'Ride is no longer pending.');
    }

    const offerSnap = await transaction.get(winningOfferRef);
    if (!offerSnap.exists || offerSnap.get('status') !== 'offered') {
      throw new HttpsError('failed-precondition', 'This offer is no longer available.');
    }

    const vehicleSnap = await transaction.get(vehicleRef);
    if (!vehicleSnap.exists || !vehicleHasRoom(vehicleSnap.data(), rideType)) {
      throw new HttpsError('failed-precondition', 'This vehicle is no longer available.');
    }
    const vehicle = vehicleSnap.data();
    if (vehicle.driverId !== auth.uid) {
      throw new HttpsError('permission-denied', 'Vehicle is not assigned to you.');
    }

    const capacity = Number(vehicle.capacity || 0);
    const reserved = Number(vehicle.reservedSeats || 0);
    const occupied = Number(vehicle.occupiedSeats || 0);
    const isShuttle = rideType === 'shuttle';
    const reserveCount = isShuttle ? 0 : rideType === 'solo' ? capacity : 1;
    // Claiming a shuttle only assigns the driver. The seat is neither reserved
    // nor counted until that driver taps "I'm in" at the pickup point.
    const reservedIncrement = reserveCount;
    const occupiedIncrement = 0;

    transaction.update(db.collection('rides').doc(rideId), {
      driverId: auth.uid,
      vehicleId,
      vehicleType: vehicle.type,
      status: RIDE_STATUS.ACCEPTED,
      reservedSeatCount: reserveCount,
      seatCounted: false,
      pickupConfirmed: false,
      pickupConfirmedAt: null,
      ...contact,
      rideTypeLabel: label,
      acceptedAt: now(),
      updatedAt: now(),
    });

    transaction.update(winningOfferRef, {
      status: 'accepted',
      claimedAt: now(),
      updatedAt: now(),
    });
    (Array.isArray(ride.offerIds) ? ride.offerIds : [])
      .filter((id) => id !== offerId(rideId, auth.uid))
      .forEach((id) => transaction.update(db.collection('driver_ride_offers').doc(id), {
        status: 'taken',
        updatedAt: now(),
      }));

    transaction.set(driverRequestRef(rideId), {
      ...ride,
      rideId,
      driverId: auth.uid,
      vehicleId,
      vehicleType: vehicle.type,
      status: RIDE_STATUS.ACCEPTED,
      reservedSeatCount: reserveCount,
      seatCounted: false,
      pickupConfirmed: false,
      minimalRequest: isShuttle,
      ...contact,
      rideTypeLabel: label,
      acceptedAt: now(),
      updatedAt: now(),
    });

    transaction.update(vehicleRef, {
      reservedSeats: reserved + reservedIncrement,
      occupiedSeats: occupied + occupiedIncrement,
      updatedAt: now(),
    });
    transaction.set(trackingRef(ride.trackingId), {
      status: RIDE_STATUS.ACCEPTED,
      vehicleId,
      vehicleType: vehicle.type,
      driverName: contact.driverName,
      vehicleRegistration: contact.vehicleRegistration,
      rideTypeLabel: label,
      arrivalEtaMinutes: contact.arrivalEtaMinutes,
      reservedSeatCount: reserveCount,
      seatCounted: false,
      pickupConfirmed: false,
      effectiveOnboard: Math.max(reserved + reservedIncrement, occupied + occupiedIncrement),
      lastUpdated: now(),
    }, { merge: true });
  });

  await rtdb().ref(`ridesMeta/${rideId}`).update({ driverId: auth.uid });
  const rideSnap = await db.collection('rides').doc(rideId).get();
  const ride = rideSnap.data() || {};
  await rtdb().ref(`riderPings/${rideId}`).update({
    vehicleId,
    driverId: auth.uid,
    vehicleType: ride.vehicleType || 'cab',
    updatedAt: Date.now(),
  });

  return { rideId, vehicleId, status: RIDE_STATUS.ACCEPTED };
});

exports.rejectRide = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const rideId = String(request.data.rideId || '').trim();
  const reason = String(request.data.reason || '').trim() || 'Driver declined the request.';
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }

  const rideRef = db.collection('rides').doc(rideId);
  const decliningOfferRef = offerRef(rideId, auth.uid);
  let cancelled = false;

  // A decline removes this driver's offer. If every offered driver declines,
  // the rider's request ends so it cannot hang forever.
  await db.runTransaction(async (transaction) => {
    const rideSnap = await transaction.get(rideRef);
    if (!rideSnap.exists) {
      throw new HttpsError('not-found', 'Ride not found.');
    }
    const ride = rideSnap.data();
    if (ride.status !== RIDE_STATUS.REQUESTED) {
      throw new HttpsError('failed-precondition', 'Ride is no longer pending.');
    }

    const offerSnap = await transaction.get(decliningOfferRef);
    if (!offerSnap.exists || offerSnap.get('status') !== 'offered') {
      throw new HttpsError('failed-precondition', 'This offer is no longer available.');
    }

    const offerSnaps = await Promise.all((Array.isArray(ride.offerIds) ? ride.offerIds : [])
      .map((id) => transaction.get(db.collection('driver_ride_offers').doc(id))));
    const anotherDriverStillOffered = offerSnaps.some((snap) => (
      snap.exists
      && snap.id !== decliningOfferRef.id
      && snap.get('status') === 'offered'
    ));

    transaction.update(decliningOfferRef, {
      status: 'declined',
      declinedAt: now(),
      updatedAt: now(),
    });

    if (!anotherDriverStillOffered) {
      cancelled = true;
      transaction.update(rideRef, {
        status: RIDE_STATUS.CANCELLED,
        cancelledBy: auth.uid,
        cancellationSide: 'driver',
        cancelReason: reason,
        rejectedAt: now(),
        cancelledAt: now(),
        updatedAt: now(),
      });
      transaction.set(trackingRef(ride.trackingId), {
        status: RIDE_STATUS.CANCELLED,
        cancellationSide: 'driver',
        cancelReason: reason,
        lastUpdated: now(),
      }, { merge: true });
    }
  });

  if (cancelled) {
    await rtdb().ref(`riderPings/${rideId}`).remove();
    await rtdb().ref(`ridesMeta/${rideId}`).remove();
  }
  await writeAudit('driver_rejected_ride', auth.uid, { rideId, reason, cancelled });

  return { rideId, cancelled };
});

exports.cancelRide = onCall(async (request) => {
  const auth = requireAuth(request);
  const rideId = String(request.data.rideId || '').trim();
  const reason = String(request.data.reason || '').trim();
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }

  const rideRef = db.collection('rides').doc(rideId);

  await db.runTransaction(async (transaction) => {
    const rideSnap = await transaction.get(rideRef);
    if (!rideSnap.exists) {
      throw new HttpsError('not-found', 'Ride not found.');
    }

    const ride = rideSnap.data();
    if (ride.passengerId !== auth.uid && ride.driverId !== auth.uid) {
      throw new HttpsError('permission-denied', 'You are not part of this ride.');
    }
    if (![RIDE_STATUS.REQUESTED, RIDE_STATUS.ACCEPTED].includes(ride.status)) {
      throw new HttpsError('failed-precondition', 'Trip already started. Cancellation is no longer available.');
    }

    const releaseCount = Number(ride.reservedSeatCount || 0);
    const countedCount = ride.seatCounted === true ? Number(ride.requestedSeats || 1) : 0;
    if (releaseCount > 0 || countedCount > 0) {
      const vehicleRef = db.collection('vehicles').doc(ride.vehicleId);
      const vehicleSnap = await transaction.get(vehicleRef);
      if (vehicleSnap.exists) {
        const vehicle = vehicleSnap.data();
        transaction.update(vehicleRef, {
          reservedSeats: Math.max(0, Number(vehicle.reservedSeats || 0) - releaseCount),
          occupiedSeats: Math.max(0, Number(vehicle.occupiedSeats || 0) - countedCount),
          updatedAt: now(),
        });
      }
    }

    const cancellationSide = ride.passengerId === auth.uid ? 'rider' : 'driver';
    transaction.update(rideRef, {
      status: RIDE_STATUS.CANCELLED,
      cancelledBy: auth.uid,
      cancellationSide,
      cancelReason: reason,
      cancelledAt: now(),
      updatedAt: now(),
    });
    transaction.set(driverRequestRef(rideId), {
      status: RIDE_STATUS.CANCELLED,
      cancellationSide,
      updatedAt: now(),
    }, { merge: true });
    (Array.isArray(ride.offerIds) ? ride.offerIds : []).forEach((id) => {
      transaction.set(db.collection('driver_ride_offers').doc(id), {
        status: 'cancelled',
        updatedAt: now(),
      }, { merge: true });
    });
    transaction.set(trackingRef(ride.trackingId), {
      status: RIDE_STATUS.CANCELLED,
      cancellationSide,
      lastUpdated: now(),
    }, { merge: true });
  });

  await rtdb().ref(`riderPings/${rideId}`).remove();
  await rtdb().ref(`ridesMeta/${rideId}`).remove();

  return { rideId };
});

// Trip start is intentionally separate from payment. Either side can start it
// before departure; payment is confirmed on arrival. Shuttle seats are counted
// by the driver's "I'm in" action at the pickup point, not at request time.
async function startTrip(actorUid, rideId, startedBy) {
  const rideRef = db.collection('rides').doc(rideId);

  await db.runTransaction(async (transaction) => {
    const rideSnap = await transaction.get(rideRef);
    if (!rideSnap.exists) {
      throw new HttpsError('not-found', 'Ride not found.');
    }

    const ride = rideSnap.data();
    if (ride.passengerId !== actorUid && ride.driverId !== actorUid) {
      throw new HttpsError('permission-denied', 'You are not part of this ride.');
    }
    if (ride.status !== RIDE_STATUS.ACCEPTED) {
      throw new HttpsError('failed-precondition', 'Ride is not ready to start.');
    }

    const isShuttle = String(ride.vehicleType || '').toLowerCase() === 'shuttle';
    if (isShuttle && ride.pickupConfirmed !== true) {
      throw new HttpsError('failed-precondition', 'Driver must confirm pickup before starting a shuttle trip.');
    }

    const vehicleRef = db.collection('vehicles').doc(ride.vehicleId);
    const vehicleSnap = await transaction.get(vehicleRef);
    if (!vehicleSnap.exists) {
      throw new HttpsError('not-found', 'Vehicle not found.');
    }
    const vehicle = vehicleSnap.data();
    const count = Number(ride.reservedSeatCount || ride.requestedSeats || 0);
    let reserved = Number(vehicle.reservedSeats || 0);
    let occupied = Number(vehicle.occupiedSeats || 0);
    if (ride.seatCounted !== true && !isShuttle) {
      reserved = Math.max(0, reserved - count);
      occupied += count;
    }

    transaction.update(vehicleRef, {
      reservedSeats: reserved,
      occupiedSeats: occupied,
      updatedAt: now(),
    });
    transaction.update(rideRef, {
      status: RIDE_STATUS.ONBOARD,
      seatCounted: true,
      tripStartedAt: now(),
      startedBy,
      boardedAt: now(),
      updatedAt: now(),
    });
    transaction.update(driverRequestRef(rideId), {
      status: RIDE_STATUS.ONBOARD,
      tripStartedAt: now(),
      startedBy,
      updatedAt: now(),
    });
    transaction.set(trackingRef(ride.trackingId), {
      status: RIDE_STATUS.ONBOARD,
      seatCounted: true,
      tripStartedAt: now(),
      startedBy,
      effectiveOnboard: occupied,
      lastUpdated: now(),
    }, { merge: true });
  });

  return { rideId };
}

exports.startRide = onCall(async (request) => {
  const auth = requireAuth(request);
  const rideId = String(request.data.rideId || '').trim();
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }
  const snap = await db.collection('rides').doc(rideId).get();
  const startedBy = snap.exists && snap.data().passengerId === auth.uid ? 'rider' : 'driver';
  return startTrip(auth.uid, rideId, startedBy);
});

exports.boardRider = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const rideId = String(request.data.rideId || '').trim();
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }
  return startTrip(auth.uid, rideId, 'driver');
});

exports.confirmShuttlePickup = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const rideId = String(request.data.rideId || '').trim();
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }

  const rideRef = db.collection('rides').doc(rideId);

  await db.runTransaction(async (transaction) => {
    const rideSnap = await transaction.get(rideRef);
    if (!rideSnap.exists) {
      throw new HttpsError('not-found', 'Ride not found.');
    }
    const ride = rideSnap.data();
    if (ride.driverId !== auth.uid) {
      throw new HttpsError('permission-denied', 'This ride is not assigned to you.');
    }
    if (String(ride.vehicleType || '').toLowerCase() !== 'shuttle') {
      throw new HttpsError('failed-precondition', 'Only shuttle pickups use this action.');
    }
    if (![RIDE_STATUS.REQUESTED, RIDE_STATUS.ACCEPTED].includes(ride.status)) {
      throw new HttpsError('failed-precondition', 'This shuttle request is no longer waiting for pickup.');
    }
    if (ride.pickupConfirmed === true || ride.seatCounted === true) {
      return;
    }

    const vehicleRef = db.collection('vehicles').doc(ride.vehicleId);
    const vehicleSnap = await transaction.get(vehicleRef);
    if (!vehicleSnap.exists) {
      throw new HttpsError('not-found', 'Vehicle not found.');
    }
    const vehicle = vehicleSnap.data();
    const count = Number(ride.requestedSeats || 1);
    const occupied = Number(vehicle.occupiedSeats || 0);
    if (occupied + count > Number(vehicle.capacity || 0)) {
      throw new HttpsError('failed-precondition', 'No seats left on this shuttle.');
    }

    transaction.update(vehicleRef, {
      reservedSeats: Math.max(0, Number(vehicle.reservedSeats || 0) - count),
      occupiedSeats: occupied + count,
      updatedAt: now(),
    });
    transaction.update(rideRef, {
      pickupConfirmed: true,
      pickupConfirmedAt: now(),
      seatCounted: true,
      reservedSeatCount: count,
      updatedAt: now(),
    });
    transaction.update(driverRequestRef(rideId), {
      pickupConfirmed: true,
      seatCounted: true,
      updatedAt: now(),
    });
    transaction.set(trackingRef(ride.trackingId), {
      pickupConfirmed: true,
      seatCounted: true,
      effectiveOnboard: occupied + count,
      lastUpdated: now(),
    }, { merge: true });
  });

  return { rideId };
});

exports.updateRidePickup = onCall(async (request) => {
  const auth = requireRole(request, ROLES.RIDER);
  const rideId = String(request.data.rideId || '').trim();
  const origin = validateLocation(request.data.origin, 'Pickup');
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }

  const rideRef = db.collection('rides').doc(rideId);
  const rideSnap = await rideRef.get();
  if (!rideSnap.exists || rideSnap.data().passengerId !== auth.uid) {
    throw new HttpsError('permission-denied', 'This ride is not yours.');
  }
  const ride = rideSnap.data();
  if (![RIDE_STATUS.REQUESTED, RIDE_STATUS.ACCEPTED].includes(ride.status)) {
    throw new HttpsError('failed-precondition', 'Pickup can only be changed before the trip starts.');
  }

  await rideRef.update({
    origin,
    originName: origin.name,
    updatedAt: now(),
  });
  await driverRequestRef(rideId).set({
    origin,
    originName: origin.name,
    updatedAt: now(),
  }, { merge: true });
  await Promise.all((Array.isArray(ride.offerIds) ? ride.offerIds : []).map((id) => (
    db.collection('driver_ride_offers').doc(id).set({
      origin,
      originName: origin.name,
      updatedAt: now(),
    }, { merge: true })
  )));
  await trackingRef(ride.trackingId).update({
    origin,
    originName: origin.name,
    lastUpdated: now(),
  });
  await rtdb().ref(`riderPings/${rideId}`).update({
    origin,
    updatedAt: Date.now(),
  });

  return { rideId, origin };
});

exports.completeRide = onCall(async (request) => {
  const auth = requireAuth(request);
  const rideId = String(request.data.rideId || '').trim();
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }

  const rideRef = db.collection('rides').doc(rideId);

  await db.runTransaction(async (transaction) => {
    const rideSnap = await transaction.get(rideRef);
    if (!rideSnap.exists) {
      throw new HttpsError('not-found', 'Ride not found.');
    }

    const ride = rideSnap.data();
    if (ride.passengerId !== auth.uid && ride.driverId !== auth.uid) {
      throw new HttpsError('permission-denied', 'You are not part of this ride.');
    }
    if (ride.status !== RIDE_STATUS.ONBOARD) {
      throw new HttpsError('failed-precondition', 'Start the trip before completing it.');
    }
    if (!['paid', 'cash'].includes(ride.paymentStatus)) {
      throw new HttpsError('failed-precondition', 'Confirm payment before completing the ride.');
    }

    const count = Number(ride.reservedSeatCount || ride.requestedSeats || 0);
    const vehicleRef = db.collection('vehicles').doc(ride.vehicleId);
    const vehicleSnap = await transaction.get(vehicleRef);
    const vehicle = vehicleSnap.data();

    if (ride.status === RIDE_STATUS.ONBOARD) {
      transaction.update(vehicleRef, {
        occupiedSeats: Math.max(0, Number(vehicle.occupiedSeats || 0) - count),
        updatedAt: now(),
      });
    } else {
      transaction.update(vehicleRef, {
        reservedSeats: Math.max(0, Number(vehicle.reservedSeats || 0) - count),
        updatedAt: now(),
      });
    }

    transaction.update(rideRef, {
      status: RIDE_STATUS.COMPLETED,
      completedBy: auth.uid,
      completedAt: now(),
      updatedAt: now(),
    });
    transaction.update(driverRequestRef(rideId), {
      status: RIDE_STATUS.COMPLETED,
      updatedAt: now(),
    });
    const effectiveOnboard = ride.status === RIDE_STATUS.ONBOARD
      ? Math.max(0, Number(vehicle.occupiedSeats || 0) - count)
      : Math.max(0, Number(vehicle.reservedSeats || 0) - count);

    transaction.set(trackingRef(ride.trackingId), {
      status: RIDE_STATUS.COMPLETED,
      effectiveOnboard,
      paymentStatus: ride.paymentStatus,
      lastUpdated: now(),
    }, { merge: true });
  });

  await rtdb().ref(`riderPings/${rideId}`).remove();
  await rtdb().ref(`ridesMeta/${rideId}`).remove();

  return { rideId };
});

exports.setSeatsFull = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const vehicleId = String(request.data.vehicleId || '').trim();
  const seatsFull = request.data.seatsFull === true;
  if (!vehicleId) {
    throw new HttpsError('invalid-argument', 'vehicleId is required.');
  }

  const ref = db.collection('vehicles').doc(vehicleId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().driverId !== auth.uid) {
    throw new HttpsError('permission-denied', 'Vehicle is not assigned to you.');
  }

  await ref.update({ seatsFull, updatedAt: now() });
  return { vehicleId, seatsFull };
});

exports.setOnboardCount = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const vehicleId = String(request.data.vehicleId || '').trim();
  const onboardSeats = Number(request.data.onboardSeats);
  if (!vehicleId) {
    throw new HttpsError('invalid-argument', 'vehicleId is required.');
  }
  if (!Number.isInteger(onboardSeats) || onboardSeats < 0) {
    throw new HttpsError('invalid-argument', 'onboardSeats must be a non-negative integer.');
  }

  const ref = db.collection('vehicles').doc(vehicleId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().driverId !== auth.uid) {
    throw new HttpsError('permission-denied', 'Vehicle is not assigned to you.');
  }
  if (onboardSeats > Number(snap.data().capacity || 0)) {
    throw new HttpsError('invalid-argument', 'onboardSeats exceeds capacity.');
  }

  await ref.update({ occupiedSeats: onboardSeats, updatedAt: now() });
  return { vehicleId, onboardSeats };
});

// ---------------------------------------------------------------------------
// RoadBeacon Paystack integration. Uses its own dedicated secret; nothing is
// shared with OrderBeacon.
// ---------------------------------------------------------------------------

// RoadBeacon charges GHS 0.80 (80 pesewas) per paying passenger/seat.
const PLATFORM_FEE_PESEWAS = 80;
const PROCESSING_RATE = 0.0195;
const QUOTE_TTL_MS = 10 * 60 * 1000;
const TOKEN_TTL_MS = 10 * 60 * 1000;
const PAYSTACK_SECRET_OPTION = { secrets: ['ROADBEACON_PAYSTACK_SECRET_KEY'] };

function paystackSecret() {
  const secret = process.env.ROADBEACON_PAYSTACK_SECRET_KEY;
  if (!secret) {
    throw new HttpsError('failed-precondition', 'RoadBeacon Paystack secret is not configured.');
  }
  return secret;
}

async function writeAudit(action, actorUid, details) {
  await db.collection('audit_logs').doc().set({
    action,
    actorUid: actorUid || null,
    details: details || {},
    createdAt: now(),
  });
}

function quoteRuleIdForRide(ride) {
  if (ride.rideType === 'shuttle' || ride.vehicleType === 'shuttle') return 'shuttle';
  if (ride.rideType === 'solo' || ride.rideMode === 'solo') return 'cab_solo';
  if (ride.rideType === 'shared') return 'cab_shared';
  if (ride.vehicleType === 'cab') return 'cab_shared';
  return ride.vehicleType || 'cab_shared';
}

exports.getRideQuote = onCall(async (request) => {
  const auth = requireRole(request, ROLES.RIDER);
  const rideId = String(request.data.rideId || '').trim();
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }

  const rideRef = db.collection('rides').doc(rideId);
  const rideSnap = await rideRef.get();
  if (!rideSnap.exists) {
    throw new HttpsError('not-found', 'Ride not found.');
  }

  const ride = rideSnap.data();
  if (ride.passengerId !== auth.uid) {
    throw new HttpsError('permission-denied', 'This ride is not yours.');
  }
  if (![RIDE_STATUS.REQUESTED, RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONBOARD].includes(ride.status)) {
    throw new HttpsError('failed-precondition', 'This ride can no longer be quoted.');
  }
  if (['paid', 'initiating', 'cash'].includes(ride.paymentStatus)) {
    throw new HttpsError('failed-precondition', 'This ride is already paid or being paid.');
  }

  const ruleId = quoteRuleIdForRide(ride);
  const ruleSnap = await db.collection('fareRules').doc(ruleId).get();
  if (!ruleSnap.exists || ruleSnap.data().active === false) {
    throw new HttpsError('failed-precondition', 'No active fare rule for this ride.');
  }
  const rule = ruleSnap.data();
  const seats = Math.max(1, Number(ride.requestedSeats || 1));
  const isFlat = rule.fareModel === 'flat';
  const baseFarePesewas = Number(rule.amountPesewas) * (isFlat ? 1 : seats);
  const platformFeePesewas = PLATFORM_FEE_PESEWAS * (isFlat ? 1 : seats);

  const breakdown = computeFareBreakdown(
    baseFarePesewas,
    platformFeePesewas,
    PROCESSING_RATE,
  );
  const expiresAt = Date.now() + QUOTE_TTL_MS;
  const quoteRef = db.collection('rideQuotes').doc();

  await quoteRef.set({
    quoteId: quoteRef.id,
    rideId,
    passengerId: auth.uid,
    fareRuleId: ruleId,
    fareRuleVersion: Number(rule.version || 0),
    fareModel: rule.fareModel,
    requestedSeats: seats,
    ...breakdown,
    status: 'active',
    createdAt: now(),
    expiresAt: new Date(expiresAt).toISOString(),
  });

  return { quoteId: quoteRef.id, expiresAt, requestedSeats: seats, ...breakdown };
});

exports.createDriverSubaccount = onCall(PAYSTACK_SECRET_OPTION, async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const data = request.data || {};
  const businessName = String(data.businessName || '').trim();
  const bankCode = String(data.bankCode || '').trim();
  const accountNumber = String(data.accountNumber || '').trim();
  const accountName = String(data.accountName || '').trim();

  if (!businessName || !bankCode || !accountNumber || !accountName) {
    throw new HttpsError('invalid-argument', 'Business name and full bank details are required.');
  }

  const profileRef = db.collection('driverProfiles').doc(auth.uid);
  const profileSnap = await profileRef.get();
  if (!profileSnap.exists) {
    throw new HttpsError('not-found', 'Driver profile not found.');
  }
  if (profileSnap.data().paystackSubaccountCode) {
    throw new HttpsError('failed-precondition', 'A payout account is already registered.');
  }

  const userSnap = await db.collection('users').doc(auth.uid).get();
  const user = userSnap.data() || {};

  const response = await paystackRequest('/subaccount', {
    secret: paystackSecret(),
    method: 'POST',
    body: {
      business_name: businessName,
      settlement_bank: bankCode,
      account_number: accountNumber,
      percentage_charge: 0,
      primary_contact_email: user.email || '',
      primary_contact_name: user.displayName || businessName,
      primary_contact_phone: user.phone || '',
      description: `RoadBeacon driver ${auth.uid}`,
    },
  });

  if (!response.status || !response.data?.id) {
    throw new HttpsError('internal', response.message || 'Could not create payout account.');
  }

  await profileRef.update({
    paystackSubaccountId: response.data.id,
    paystackSubaccountCode: response.data.subaccount_code || response.data.id,
    payoutBusinessName: businessName,
    kycStatus: 'pending',
    subaccountVerified: false,
    updatedAt: now(),
  });

  await writeAudit('driver_subaccount_created', auth.uid, {
    subaccountCode: response.data.subaccount_code || response.data.id,
  });

  return { subaccountCode: response.data.subaccount_code || response.data.id };
});

exports.refreshDriverSubaccount = onCall(PAYSTACK_SECRET_OPTION, async (request) => {
  requirePlatformAdmin(request);
  const uid = String(request.data.uid || '').trim();
  if (!uid) {
    throw new HttpsError('invalid-argument', 'uid is required.');
  }

  const profileRef = db.collection('driverProfiles').doc(uid);
  const profileSnap = await profileRef.get();
  if (!profileSnap.exists || !profileSnap.data().paystackSubaccountCode) {
    throw new HttpsError('not-found', 'Driver has no payout account.');
  }

  const response = await paystackRequest(
    `/subaccount/${encodeURIComponent(profileSnap.data().paystackSubaccountCode)}`,
    { secret: paystackSecret() },
  );

  if (!response.status) {
    throw new HttpsError('internal', response.message || 'Could not refresh payout account.');
  }

  const confirmed = response.data?.bank_account?.account_number
    || response.data?.bank_code
    || false;
  await profileRef.update({
    subaccountCheckedAt: now(),
    subaccountVerified: Boolean(confirmed),
    updatedAt: now(),
  });

  return { uid, subaccountVerified: Boolean(confirmed) };
});

exports.initiatePayment = onCall(PAYSTACK_SECRET_OPTION, async (request) => {
  const auth = requireRole(request, ROLES.RIDER);
  const quoteId = String(request.data.quoteId || '').trim();
  if (!quoteId) {
    throw new HttpsError('invalid-argument', 'quoteId is required.');
  }

  const quoteRef = db.collection('rideQuotes').doc(quoteId);
  const quoteSnap = await quoteRef.get();
  if (!quoteSnap.exists || quoteSnap.data().passengerId !== auth.uid) {
    throw new HttpsError('permission-denied', 'Quote not found.');
  }
  const quote = quoteSnap.data();

  if (!['active', 'failed'].includes(quote.status)) {
    throw new HttpsError('failed-precondition', 'Quote is no longer payable. Refresh the quote.');
  }
  if (Date.parse(quote.expiresAt) <= Date.now()) {
    await quoteRef.update({ status: 'expired', updatedAt: now() });
    throw new HttpsError('failed-precondition', 'Quote expired. Request a new one.');
  }

  const rideRef = db.collection('rides').doc(quote.rideId);
  const rideSnap = await rideRef.get();
  if (!rideSnap.exists) {
    throw new HttpsError('not-found', 'Ride not found.');
  }
  const ride = rideSnap.data();
  if (![RIDE_STATUS.REQUESTED, RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONBOARD].includes(ride.status)) {
    throw new HttpsError('failed-precondition', 'Ride can no longer be paid for.');
  }

  const driverSnap = await db.collection('driverProfiles').doc(ride.driverId).get();
  const subaccountCode = driverSnap.data()?.paystackSubaccountCode;
  if (!subaccountCode) {
    throw new HttpsError(
      'failed-precondition',
      'Driver payout account is not ready. Cash boarding is available.',
    );
  }

  const userSnap = await db.collection('users').doc(auth.uid).get();
  const email = userSnap.data()?.email || auth.token.email;
  if (!email) {
    throw new HttpsError('failed-precondition', 'A verified email is required for payment.');
  }

  const response = await paystackRequest('/transaction/initialize', {
    secret: paystackSecret(),
    method: 'POST',
    body: {
      email,
      amount: String(quote.totalPayablePesewas),
      currency: 'GHS',
      reference: quoteId,
      metadata: {
        rideId: quote.rideId,
        quoteId,
        passengerId: auth.uid,
        driverId: ride.driverId,
        vehicleId: ride.vehicleId,
      },
      subaccounts: [{ id: subaccountCode, share: quote.baseFarePesewas }],
    },
  });

  if (!response.status || !response.data?.authorization_url) {
    throw new HttpsError('internal', response.message || 'Payment initialization failed.');
  }

  await quoteRef.update({ status: 'initiated', updatedAt: now() });
  await rideRef.update({ paymentStatus: 'initiating', updatedAt: now() });
  await writeAudit('payment_initiated', auth.uid, {
    quoteId,
    rideId: quote.rideId,
    totalPayablePesewas: quote.totalPayablePesewas,
  });

  return {
    authorizationUrl: response.data.authorization_url,
    accessCode: response.data.access_code || null,
    reference: quoteId,
  };
});

exports.paystackWebhook = onRequest(
  { ...PAYSTACK_SECRET_OPTION, rawBody: true },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).send('Method not allowed');
      return;
    }

    const secret = process.env.ROADBEACON_PAYSTACK_SECRET_KEY;
    const rawBody = request.rawBody ? request.rawBody.toString('utf8') : JSON.stringify(request.body || {});
    const signature = request.headers['x-paystack-signature'];

    if (!verifyPaystackSignature(rawBody, signature, secret)) {
      console.warn('Rejected Paystack webhook with invalid signature');
      response.status(400).send('Invalid signature');
      return;
    }

    const event = request.body || {};
    const eventType = event.event;

    try {
      if (eventType === 'charge.success') {
        const data = event.data || {};
        const reference = String(data.reference || '').trim();
        const paymentRef = db.collection('ridePayments').doc(reference);
        const existing = await paymentRef.get();

        if (!existing.exists) {
          const quoteSnap = await db.collection('rideQuotes').doc(reference).get();
          if (quoteSnap.exists) {
            const quote = quoteSnap.data();
            const batch = db.batch();

            batch.set(paymentRef, {
              paymentId: reference,
              quoteId: reference,
              rideId: quote.rideId,
              passengerId: quote.passengerId,
              status: 'paid',
              amountPesewas: Number(data.amount || quote.totalPayablePesewas),
              currency: data.currency || 'GHS',
              paystackReference: reference,
              paidAt: data.paid_at || null,
              createdAt: now(),
            });
            batch.update(db.collection('rideQuotes').doc(reference), {
              status: 'paid',
              updatedAt: now(),
            });
            batch.update(db.collection('rides').doc(quote.rideId), {
              paymentStatus: 'paid',
              updatedAt: now(),
            });
            batch.update(driverRequestRef(quote.rideId), {
              paymentStatus: 'paid',
              updatedAt: now(),
            });
            batch.set(trackingRef(quote.rideId), {
              paymentStatus: 'paid',
              lastUpdated: now(),
            }, { merge: true });
            batch.set(db.collection('payment_logs').doc(reference), {
              reference,
              event: eventType,
              amountPesewas: Number(data.amount || quote.totalPayablePesewas),
              status: 'paid',
              receivedAt: now(),
            });

            await batch.commit();
          }
        }
      }

      if (eventType === 'charge.failed') {
        const reference = String(event.data?.reference || '').trim();
        if (reference) {
          const quoteSnap = await db.collection('rideQuotes').doc(reference).get();
          if (quoteSnap.exists) {
            const quote = quoteSnap.data();
            const batch = db.batch();
            batch.update(db.collection('rideQuotes').doc(reference), {
              status: 'failed',
              updatedAt: now(),
            });
            batch.update(db.collection('rides').doc(quote.rideId), {
              paymentStatus: 'failed',
              updatedAt: now(),
            });
            batch.update(driverRequestRef(quote.rideId), {
              paymentStatus: 'failed',
              updatedAt: now(),
            });
            batch.set(db.collection('payment_logs').doc(`${reference}_failed`), {
              reference,
              event: eventType,
              status: 'failed',
              receivedAt: now(),
            });
            await batch.commit();
          }
        }
      }

      if (eventType === 'refund.processed') {
        const paystackRefundId = String(event.data?.id || '').trim();
        if (paystackRefundId) {
          const refundQuery = await db.collection('refunds')
            .where('paystackRefundId', '==', paystackRefundId)
            .limit(1)
            .get();
          if (!refundQuery.empty) {
            await refundQuery.docs[0].ref.update({
              status: 'refunded',
              refundedAt: now(),
              updatedAt: now(),
            });
          }
        }
      }

      response.status(200).send('ok');
    } catch (error) {
      console.error('Paystack webhook processing failed', error);
      response.status(500).send('processing failed');
    }
  },
);

exports.createBoardingToken = onCall(async (request) => {
  const auth = requireRole(request, ROLES.RIDER);
  const rideId = String(request.data.rideId || '').trim();
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }

  const rideSnap = await db.collection('rides').doc(rideId).get();
  if (!rideSnap.exists || rideSnap.data().passengerId !== auth.uid) {
    throw new HttpsError('permission-denied', 'This ride is not yours.');
  }
  const ride = rideSnap.data();
  if (!['paid', 'cash'].includes(ride.paymentStatus)) {
    throw new HttpsError('failed-precondition', 'Pay or arrange cash boarding first.');
  }
  if (![RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONBOARD].includes(ride.status)) {
    throw new HttpsError('failed-precondition', 'Ride is not active for boarding.');
  }

  const token = crypto.randomBytes(16).toString('hex');
  await db.collection('boardingTokens').doc(token).set({
    token,
    rideId,
    passengerId: auth.uid,
    driverId: ride.driverId,
    used: false,
    createdAt: now(),
    expiresAt: new Date(Date.now() + TOKEN_TTL_MS).toISOString(),
  });

  return { token, expiresAt: Date.now() + TOKEN_TTL_MS };
});

exports.recordScan = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const token = String(request.data.token || '').trim();
  if (!token) {
    throw new HttpsError('invalid-argument', 'token is required.');
  }

  const tokenRef = db.collection('boardingTokens').doc(token);
  const tokenSnap = await tokenRef.get();
  if (!tokenSnap.exists || tokenSnap.data().used) {
    throw new HttpsError('not-found', 'Boarding token is invalid or already used.');
  }
  if (Date.parse(tokenSnap.data().expiresAt) <= Date.now()) {
    throw new HttpsError('failed-precondition', 'Boarding token expired.');
  }

  const tokenData = tokenSnap.data();
  const rideRef = db.collection('rides').doc(tokenData.rideId);
  const rideSnap = await rideRef.get();
  if (!rideSnap.exists || rideSnap.data().driverId !== auth.uid) {
    throw new HttpsError('permission-denied', 'This ride is not assigned to you.');
  }
  if (!['paid', 'cash'].includes(rideSnap.data().paymentStatus)) {
    throw new HttpsError('failed-precondition', 'Payment has not been confirmed.');
  }

  await tokenRef.update({ used: true, usedBy: auth.uid, usedAt: now() });
  return startTrip(auth.uid, tokenData.rideId, 'driver');
});

exports.confirmBoarding = onCall(async (request) => {
  const auth = requireRole(request, ROLES.RIDER);
  const rideId = String(request.data.rideId || '').trim();
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }

  const rideSnap = await db.collection('rides').doc(rideId).get();
  if (!rideSnap.exists || rideSnap.data().passengerId !== auth.uid) {
    throw new HttpsError('permission-denied', 'This ride is not yours.');
  }
  const ride = rideSnap.data();
  if (!['paid', 'cash'].includes(ride.paymentStatus)) {
    throw new HttpsError('failed-precondition', 'Payment has not been confirmed.');
  }
  if (ride.status === RIDE_STATUS.ONBOARD) {
    return { rideId, status: RIDE_STATUS.ONBOARD };
  }

  return startTrip(auth.uid, rideId, 'rider');
});

exports.markCashBoarding = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const rideId = String(request.data.rideId || '').trim();
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }

  const rideRef = db.collection('rides').doc(rideId);
  const rideSnap = await rideRef.get();
  if (!rideSnap.exists || rideSnap.data().driverId !== auth.uid) {
    throw new HttpsError('permission-denied', 'This ride is not assigned to you.');
  }
  const ride = rideSnap.data();
  if (![RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONBOARD].includes(ride.status)) {
    throw new HttpsError('failed-precondition', 'Ride is not active.');
  }
  if (ride.paymentStatus === 'paid') {
    throw new HttpsError('failed-precondition', 'This ride was paid online.');
  }

  await rideRef.update({
    paymentStatus: 'cash',
    cashCollectedBy: auth.uid,
    cashCollectedAt: now(),
    updatedAt: now(),
  });
  await driverRequestRef(rideId).update({
    paymentStatus: 'cash',
    updatedAt: now(),
  });
  await trackingRef(ride.trackingId).update({
    paymentStatus: 'cash',
    lastUpdated: now(),
  });
  await writeAudit('cash_payment', auth.uid, { rideId });

  return { rideId, paymentStatus: 'cash' };
});

exports.requestRefund = onCall(async (request) => {
  const auth = requireRole(request, ROLES.RIDER);
  const rideId = String(request.data.rideId || '').trim();
  const reason = String(request.data.reason || '').trim();
  if (!rideId || !reason) {
    throw new HttpsError('invalid-argument', 'rideId and reason are required.');
  }

  const rideSnap = await db.collection('rides').doc(rideId).get();
  if (!rideSnap.exists || rideSnap.data().passengerId !== auth.uid) {
    throw new HttpsError('permission-denied', 'This ride is not yours.');
  }
  const paymentSnap = await db.collection('ridePayments').doc(rideId).get();
  const paymentByRide = paymentSnap.exists ? null : (await db.collection('ridePayments')
    .where('rideId', '==', rideId)
    .where('status', '==', 'paid')
    .limit(1)
    .get());

  const payment = paymentSnap.exists
    ? paymentSnap.data()
    : paymentByRide?.empty === false
      ? paymentByRide.docs[0].data()
      : null;
  if (!payment) {
    throw new HttpsError('failed-precondition', 'No paid payment found for this ride.');
  }

  const existing = await db.collection('refunds')
    .where('rideId', '==', rideId)
    .limit(1)
    .get();
  if (!existing.empty) {
    throw new HttpsError('failed-precondition', 'A refund request already exists.');
  }

  const refundRef = db.collection('refunds').doc();
  await refundRef.set({
    refundId: refundRef.id,
    rideId,
    paymentId: payment.paymentId || paymentSnap.id,
    paystackReference: payment.paystackReference || paymentSnap.id,
    passengerId: auth.uid,
    amountPesewas: Number(payment.amountPesewas || 0),
    reason,
    status: 'requested',
    requestedBy: auth.uid,
    createdAt: now(),
    updatedAt: now(),
  });

  return { refundId: refundRef.id };
});

exports.approveRefund = onCall(PAYSTACK_SECRET_OPTION, async (request) => {
  const auth = requirePlatformAdmin(request);
  const refundId = String(request.data.refundId || '').trim();
  if (!refundId) {
    throw new HttpsError('invalid-argument', 'refundId is required.');
  }

  const refundRef = db.collection('refunds').doc(refundId);
  const refundSnap = await refundRef.get();
  if (!refundSnap.exists) {
    throw new HttpsError('not-found', 'Refund request not found.');
  }
  const refund = refundSnap.data();
  if (refund.status !== 'requested') {
    throw new HttpsError('failed-precondition', 'Refund is not awaiting approval.');
  }

  const response = await paystackRequest('/refund', {
    secret: paystackSecret(),
    method: 'POST',
    body: {
      transaction: refund.paystackReference,
      amount: refund.amountPesewas,
      reason: refund.reason,
    },
  });

  if (!response.status) {
    throw new HttpsError('internal', response.message || 'Paystack refund failed.');
  }

  await refundRef.update({
    status: 'processing',
    paystackRefundId: response.data?.id || null,
    decidedBy: auth.uid,
    decidedAt: now(),
    updatedAt: now(),
  });
  await writeAudit('refund_approved', auth.uid, { refundId });

  return { refundId, status: 'processing' };
});

exports.overrideRefundDecision = onCall(async (request) => {
  const auth = requirePlatformAdmin(request);
  const refundId = String(request.data.refundId || '').trim();
  const decision = String(request.data.decision || '').trim();
  const reason = String(request.data.reason || '').trim();
  if (!refundId || !['approved', 'rejected'].includes(decision)) {
    throw new HttpsError('invalid-argument', 'refundId and a valid decision are required.');
  }

  await db.collection('refunds').doc(refundId).update({
    status: decision,
    overrideBy: auth.uid,
    overrideReason: reason,
    updatedAt: now(),
  });
  await writeAudit('refund_decision_override', auth.uid, { refundId, decision, reason });

  return { refundId, status: decision };
});

// ---------------------------------------------------------------------------
// RoadBeacon Places, shuttle routes and live GPS
// ---------------------------------------------------------------------------

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function validateCoordinates(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (
    !Number.isFinite(lat) || lat < -90 || lat > 90 ||
    !Number.isFinite(lng) || lng < -180 || lng > 180
  ) {
    throw new HttpsError('invalid-argument', 'Valid latitude and longitude are required.');
  }
  return { latitude: lat, longitude: lng };
}

exports.adminUpsertPlace = onCall(async (request) => {
  requirePlatformAdmin(request);
  const data = request.data || {};
  const name = String(data.name || '').trim();
  const placeId = slugify(data.placeId || name);
  if (!name || !placeId) {
    throw new HttpsError('invalid-argument', 'A place name is required.');
  }
  const location = validateCoordinates(data.latitude, data.longitude);
  const category = String(data.category || 'landmark').trim();

  await db.collection('places').doc(placeId).set({
    placeId,
    name,
    category,
    location,
    verified: data.verified === true,
    source: 'platform_admin',
    updatedAt: now(),
  }, { merge: true });

  return { placeId };
});

const PILOT_UG_PLACES = [
  { name: 'Commonwealth Hall', category: 'hall', latitude: 5.6501, longitude: -0.1874 },
  { name: 'Main Campus Gate', category: 'gate', latitude: 5.6494, longitude: -0.1867 },
  { name: 'Balme Library', category: 'facility', latitude: 5.6505, longitude: -0.1872 },
  { name: 'Great Hall', category: 'facility', latitude: 5.6502, longitude: -0.1859 },
  { name: 'Business School', category: 'faculty', latitude: 5.6496, longitude: -0.1878 },
];

exports.seedUgPlaces = onCall(async (request) => {
  requirePlatformAdmin(request);

  const refs = PILOT_UG_PLACES.map((place) => db.collection('places').doc(slugify(place.name)));
  const snaps = await Promise.all(refs.map((ref) => ref.get()));
  const batch = db.batch();

  PILOT_UG_PLACES.forEach((place, index) => {
    if (snaps[index].exists) return;
    const placeId = slugify(place.name);
    batch.set(refs[index], {
      placeId,
      name: place.name,
      category: place.category,
      location: { latitude: place.latitude, longitude: place.longitude },
      verified: false,
      source: 'pilot_seed',
      createdAt: now(),
      updatedAt: now(),
    });
  });

  await batch.commit();
  return { seeded: PILOT_UG_PLACES.length - snaps.filter((snap) => snap.exists).length };
});

exports.suggestPlace = onCall(async (request) => {
  const auth = requireAuth(request);
  const data = request.data || {};
  const name = String(data.name || '').trim();
  if (name.length < 2) {
    throw new HttpsError('invalid-argument', 'Enter a place name.');
  }
  const location = validateCoordinates(data.latitude, data.longitude);
  const ref = db.collection('placeSuggestions').doc();

  await ref.set({
    suggestionId: ref.id,
    submittedBy: auth.uid,
    name,
    category: String(data.category || 'landmark').trim(),
    note: String(data.note || '').trim(),
    location,
    status: 'pending',
    createdAt: now(),
    updatedAt: now(),
  });

  return { suggestionId: ref.id };
});

exports.reviewPlaceSuggestion = onCall(async (request) => {
  requirePlatformAdmin(request);
  const data = request.data || {};
  const suggestionId = String(data.suggestionId || '').trim();
  const decision = String(data.decision || '').trim();
  if (!suggestionId || !['approved', 'rejected'].includes(decision)) {
    throw new HttpsError('invalid-argument', 'suggestionId and a valid decision are required.');
  }

  const ref = db.collection('placeSuggestions').doc(suggestionId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpsError('not-found', 'Place suggestion not found.');
  }
  if (snap.data().status !== 'pending') {
    throw new HttpsError('failed-precondition', 'Suggestion was already reviewed.');
  }

  let placeId = null;
  if (decision === 'approved') {
    const suggestion = snap.data();
    const location = validateCoordinates(
      data.latitude ?? suggestion.location?.latitude,
      data.longitude ?? suggestion.location?.longitude,
    );
    placeId = slugify(suggestion.name);
    if (!placeId) {
      throw new HttpsError('invalid-argument', 'Suggested place has no usable name.');
    }
    await db.collection('places').doc(placeId).set({
      placeId,
      name: suggestion.name,
      category: suggestion.category || 'landmark',
      location,
      verified: true,
      source: 'suggestion',
      submittedBy: suggestion.submittedBy,
      updatedAt: now(),
    }, { merge: true });
  }

  await ref.update({
    status: decision,
    reviewedPlaceId: placeId,
    updatedAt: now(),
  });

  return { suggestionId, status: decision, placeId };
});

exports.upsertShuttleRoute = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const data = request.data || {};
  const name = String(data.name || '').trim();
  const originPlaceId = String(data.originPlaceId || '').trim();
  const destinationPlaceId = String(data.destinationPlaceId || '').trim();
  if (!name || !originPlaceId || !destinationPlaceId) {
    throw new HttpsError('invalid-argument', 'Route name, origin and destination are required.');
  }

  const [originSnap, destinationSnap, userSnap] = await Promise.all([
    db.collection('places').doc(originPlaceId).get(),
    db.collection('places').doc(destinationPlaceId).get(),
    db.collection('users').doc(auth.uid).get(),
  ]);
  if (!originSnap.exists || !destinationSnap.exists) {
    throw new HttpsError('not-found', 'Origin or destination place was not found.');
  }

  const routeId = String(data.routeId || '').trim()
    || `${slugify(name)}_${auth.uid.slice(0, 6)}`;
  const routeRef = db.collection('routes').doc(routeId);
  const existing = await routeRef.get();
  if (existing.exists && existing.data().driverId !== auth.uid) {
    throw new HttpsError('permission-denied', 'This route belongs to another driver.');
  }

  const stops = Array.isArray(data.stops)
    ? data.stops.slice(0, 50).map((stop) => String(stop).trim()).filter(Boolean)
    : [];

  await routeRef.set({
    routeId,
    driverId: auth.uid,
    operatorId: userSnap.data()?.operatorId || null,
    name,
    originPlaceId,
    destinationPlaceId,
    origin: {
      name: originSnap.data().name,
      ...originSnap.data().location,
    },
    destination: {
      name: destinationSnap.data().name,
      ...destinationSnap.data().location,
    },
    stops,
    active: data.active !== false,
    createdAt: existing.exists ? existing.data().createdAt : now(),
    updatedAt: now(),
  });

  return { routeId };
});

exports.startShuttleRun = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const data = request.data || {};
  const vehicleId = String(data.vehicleId || '').trim();
  const routeId = String(data.routeId || '').trim();
  if (!vehicleId || !routeId) {
    throw new HttpsError('invalid-argument', 'vehicleId and routeId are required.');
  }

  const [vehicleSnap, routeSnap] = await Promise.all([
    db.collection('vehicles').doc(vehicleId).get(),
    db.collection('routes').doc(routeId).get(),
  ]);
  if (!vehicleSnap.exists || vehicleSnap.data().driverId !== auth.uid) {
    throw new HttpsError('permission-denied', 'Vehicle is not assigned to you.');
  }
  if (vehicleSnap.data().type !== 'shuttle') {
    throw new HttpsError('failed-precondition', 'Shuttle runs require a shuttle vehicle.');
  }
  if (vehicleSnap.data().status !== 'online') {
    throw new HttpsError('failed-precondition', 'Vehicle must be online.');
  }
  if (!routeSnap.exists || routeSnap.data().driverId !== auth.uid) {
    throw new HttpsError('permission-denied', 'Route is not assigned to you.');
  }

  const activeRuns = await db.collection('shuttleRuns')
    .where('vehicleId', '==', vehicleId)
    .where('status', '==', 'active')
    .limit(1)
    .get();
  if (!activeRuns.empty) {
    throw new HttpsError('failed-precondition', 'This vehicle already has an active run.');
  }

  const runRef = db.collection('shuttleRuns').doc();
  const destination = routeSnap.data().destination;

  await db.runTransaction(async (transaction) => {
    transaction.set(runRef, {
      runId: runRef.id,
      driverId: auth.uid,
      vehicleId,
      routeId,
      status: 'active',
      destinationMarker: {
        name: destination.name,
        latitude: destination.latitude,
        longitude: destination.longitude,
        label: 'Destination',
      },
      startedAt: now(),
      updatedAt: now(),
    });
    transaction.update(db.collection('vehicles').doc(vehicleId), {
      activeRunId: runRef.id,
      updatedAt: now(),
    });
  });

  return { runId: runRef.id };
});

exports.endShuttleRun = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const runId = String(request.data.runId || '').trim();
  if (!runId) {
    throw new HttpsError('invalid-argument', 'runId is required.');
  }

  const runRef = db.collection('shuttleRuns').doc(runId);
  const runSnap = await runRef.get();
  if (!runSnap.exists || runSnap.data().driverId !== auth.uid) {
    throw new HttpsError('permission-denied', 'Run is not assigned to you.');
  }
  if (runSnap.data().status !== 'active') {
    throw new HttpsError('failed-precondition', 'Run is not active.');
  }

  const run = runSnap.data();
  await db.runTransaction(async (transaction) => {
    transaction.update(runRef, {
      status: 'completed',
      endedAt: now(),
      updatedAt: now(),
    });
    transaction.update(db.collection('vehicles').doc(run.vehicleId), {
      activeRunId: null,
      updatedAt: now(),
    });
  });

  return { runId };
});

exports.updateDriverLocation = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const data = request.data || {};
  const vehicleId = String(data.vehicleId || '').trim();
  if (!vehicleId) {
    throw new HttpsError('invalid-argument', 'vehicleId is required.');
  }
  const location = validateCoordinates(data.latitude, data.longitude);

  const vehicleSnap = await db.collection('vehicles').doc(vehicleId).get();
  if (!vehicleSnap.exists || vehicleSnap.data().driverId !== auth.uid) {
    throw new HttpsError('permission-denied', 'Vehicle is not assigned to you.');
  }
  if (vehicleSnap.data().status !== 'online') {
    throw new HttpsError('failed-precondition', 'Vehicle must be online to broadcast location.');
  }

  const ref = rtdb();
  await ref.ref(`liveLocations/${vehicleId}`).set({
    vehicleId,
    driverId: auth.uid,
    latitude: location.latitude,
    longitude: location.longitude,
    heading: Number(data.heading || 0),
    speed: Number(data.speed || 0),
    updatedAt: ServerValue.TIMESTAMP,
  });
  await ref.ref(`vehicleDrivers/${vehicleId}`).set(auth.uid);

  return { vehicleId, broadcast: true };
});
