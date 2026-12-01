import { collection, doc, getDocs, onSnapshot, query, where } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from '../firebase/config'

function call(name, payload) {
  const callable = httpsCallable(functions, name)
  return callable(payload).then((result) => result.data)
}

export function requestRide(payload) {
  return call('requestRide', payload)
}

export function acceptRide(rideId) {
  return call('acceptRide', { rideId })
}

export function rejectRide(rideId, reason = '') {
  return call('rejectRide', { rideId, reason })
}

export function cancelRide(rideId, reason = '') {
  return call('cancelRide', { rideId, reason })
}

export function boardRider(rideId) {
  return call('boardRider', { rideId })
}

export function startRide(rideId) {
  return call('startRide', { rideId })
}

export function confirmShuttlePickup(rideId) {
  return call('confirmShuttlePickup', { rideId })
}

export function updateRidePickup(rideId, origin) {
  return call('updateRidePickup', { rideId, origin })
}

export function completeRide(rideId) {
  return call('completeRide', { rideId })
}

export function setSeatsFull(payload) {
  return call('setSeatsFull', payload)
}

export function setOnboardCount(payload) {
  return call('setOnboardCount', payload)
}

export async function getOnlineVehicles() {
  const q = query(collection(db, 'vehicles'), where('status', '==', 'online'))
  const snap = await getDocs(q)
  return snap.docs.map((document) => ({ id: document.id, ...document.data() }))
}

// Live subscription: vehicles going online after the screen opens must appear
// immediately, without a reload.
export function subscribeOnlineVehicles(callback) {
  const q = query(collection(db, 'vehicles'), where('status', '==', 'online'))
  return onSnapshot(q, (snap) => {
    callback(snap.docs.map((document) => ({ id: document.id, ...document.data() })))
  })
}

const ACTIVE_RIDE_STATUSES = ['requested', 'accepted', 'onboard']

function trackingTime(value) {
  if (!value) return 0
  if (typeof value.toMillis === 'function') return value.toMillis()
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

// Riders are not allowed to read raw `rides`, so the passenger-safe tracking
// mirror carries a passengerId and lets a screen restore its active ride after
// a reload or a new sign-in.
export function subscribeToMyRideSummaries(passengerId, callback) {
  const q = query(
    collection(db, 'public_ride_tracking'),
    where('passengerId', '==', passengerId),
  )
  return onSnapshot(q, (snap) => {
    const summaries = snap.docs
      .map((document) => ({ id: document.id, ...document.data() }))
      .sort((a, b) => trackingTime(b.lastUpdated) - trackingTime(a.lastUpdated))

    // Ended rides belong in history only. Returning one here made the bottom
    // sheet replay cancelled/completed feedback on every later request.
    const active = summaries.find((item) => ACTIVE_RIDE_STATUSES.includes(item.status))
    callback(active || null)
  })
}

export function subscribeToMyRideHistory(passengerId, callback) {
  const q = query(
    collection(db, 'public_ride_tracking'),
    where('passengerId', '==', passengerId),
  )
  return onSnapshot(q, (snap) => {
    callback(snap.docs
      .map((document) => ({ id: document.id, ...document.data() }))
      .sort((a, b) => trackingTime(b.lastUpdated) - trackingTime(a.lastUpdated)))
  })
}

export function subscribeToDriverOffers(driverId, callback) {
  const q = query(collection(db, 'driver_ride_offers'), where('driverId', '==', driverId))
  return onSnapshot(q, (snap) => {
    callback(snap.docs.map((document) => ({ id: document.id, ...document.data() })))
  })
}

export function subscribeToDriverRides(driverId, callback) {
  const q = query(collection(db, 'driver_ride_requests'), where('driverId', '==', driverId))
  return onSnapshot(q, (snap) => {
    callback(snap.docs.map((document) => ({ id: document.id, ...document.data() })))
  })
}

export function subscribeToDriverRideHistory(driverId, callback) {
  const q = query(collection(db, 'driver_ride_requests'), where('driverId', '==', driverId))
  return onSnapshot(q, (snap) => {
    callback(snap.docs
      .map((document) => ({ id: document.id, ...document.data() }))
      .sort((a, b) => trackingTime(b.updatedAt || b.createdAt) - trackingTime(a.updatedAt || a.createdAt)))
  })
}

export function subscribeToTracking(trackingId, callback) {
  return onSnapshot(doc(db, 'public_ride_tracking', trackingId), (snap) => {
    callback(snap.exists() ? snap.data() : null)
  })
}
