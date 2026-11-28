'use strict';

const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const crypto = require('crypto');
const { paystackRequest, verifyPaystackSignature, computeFareBreakdown } = require('./paystack');
const { initializeApp } = require('firebase-admin');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getDatabase, ServerValue } = require('firebase-admin/database');
const { getAuth } = require('firebase-admin/auth');

initializeApp();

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
  const userRecord = await authAdmin.createUser({
    email,
    password,
    displayName,
  });

  await authAdmin.setCustomUserClaims(userRecord.uid, {
    role,
    ...extraClaims,
  });

  return userRecord;
}

exports.signupRider = onCall(async (request) => {
  const credentials = validateCredentials(request.data || {});
  const phone = String(request.data.phone || '').trim();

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

exports.requestRide = onCall(async (request) => {
  const auth = requireRole(request, ROLES.RIDER);
  const vehicleId = String(request.data.vehicleId || '').trim();
  const rideMode = String(request.data.rideMode || 'shared');
  const requestedSeats = Number(request.data.requestedSeats || 1);
  const origin = validateLocation(request.data.origin, 'Origin');
  const destination = validateLocation(request.data.destination, 'Destination');

  if (!vehicleId) {
    throw new HttpsError('invalid-argument', 'vehicleId is required.');
  }
  if (!RIDE_MODES.includes(rideMode)) {
    throw new HttpsError('invalid-argument', 'Invalid ride mode.');
  }
  if (!Number.isInteger(requestedSeats) || requestedSeats < 1) {
    throw new HttpsError('invalid-argument', 'Requested seats must be a positive integer.');
  }

  const vehicleRef = db.collection('vehicles').doc(vehicleId);
  const rideRef = db.collection('rides').doc();
  const trackingId = rideRef.id;

  let initialStatus = RIDE_STATUS.REQUESTED;
  let initialReserved = 0;

  await db.runTransaction(async (transaction) => {
    const vehicleSnap = await transaction.get(vehicleRef);
    if (!vehicleSnap.exists) {
      throw new HttpsError('not-found', 'Vehicle not found.');
    }

    const vehicle = vehicleSnap.data();
    const capacity = Number(vehicle.capacity || 0);
    const reserved = Number(vehicle.reservedSeats || 0);
    const occupied = Number(vehicle.occupiedSeats || 0);
    const isShuttle = vehicle.type === 'shuttle';

    if (vehicle.status !== 'online') {
      throw new HttpsError('failed-precondition', 'Vehicle is not online.');
    }
    if (vehicle.seatsFull === true) {
      throw new HttpsError('failed-precondition', 'Vehicle seats are full.');
    }
    if (isShuttle && rideMode === 'solo') {
      throw new HttpsError('invalid-argument', 'Shuttles are shared per seat only.');
    }
    if (rideMode === 'solo') {
      if (reserved !== 0 || occupied !== 0) {
        throw new HttpsError('failed-precondition', 'Vehicle is not available for a solo ride.');
      }
    } else if (Math.max(reserved, occupied) + requestedSeats > capacity) {
      throw new HttpsError('failed-precondition', 'Not enough seats available.');
    }

    // Shuttles have no accept step: the driver sees the ping immediately.
    initialStatus = isShuttle ? RIDE_STATUS.ACCEPTED : RIDE_STATUS.REQUESTED;
    initialReserved = isShuttle ? requestedSeats : 0;
    const effectiveOnboard = Math.max(reserved + initialReserved, occupied);

    transaction.set(rideRef, {
      rideId: rideRef.id,
      trackingId,
      passengerId: auth.uid,
      driverId: vehicle.driverId,
      vehicleId,
      vehicleType: vehicle.type,
      rideMode,
      requestedSeats,
      reservedSeatCount: initialReserved,
      origin,
      destination,
      status: initialStatus,
      paymentStatus: 'unpaid',
      acceptedAt: isShuttle ? now() : null,
      createdAt: now(),
      updatedAt: now(),
    });

    if (initialReserved > 0) {
      transaction.update(vehicleRef, {
        reservedSeats: reserved + initialReserved,
        updatedAt: now(),
      });
    }

    transaction.set(driverRequestRef(rideRef.id), {
      rideId: rideRef.id,
      driverId: vehicle.driverId,
      passengerId: auth.uid,
      vehicleId,
      vehicleType: vehicle.type,
      rideMode,
      requestedSeats,
      reservedSeatCount: initialReserved,
      origin,
      destination,
      status: initialStatus,
      paymentStatus: 'unpaid',
      createdAt: now(),
      updatedAt: now(),
    });

    transaction.set(trackingRef(trackingId), {
      trackingId,
      rideId: rideRef.id,
      vehicleId,
      vehicleType: vehicle.type,
      rideMode,
      requestedSeats,
      capacity,
      effectiveOnboard,
      originName: origin.name,
      destinationName: destination.name,
      status: initialStatus,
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
    vehicleId,
    origin,
    destination,
    createdAt: Date.now(),
  });

  return { rideId: rideRef.id, trackingId, status: initialStatus };
});

exports.acceptRide = onCall(async (request) => {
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
    if (ride.status !== RIDE_STATUS.REQUESTED) {
      throw new HttpsError('failed-precondition', 'Ride is no longer pending.');
    }

    const vehicleRef = db.collection('vehicles').doc(ride.vehicleId);
    const vehicleSnap = await transaction.get(vehicleRef);
    if (!vehicleSnap.exists) {
      throw new HttpsError('not-found', 'Vehicle not found.');
    }

    const vehicle = vehicleSnap.data();
    if (vehicle.driverId !== auth.uid) {
      throw new HttpsError('permission-denied', 'Vehicle is not assigned to you.');
    }
    if (vehicle.seatsFull === true) {
      throw new HttpsError('failed-precondition', 'Vehicle seats are full.');
    }

    const capacity = Number(vehicle.capacity || 0);
    const reserved = Number(vehicle.reservedSeats || 0);
    const occupied = Number(vehicle.occupiedSeats || 0);
    const reserveCount = ride.rideMode === 'solo' ? capacity : Number(ride.requestedSeats || 0);

    if (ride.rideMode === 'solo') {
      if (reserved !== 0 || occupied !== 0) {
        throw new HttpsError('failed-precondition', 'Vehicle is not available for a solo ride.');
      }
    } else if (Math.max(reserved, occupied) + reserveCount > capacity) {
      throw new HttpsError('failed-precondition', 'Not enough seats available.');
    }

    transaction.update(rideRef, {
      status: RIDE_STATUS.ACCEPTED,
      reservedSeatCount: reserveCount,
      acceptedAt: now(),
      updatedAt: now(),
    });
    transaction.update(driverRequestRef(rideId), {
      status: RIDE_STATUS.ACCEPTED,
      reservedSeatCount: reserveCount,
      updatedAt: now(),
    });
    transaction.update(vehicleRef, {
      reservedSeats: reserved + reserveCount,
      updatedAt: now(),
    });
    transaction.set(trackingRef(ride.trackingId), {
      status: RIDE_STATUS.ACCEPTED,
      reservedSeatCount: reserveCount,
      effectiveOnboard: Math.max(reserved + reserveCount, occupied),
      lastUpdated: now(),
    }, { merge: true });
  });

  await rtdb().ref(`ridesMeta/${rideId}`).update({ driverId: auth.uid });

  return { rideId };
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
      throw new HttpsError('failed-precondition', 'Ride can no longer be cancelled.');
    }

    const releaseCount = Number(ride.reservedSeatCount || 0);
    if (ride.status === RIDE_STATUS.ACCEPTED && releaseCount > 0) {
      const vehicleRef = db.collection('vehicles').doc(ride.vehicleId);
      const vehicleSnap = await transaction.get(vehicleRef);
      const vehicle = vehicleSnap.data();
      transaction.update(vehicleRef, {
        reservedSeats: Math.max(0, Number(vehicle.reservedSeats || 0) - releaseCount),
        updatedAt: now(),
      });
    }

    transaction.update(rideRef, {
      status: RIDE_STATUS.CANCELLED,
      cancelledBy: auth.uid,
      cancelReason: reason,
      cancelledAt: now(),
      updatedAt: now(),
    });
    transaction.update(driverRequestRef(rideId), {
      status: RIDE_STATUS.CANCELLED,
      updatedAt: now(),
    });
    transaction.set(trackingRef(ride.trackingId), {
      status: RIDE_STATUS.CANCELLED,
      lastUpdated: now(),
    }, { merge: true });
  });

  await rtdb().ref(`riderPings/${rideId}`).remove();
  await rtdb().ref(`ridesMeta/${rideId}`).remove();

  return { rideId };
});

