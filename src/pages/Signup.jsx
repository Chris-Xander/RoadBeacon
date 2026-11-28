import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { login, signupDriver, signupRider } from '../services/authService'
import { useAuth } from '../context/AppContext'

const VEHICLE_TYPES = [
  { value: 'shuttle', label: 'Shuttle (bus)' },
  { value: 'cab', label: 'Cab' },
  { value: 'campus_mobility', label: 'Campus mobility' },
]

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
      navigate(
        session.platformAdmin || session.role === 'platformAdmin'
          ? '/admin'
          : session.role === 'driver' || session.role === 'operator'
            ? '/driver'
            : '/rider',
        { replace: true },
      )
    } catch (err) {
      setError(err.message || 'Unable to create account.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <form onSubmit={handleSubmit} className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">Create your account</h1>
        <p className="mt-1 text-sm text-slate-500">Start with a rider or driver account.</p>

        <div className="mt-6 grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1">
          {['rider', 'driver'].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setMode(value)}
              className={`rounded-md py-2 text-sm font-semibold capitalize ${
                mode === value ? 'bg-white text-beacon-700 shadow-sm' : 'text-slate-500'
              }`}
            >
              {value}
            </button>
          ))}
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Full name
            <input required value={form.displayName} onChange={(e) => update('displayName', e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Email
            <input type="email" required value={form.email} onChange={(e) => update('email', e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Password
            <input type="password" required minLength={6} value={form.password} onChange={(e) => update('password', e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Phone (optional)
            <input value={form.phone} onChange={(e) => update('phone', e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
          </label>
        </div>

        {mode === 'driver' && (
          <div className="mt-6 rounded-xl border border-slate-200 p-4">
            <h2 className="font-semibold text-slate-900">Vehicle details</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Vehicle type
                <select value={form.vehicleType} onChange={(e) => update('vehicleType', e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                  {VEHICLE_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Seats
                <input type="number" min={1} max={100} required value={form.capacity} onChange={(e) => update('capacity', e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Registration
                <input required value={form.registration} onChange={(e) => update('registration', e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 uppercase" />
              </label>
            </div>
          </div>
        )}

        {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <button type="submit" disabled={busy} className="mt-6 w-full rounded-lg bg-beacon-700 py-3 font-semibold text-white hover:bg-beacon-800 disabled:opacity-60">
          {busy ? 'Creating…' : 'Create account'}
        </button>

        <p className="mt-6 text-center text-sm text-slate-500">
          Already registered? <Link to="/login" className="font-semibold text-beacon-700">Sign in</Link>
        </p>
      </form>
    </main>
  )
}
