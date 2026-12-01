import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bus, Car, CarFront, ShieldCheck, UserRound } from 'lucide-react'
import { login, signupDriver, signupRider } from '../services/authService'
import { useAuth } from '../context/AppContext'
import { Brand, ChoiceTile, Field, friendlyMessage, isPlatformAdmin } from '../components/ui/primitives'

const VEHICLE_TYPES = [
  { value: 'cab', label: 'Cab', subtitle: 'Solo or shared seats', icon: Car },
  { value: 'shuttle', label: 'Shuttle', subtitle: 'Campus route bus', icon: Bus },
  { value: 'campus_mobility', label: 'Campus mobility', subtitle: 'Other campus vehicle', icon: CarFront },
]

function homeFor(session) {
  if (isPlatformAdmin(session)) return '/admin'
  if (session?.role === 'driver' || session?.role === 'operator') return '/driver'
  return '/plan'
}

export default function Signup() {
  const [mode, setMode] = useState('rider')
  const [form, setForm] = useState({
    displayName: '',
    email: '',
    password: '',
    phone: '',
    vehicleType: 'cab',
    capacity: '4',
    registration: '',
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const { refreshSession } = useAuth()

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const base = {
        displayName: form.displayName,
        email: form.email,
        password: form.password,
        phone: form.phone,
      }

      if (mode === 'driver') {
        await signupDriver({
          ...base,
          vehicle: {
            type: form.vehicleType,
            capacity: Number(form.capacity),
            registration: form.registration,
          },
        })
      } else {
        await signupRider(base)
      }

      const session = await login({ email: form.email, password: form.password })
      await refreshSession()
      navigate(homeFor(session), { replace: true })
    } catch (err) {
      setError(friendlyMessage(err, 'Unable to create account.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-[100dvh] bg-canvas px-4 py-[max(2rem,var(--rb-safe-top))] sm:px-6">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-5 flex items-center justify-between">
          <Link to="/" className="rounded-xl"><Brand /></Link>
          <Link to="/login" className="text-sm font-bold text-amber-700">Sign in</Link>
        </div>

        <form onSubmit={handleSubmit} className="rb-card p-5 sm:p-8">
          <h1 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Create your account</h1>
          <p className="mt-1 text-sm font-medium text-slate-500">Riders request rides. Drivers publish vehicles and routes.</p>

          <div className="mt-6 grid grid-cols-2 gap-2">
            <ChoiceTile
              selected={mode === 'rider'}
              icon={UserRound}
              title="I'm a rider"
              subtitle="Request & pay"
              onClick={() => setMode('rider')}
            />
            <ChoiceTile
              selected={mode === 'driver'}
              icon={CarFront}
              title="I'm a driver"
              subtitle="Accept & earn"
              onClick={() => setMode('driver')}
            />
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Full name" required value={form.displayName} onChange={(event) => update('displayName', event.target.value)} placeholder="Your name" /></div>
            <div className="sm:col-span-2"><Field label="Email" type="email" required value={form.email} onChange={(event) => update('email', event.target.value)} placeholder="you@ug.edu.gh" /></div>
            <Field label="Password" type="password" required minLength={6} value={form.password} onChange={(event) => update('password', event.target.value)} placeholder="At least 6 characters" />
            <Field label="Phone (optional)" type="tel" value={form.phone} onChange={(event) => update('phone', event.target.value)} placeholder="0XX XXX XXXX" />
          </div>

          {mode === 'driver' && (
            <div className="mt-6 rounded-2xl border border-amber-100 bg-amber-50/50 p-4">
              <h2 className="text-sm font-extrabold text-slate-900">Vehicle details</h2>
              <p className="mt-0.5 text-[11px] font-medium text-slate-500">Tap the vehicle you will drive.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {VEHICLE_TYPES.map((type) => (
                  <ChoiceTile
                    key={type.value}
                    compact
                    selected={form.vehicleType === type.value}
                    icon={type.icon}
                    title={type.label}
                    subtitle={type.subtitle}
                    onClick={() => update('vehicleType', type.value)}
                  />
                ))}
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Seats" type="number" min={1} max={100} required value={form.capacity} onChange={(event) => update('capacity', event.target.value)} />
                <Field label="Registration" required value={form.registration} onChange={(event) => update('registration', event.target.value.toUpperCase())} placeholder="e.g. GE 1234 A" />
              </div>
            </div>
          )}

          {error && <p className="mt-4 rounded-xl border border-red-100 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700">{error}</p>}

          <button type="submit" disabled={busy} className="rb-primary mt-6 w-full">
            {busy ? 'Creating…' : 'Create account'}
          </button>

          <p className="mt-4 flex items-center justify-center gap-2 text-center text-[11px] font-medium text-slate-500">
            <ShieldCheck size={14} /> Paystack handles KYC. Do not upload ID images to Firebase.
          </p>

          <p className="mt-4 text-center text-sm font-medium text-slate-500">
            Already registered? <Link to="/login" className="font-extrabold text-amber-700">Sign in</Link>
          </p>
        </form>
      </div>
    </main>
  )
}
