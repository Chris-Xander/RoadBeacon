import { httpsCallable } from 'firebase/functions'
import { collection, onSnapshot, query, where } from 'firebase/firestore'
import { db, functions } from '../firebase/config'

function call(name, payload) {
  const callable = httpsCallable(functions, name)
  return callable(payload).then((result) => result.data)
}

export function subscribeRoutes(callback) {
  return onSnapshot(collection(db, 'routes'), (snapshot) => {
    callback(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })))
  })
}

export function subscribeActiveShuttleRuns(callback) {
  const q = query(collection(db, 'shuttleRuns'), where('status', '==', 'active'))
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })))
  })
}

export function upsertShuttleRoute(payload) {
  return call('upsertShuttleRoute', payload)
}

export function startShuttleRun(payload) {
  return call('startShuttleRun', payload)
}

export function endShuttleRun(runId) {
  return call('endShuttleRun', { runId })
}
