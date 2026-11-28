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

export function cancelRide(rideId, reason = '') {
  return call('cancelRide', { rideId, reason })
}

export function boardRider(rideId) {
  return call('boardRider', { rideId })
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

export function subscribeToDriverRides(driverId, callback) {
  const q = query(collection(db, 'driver_ride_requests'), where('driverId', '==', driverId))
  return onSnapshot(q, (snap) => {
    callback(snap.docs.map((document) => ({ id: document.id, ...document.data() })))
  })
}

export function subscribeToTracking(trackingId, callback) {
  return onSnapshot(doc(db, 'public_ride_tracking', trackingId), (snap) => {
    callback(snap.exists() ? snap.data() : null)
  })
}
