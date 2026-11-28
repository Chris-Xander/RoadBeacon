import { httpsCallable } from 'firebase/functions'
import { collection, getDocs, onSnapshot, query, where } from 'firebase/firestore'
import Fuse from 'fuse.js'
import { db, functions } from '../firebase/config'

function mapPlaces(snapshot) {
  return snapshot.docs.map((document) => ({ id: document.id, ...document.data() }))
}

export function subscribePlaces(callback) {
  return onSnapshot(collection(db, 'places'), (snapshot) => callback(mapPlaces(snapshot)))
}

export async function getPlaces() {
  const snapshot = await getDocs(collection(db, 'places'))
  return mapPlaces(snapshot)
}

export function searchPlaces(places, term) {
  const queryText = String(term || '').trim()
  if (!queryText) return places

  const fuse = new Fuse(places, {
    keys: ['name', 'category'],
    threshold: 0.35,
    ignoreLocation: true,
  })
  return fuse.search(queryText).map((result) => result.item)
}

export function suggestPlace(payload) {
  const callable = httpsCallable(functions, 'suggestPlace')
  return callable(payload).then((result) => result.data)
}

export function subscribePlaceSuggestions(callback) {
  const q = query(collection(db, 'placeSuggestions'), where('status', '==', 'pending'))
  return onSnapshot(q, (snapshot) => {
    callback(snapshot.docs.map((document) => ({ id: document.id, ...document.data() })))
  })
}
