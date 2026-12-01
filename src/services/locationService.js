import { onValue, ref } from 'firebase/database'
import { httpsCallable } from 'firebase/functions'
import { functions, rtdb } from '../firebase/config'

export function subscribeLiveLocations(callback) {
  return onValue(ref(rtdb, 'liveLocations'), (snapshot) => {
    const value = snapshot.val() || {}
    // Ignore legacy demo points as well as malformed records. Only a real
    // broadcast from an authenticated driver may produce a vehicle marker.
    callback(Object.values(value).filter((item) => (
      item?.demo !== true
      && Number.isFinite(Number(item?.latitude))
      && Number.isFinite(Number(item?.longitude))
    )))
  })
}

export function subscribeRiderPings(callback) {
  return onValue(ref(rtdb, 'riderPings'), (snapshot) => {
    const value = snapshot.val() || {}
    callback(Object.values(value))
  })
}

export async function updateDriverLocation(payload) {
  const callable = httpsCallable(functions, 'updateDriverLocation')
  const result = await callable(payload)
  return result.data
}

export function watchDeviceLocation(onPosition, onError) {
  if (!navigator.geolocation) {
    onError?.(new Error('Geolocation is not available on this device.'))
    return () => {}
  }

  const watchId = navigator.geolocation.watchPosition(
    (position) => onPosition({
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      heading: position.coords.heading || 0,
      speed: position.coords.speed || 0,
    }),
    (error) => onError?.(error),
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 },
  )

  return () => navigator.geolocation.clearWatch(watchId)
}