async function boardRide(driverUid, rideId) {
  const rideRef = db.collection('rides').doc(rideId);

  await db.runTransaction(async (transaction) => {
    const rideSnap = await transaction.get(rideRef);
    if (!rideSnap.exists) {
      throw new HttpsError('not-found', 'Ride not found.');
    }

    const ride = rideSnap.data();
    if (ride.driverId !== driverUid) {
      throw new HttpsError('permission-denied', 'This ride is not assigned to you.');
    }
    if (ride.status !== RIDE_STATUS.ACCEPTED) {
      throw new HttpsError('failed-precondition', 'Ride is not accepted.');
    }
    if (!['paid', 'cash'].includes(ride.paymentStatus)) {
      throw new HttpsError('failed-precondition', 'Payment must be confirmed before boarding.');
    }

    const count = Number(ride.reservedSeatCount || ride.requestedSeats || 0);
    const vehicleRef = db.collection('vehicles').doc(ride.vehicleId);
    const vehicleSnap = await transaction.get(vehicleRef);
    const vehicle = vehicleSnap.data();

    transaction.update(vehicleRef, {
      reservedSeats: Math.max(0, Number(vehicle.reservedSeats || 0) - count),
      occupiedSeats: Number(vehicle.occupiedSeats || 0) + count,
      updatedAt: now(),
    });
    transaction.update(rideRef, {
      status: RIDE_STATUS.ONBOARD,
      boardedAt: now(),
      updatedAt: now(),
    });
    transaction.update(driverRequestRef(rideId), {
      status: RIDE_STATUS.ONBOARD,
      updatedAt: now(),
    });
    transaction.set(trackingRef(ride.trackingId), {
      status: RIDE_STATUS.ONBOARD,
      effectiveOnboard: Number(vehicle.occupiedSeats || 0) + count,
      lastUpdated: now(),
    }, { merge: true });
  });

  return { rideId };
}

