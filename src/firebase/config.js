import { initializeApp } from 'firebase/app'
import {
  browserSessionPersistence,
  connectAuthEmulator,
  getAuth,
  setPersistence,
} from 'firebase/auth'
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore'
import { getDatabase, connectDatabaseEmulator } from 'firebase/database'
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
}

// Emulator host resolution. `auto` (the local default) follows the hostname the
// app was opened with, so a phone on http://<LAN-IP>:5173 calls the emulators on
// that same LAN IP. DHCP changes then need no .env edit, rebuild or restart.
function normalizeHost(value) {
  const text = String(value || '').trim()
  if (!text) return null
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `http://${text}`)
    return url.hostname.replace(/^\[/, '').replace(/\]$/, '') || null
  } catch {
    return text.replace(/^https?:\/\//i, '').replace(/\/+$/, '') || null
  }
}

function browserHost() {
  if (typeof window === 'undefined') return null
  return normalizeHost(window.location.hostname)
}

const configuredHost = normalizeHost(import.meta.env.VITE_EMULATOR_HOST)
const emulatorHost = configuredHost && configuredHost.toLowerCase() !== 'auto'
  ? configuredHost
  : (browserHost() || '127.0.0.1')

// IPv6 literals need brackets when embedded in a URL.
const emulatorHttpHost = emulatorHost.includes(':') ? `[${emulatorHost}]` : emulatorHost

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)
export const rtdb = getDatabase(app)
export const functions = getFunctions(app)

// VITE_USE_EMULATORS is the single source of truth. It must also work in a
// production build served by the Hosting emulator; gating on import.meta.env.DEV
// silently removed every emulator connection from `npm run build`, which made
// the built app talk to the nonexistent real demo-roadbeacon project instead.
const useEmulators = import.meta.env.VITE_USE_EMULATORS === 'true'

// Exported for local diagnostics and headless verification.
export const activeEmulatorHost = useEmulators ? emulatorHost : null

if (useEmulators) {
  connectAuthEmulator(auth, `http://${emulatorHttpHost}:9099`, { disableWarnings: true })
  connectFirestoreEmulator(db, emulatorHost, 8080)
  connectDatabaseEmulator(rtdb, emulatorHost, 9000)
  connectFunctionsEmulator(functions, emulatorHost, 5001)
}

// Session persistence keeps each tab signed in independently, so a rider and a
// driver can use different accounts in different tabs on the same browser.
// Await this before any auth work so persistence is always set first.
export const authReady = setPersistence(auth, browserSessionPersistence).catch((error) => {
  console.error('Failed to set browser session auth persistence', error)
})
