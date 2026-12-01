import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, MapPin, ShieldCheck } from 'lucide-react'
import { login } from '../services/authService'
import { useAuth } from '../context/AppContext'
import { Brand, Field, isPlatformAdmin, friendlyMessage } from '../components/ui/primitives'

function homeFor(user) {
  if (isPlatformAdmin(user)) return '/admin'
  if (user?.role === 'driver' || user?.role === 'operator') return '/driver'
  return '/plan'
}

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const { refreshSession } = useAuth()

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const session = await login({ email, password })
      await refreshSession()
      navigate(homeFor(session), { replace: true })
    } catch (err) {
      setError(friendlyMessage(err, 'Unable to sign in. Check your email and password.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="grid min-h-[100dvh] bg-canvas lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-amber-500 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-amber-300/40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-24 h-96 w-96 rounded-full bg-amber-700/30 blur-3xl" />
        <Link to="/" className="relative flex items-center gap-3 text-white"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20"><MapPin size={18} /></span><span className="text-xl font-black">RoadBeacon</span></Link>
        <div className="relative max-w-md">
          <h1 className="text-4xl font-black leading-tight">Campus rides, mapped.</h1>
          <p className="mt-4 text-base font-medium text-amber-50">Pick a shuttle or cab, track it live, and pay before you board.</p>
          <div className="mt-8 flex items-center gap-2 rounded-2xl bg-white/15 px-4 py-3 text-sm font-bold backdrop-blur">
            <ShieldCheck size={18} /> Admin console: /#/admin
          </div>
        </div>
        <p className="relative text-xs font-semibold text-amber-100">UG Legon pilot · built for students</p>
      </section>

      <section className="flex items-center justify-center px-4 py-[max(2rem,var(--rb-safe-top))] sm:px-8">
        <form onSubmit={handleSubmit} className="w-full max-w-md">
          <div className="mb-6 flex items-center justify-between">
            <Link to="/" className="rounded-xl"><Brand /></Link>
            <Link to="/signup" className="text-sm font-bold text-amber-700">Create account</Link>
          </div>

          <div className="rb-card p-6 sm:p-8">
            <h1 className="text-2xl font-black tracking-tight text-slate-900">Welcome back</h1>
            <p className="mt-1 text-sm font-medium text-slate-500">Sign in to continue your ride.</p>

            <div className="mt-6 space-y-4">
              <Field label="Email" type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@ug.edu.gh" />
              <Field label="Password" type="password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" />
            </div>

            {error && <p className="mt-4 rounded-xl border border-red-100 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700">{error}</p>}

            <button type="submit" disabled={busy} className="rb-primary mt-6 w-full">
              {busy ? 'Signing in…' : 'Sign in'} {!busy && <ArrowRight size={17} />}
            </button>

            <p className="mt-6 text-center text-sm font-medium text-slate-500">
              New here? <Link to="/signup" className="font-extrabold text-amber-700">Create an account</Link>
            </p>
          </div>
        </form>
      </section>
    </main>
  )
}
