import { Link } from 'react-router-dom'
import { ArrowRight, Bus, Car, MapPin, ShieldCheck } from 'lucide-react'
import { useAuth } from '../context/AppContext'
import { AdminLink, Brand, isPlatformAdmin } from '../components/ui/primitives'

export default function Landing() {
  const { user } = useAuth()

  const destination = !user
    ? '/login'
    : isPlatformAdmin(user)
      ? '/admin'
      : user.role === 'driver' || user.role === 'operator'
        ? '/driver'
        : '/plan'

  return (
    <main className="min-h-[100dvh] bg-canvas">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-[max(1rem,var(--rb-safe-top))]">
        <Link to="/" className="rounded-xl"><Brand /></Link>
        <div className="flex items-center gap-2">
          <AdminLink user={user} className="hidden sm:inline-flex" />
          <Link to={destination} className="rb-primary !min-h-[48px] !px-4 !text-sm">
            {user ? 'Open dashboard' : 'Sign in'} <ArrowRight size={16} />
          </Link>
        </div>
      </header>

      <section className="relative mx-auto w-full max-w-6xl px-5 pb-10 pt-8 sm:pt-14">
        <div className="pointer-events-none absolute -right-16 top-0 h-72 w-72 rounded-full bg-amber-200/30 blur-3xl" />
        <div className="pointer-events-none absolute -left-20 bottom-0 h-72 w-72 rounded-full bg-amber-100/50 blur-3xl" />

        <div className="relative grid items-center gap-10 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-amber-700">UG Legon · campus rides</p>
            <h1 className="mt-4 max-w-2xl text-4xl font-black leading-[1.08] tracking-tight text-slate-900 sm:text-6xl">
              Your ride is <span className="text-amber-500">right here</span> on the map.
            </h1>
            <p className="mt-5 max-w-xl text-base font-medium leading-relaxed text-slate-600 sm:text-lg">
              Tap a shuttle, shared cab or solo cab. Watch it move in real time, pay securely in app, and board with a QR or a cash fallback.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/signup" className="rb-primary !px-7">Create account</Link>
              <Link to="/map" className="rb-secondary !px-7"><MapPin size={17} /> Explore map</Link>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-slate-500">
              <span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Live vehicle tracking</span>
              <span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-amber-500" /> Paystack secure payment</span>
              <span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-slate-800" /> UG place names</span>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-sm">
            <div className="rb-card overflow-hidden rounded-[2rem] p-5">
              <div className="relative h-48 overflow-hidden rounded-2xl bg-gradient-to-br from-amber-100 via-white to-amber-50">
                <div className="absolute inset-0 opacity-60" style={{ backgroundImage: 'linear-gradient(#e2e8f0 1px, transparent 1px), linear-gradient(90deg, #e2e8f0 1px, transparent 1px)', backgroundSize: '28px 28px' }} />
                <div className="absolute left-8 top-10 flex h-10 w-10 items-center justify-center rounded-full border-4 border-white bg-amber-500 text-white shadow-lg">🚕</div>
                <div className="absolute bottom-9 right-10 flex h-10 w-10 items-center justify-center rounded-full border-4 border-white bg-slate-900 text-white shadow-lg">🚌</div>
                <div className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white bg-red-500 shadow" />
                <div className="absolute bottom-3 left-3 rounded-lg bg-white/90 px-2 py-1 text-[10px] font-bold text-slate-600 shadow">Legon · live</div>
              </div>
              <div className="mt-4 space-y-2">
                <div className="flex items-center gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 text-white"><Car size={18} /></span>
                  <span className="flex-1"><span className="block text-sm font-extrabold text-slate-900">Solo cab</span><span className="block text-[11px] text-slate-500">One flat fare · one tap</span></span>
                  <span className="text-sm font-extrabold text-amber-700">GHS 15</span>
                </div>
                <div className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white p-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700"><Bus size={18} /></span>
                  <span className="flex-1"><span className="block text-sm font-extrabold text-slate-900">Shuttle seat</span><span className="block text-[11px] text-slate-500">Auto-confirmed · per seat</span></span>
                  <span className="text-sm font-extrabold text-slate-700">GHS 3.50</span>
                </div>
              </div>
            </div>

            {isPlatformAdmin(user) && (
              <div className="rb-card mt-4 border-amber-300 p-4">
                <div className="flex items-center gap-2 text-amber-700"><ShieldCheck size={17} /><span className="text-sm font-extrabold">Platform admin</span></div>
                <p className="mt-2 text-xs font-medium text-slate-600">Your admin console is at <code className="rounded bg-amber-50 px-1.5 py-0.5 font-bold text-amber-800">/#/admin</code></p>
                <Link to="/admin" className="rb-primary mt-3 !min-h-[44px] !w-full !text-sm">Open admin console</Link>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="mx-auto grid w-full max-w-6xl gap-4 px-5 pb-[max(2.5rem,var(--rb-safe-bottom))] sm:grid-cols-3">
        {[
          { icon: Bus, title: 'Shuttles', body: 'Driver-defined campus routes with per-seat fares.' },
          { icon: Car, title: 'Cabs', body: 'Shared per seat, or exclusive solo at a flat price.' },
          { icon: MapPin, title: 'Live tracking', body: 'See vehicles move toward your pickup ping.' },
        ].map(({ icon: Icon, title, body }) => (
          <div key={title} className="rb-card-flat p-5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><Icon size={18} /></span>
            <h2 className="mt-3 text-base font-extrabold text-slate-900">{title}</h2>
            <p className="mt-1 text-sm font-medium leading-relaxed text-slate-500">{body}</p>
          </div>
        ))}
      </section>
    </main>
  )
}
