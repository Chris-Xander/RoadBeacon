import { Link } from 'react-router-dom'
import { useAuth } from '../context/AppContext'

export default function Landing() {
  const { user } = useAuth()

  const destination = !user
    ? '/login'
    : user.platformAdmin || user.role === 'platformAdmin'
      ? '/admin'
      : user.role === 'driver' || user.role === 'operator'
        ? '/driver'
        : '/rider'

  return (
    <main className="min-h-screen bg-gradient-to-b from-beacon-50 to-white">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-2 text-xl font-bold text-beacon-800">
          <span className="inline-block h-3 w-3 rounded-full bg-beacon-600" />
          RoadBeacon
        </div>
        <Link to={destination} className="rounded-lg bg-beacon-700 px-4 py-2 text-sm font-semibold text-white hover:bg-beacon-800">
          {user ? 'Open dashboard' : 'Sign in'}
        </Link>
      </header>

      <section className="mx-auto max-w-4xl px-6 py-20 text-center">
        <p className="mb-4 text-sm font-semibold uppercase tracking-widest text-beacon-700">
          UG Legon pilot
        </p>
        <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
          Ride campus with places students actually know.
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-600">
          Find shuttles and cabs by route, track vehicles live, and pay securely before you board.
        </p>
        <div className="mt-10 flex justify-center gap-4">
          <Link to="/signup" className="rounded-lg bg-beacon-600 px-6 py-3 font-semibold text-white hover:bg-beacon-700">
            Create account
          </Link>
          <Link to="/map" className="rounded-lg border border-slate-300 px-6 py-3 font-semibold text-slate-700 hover:bg-slate-50">
            View map
          </Link>
        </div>
      </section>

      <section className="mx-auto grid max-w-5xl gap-6 px-6 pb-20 sm:grid-cols-3">
        {[
          ['Shuttles', 'Per-seat fares on driver-defined campus routes.'],
          ['Cabs', 'Shared per-seat or exclusive solo rides.'],
          ['Live tracking', 'See vehicles and your pickup ping on the map.'],
        ].map(([title, body]) => (
          <div key={title} className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="font-semibold text-slate-900">{title}</h2>
            <p className="mt-2 text-sm text-slate-600">{body}</p>
          </div>
        ))}
      </section>
    </main>
  )
}
