import { httpsCallable } from 'firebase/functions'
import { functions } from '../firebase/config'

export async function seedFareRules() {
  const callable = httpsCallable(functions, 'seedFareRules')
  const result = await callable({})
  return result.data
}

export async function upsertFareRule(payload) {
  const callable = httpsCallable(functions, 'adminUpsertFareRule')
  const result = await callable(payload)
  return result.data
}

export async function seedUgPlaces() {
  const callable = httpsCallable(functions, 'seedUgPlaces')
  const result = await callable({})
  return result.data
}

export async function reviewPlaceSuggestion(payload) {
  const callable = httpsCallable(functions, 'reviewPlaceSuggestion')
  const result = await callable(payload)
  return result.data
}
