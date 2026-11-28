import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth'
import { doc, getDoc } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { auth, db, functions } from '../firebase/config'

async function hydrateSession(firebaseUser) {
  if (!firebaseUser) return null

  const tokenResult = await firebaseUser.getIdTokenResult(true)
  const profileSnap = await getDoc(doc(db, 'users', firebaseUser.uid))
  const profile = profileSnap.exists() ? profileSnap.data() : null

  return {
    uid: firebaseUser.uid,
    email: firebaseUser.email,
    displayName: firebaseUser.displayName || profile?.displayName || '',
    role: profile?.role || tokenResult.claims.role || 'rider',
    platformAdmin: tokenResult.claims.platformAdmin === true,
    claims: tokenResult.claims,
    profile,
  }
}

export function onAuthChange(callback) {
  return onAuthStateChanged(auth, async (firebaseUser) => {
    try {
      const session = await hydrateSession(firebaseUser)
      callback(session)
    } catch (error) {
      console.error('Failed to hydrate session', error)
      callback(null)
    }
  })
}

export async function login({ email, password }) {
  const credential = await signInWithEmailAndPassword(auth, email, password)
  return hydrateSession(credential.user)
}

export async function logout() {
  await signOut(auth)
}

export async function signupRider(payload) {
  const callable = httpsCallable(functions, 'signupRider')
  const result = await callable(payload)
  return result.data
}

export async function signupDriver(payload) {
  const callable = httpsCallable(functions, 'signupDriver')
  const result = await callable(payload)
  return result.data
}

export async function refreshSession() {
  return hydrateSession(auth.currentUser)
}