exports.boardRider = onCall(async (request) => {
  const auth = requireRole(request, ROLES.DRIVER);
  const rideId = String(request.data.rideId || '').trim();
  if (!rideId) {
    throw new HttpsError('invalid-argument', 'rideId is required.');
  }
  return boardRide(auth.uid, rideId);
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
    if (![RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONBOARD].includes(ride.status)) {
      throw new HttpsError('failed-precondition', 'Ride cannot be completed.');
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

const PLATFORM_FEE_PESEWAS = 800;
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
  if (ride.vehicleType === 'cab') {
    return ride.rideMode === 'solo' ? 'cab_solo' : 'cab_shared';
  }
  return ride.vehicleType;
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
  if (![RIDE_STATUS.REQUESTED, RIDE_STATUS.ACCEPTED].includes(ride.status)) {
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

  const breakdown = computeFareBreakdown(
    rule.amountPesewas,
    PLATFORM_FEE_PESEWAS,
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
    ...breakdown,
    status: 'active',
    createdAt: now(),
    expiresAt: new Date(expiresAt).toISOString(),
  });

  return { quoteId: quoteRef.id, expiresAt, ...breakdown };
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
  if (ride.status !== RIDE_STATUS.ACCEPTED && ride.status !== RIDE_STATUS.REQUESTED) {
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
  if (ride.status !== RIDE_STATUS.ACCEPTED) {
    throw new HttpsError('failed-precondition', 'Ride is not ready for boarding.');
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
  return boardRide(auth.uid, tokenData.rideId);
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

  return boardRide(ride.driverId, rideId);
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
  if (ride.status !== RIDE_STATUS.ACCEPTED) {
    throw new HttpsError('failed-precondition', 'Ride is not accepted.');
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
  await writeAudit('cash_boarding', auth.uid, { rideId });

  return boardRide(auth.uid, rideId);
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
