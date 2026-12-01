import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth'
import { doc, getDoc } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { auth, authReady, db, functions } from '../firebase/config'
import { friendlyError } from '../utils/errors'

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

export async function onAuthChange(callback) {
  await authReady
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
  await authReady
  try {
    const credential = await signInWithEmailAndPassword(auth, email, password)
    return await hydrateSession(credential.user)
  } catch (error) {
    throw new Error(friendlyError(error))
  }
}

export async function logout() {
  await authReady
  await signOut(auth)
}

export async function signupRider(payload) {
  await authReady
  try {
    const callable = httpsCallable(functions, 'signupRider')
    const result = await callable(payload)
    return result.data
  } catch (error) {
    throw new Error(friendlyError(error))
  }
}

export async function signupDriver(payload) {
  await authReady
  try {
    const callable = httpsCallable(functions, 'signupDriver')
    const result = await callable(payload)
    return result.data
  } catch (error) {
    throw new Error(friendlyError(error))
  }
}

export async function refreshSession() {
  await authReady
  return hydrateSession(auth.currentUser)
}
