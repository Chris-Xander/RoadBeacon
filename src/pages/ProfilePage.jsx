import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Car, Clock3, LogOut, MapPin, UserRound } from 'lucide-react'
import { useAuth } from '../context/AppContext'
import { subscribeToDriverRideHistory, subscribeToMyRideHistory } from '../services/rideService'
import { AdminLink, Brand, Pill, SectionTitle, friendlyMessage, isPlatformAdmin } from '../components/ui/primitives'

function timeValue(value) {
  if (!value) return 0
  if (typeof value.toMillis === 'function') return value.toMillis()
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function formatWhen(value) {
  const millis = timeValue(value)
  if (!millis) return 'Recent'
  return new Date(millis).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function statusTone(status) {
  if (status === 'completed') return 'green'
  if (status === 'cancelled' || status === 'rejected') return 'red'
  return 'amber'
}

function statusLabel(status) {
  if (status === 'completed') return 'Completed'
  if (status === 'cancelled') return 'Cancelled'
  if (status === 'rejected') return 'Declined'
  return String(status || 'Active').replace(/_/g, ' ')
}

export default function ProfilePage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [history, setHistory] = useState([])
  const [error, setError] = useState('')

  const driver = user?.role === 'driver' || user?.role === 'operator'
  const backTo = driver ? '/driver' : isPlatformAdmin(user) ? '/admin' : '/plan'

  useEffect(() => {
    if (!user?.uid) return undefined
    setError('')
    try {
      return driver
        ? subscribeToDriverRideHistory(user.uid, setHistory)
        : subscribeToMyRideHistory(user.uid, setHistory)
    } catch (err) {
      setError(friendlyMessage(err, 'Could not load trip history.'))
      return undefined
    }
  }, [user?.uid, driver])

  async function handleSignOut() {
    await logout()
    navigate('/login', { replace: true })
  }

  const recent = history.slice(0, 5)

  return (
    <main className="min-h-[100dvh] bg-canvas px-4 pb-[max(2rem,var(--rb-safe-bottom))] pt-[max(1rem,var(--rb-safe-top))] sm:px-6">
      <div className="mx-auto w-full max-w-2xl">
        <header className="flex items-center justify-between gap-3">
          <Link to={backTo} className="flex h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-extrabold text-slate-700">
            <ArrowLeft size={16} /> Back
          </Link>
          <Link to="/" className="rounded-xl"><Brand /></Link>
        </header>

        <section className="rb-card mt-6 p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-slate-900 text-white">
              <UserRound size={24} />
            </span>
            <div className="min-w-0">
              <p className="text-lg font-black text-slate-900">{user?.displayName || user?.profile?.displayName || 'RoadBeacon user'}</p>
              <p className="text-xs font-bold capitalize text-slate-500">
                {driver ? 'Driver account' : 'Rider account'} · {user?.email || 'Signed-in account'}
              </p>
            </div>
          </div>
        </section>

        <section className="rb-card mt-4 p-5">
          <SectionTitle
            title={driver ? 'Your last 5 jobs' : 'Your last 5 trips'}
            subtitle={driver ? 'Requests assigned to your vehicle' : 'Places you recently rode to'}
            right={<Pill tone="amber"><Clock3 size={12} /> Latest first</Pill>}
          />

          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700">{error}</p>}

          {!error && recent.length === 0 && (
            <div className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs font-bold text-slate-500">
              {driver ? 'No jobs yet. Go online to receive requests.' : 'No trips yet. Your completed rides will appear here.'}
            </div>
          )}

          <div className="mt-2 space-y-2">
            {recent.map((item) => {
              const status = item.status || ''
              return (
                <article key={item.id || item.rideId || item.trackingId} className="rounded-2xl border border-slate-100 bg-white p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-slate-900">
                        {driver
                          ? `${item.passengerName || 'Rider'} · ${item.rideTypeLabel || (String(item.vehicleType || '').toLowerCase() === 'shuttle' ? 'Shuttle' : 'Ride')}`
                          : `To ${item.destinationName || item.destination?.name || 'campus'}`}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] font-semibold text-slate-500">
                        <MapPin size={12} className="shrink-0 text-amber-600" />
                        {item.originName || item.origin?.name || 'Campus'} → {item.destinationName || item.destination?.name || 'Campus'}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-400">
                        <span>{formatWhen(item.completedAt || item.updatedAt || item.lastUpdated || item.createdAt)}</span>
                        {driver ? (
                          <span className={item.paymentStatus === 'cash' ? 'text-amber-700' : item.paymentStatus === 'paid' ? 'text-emerald-700' : 'text-slate-400'}>
                            {item.paymentStatus === 'cash' ? 'Cash' : item.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                          </span>
                        ) : (
                          <span>{item.driverName ? `With ${item.driverName}` : 'RoadBeacon'}</span>
                        )}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Pill tone={statusTone(status)}>{statusLabel(status)}</Pill>
                      <Car size={14} className="text-slate-300" />
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </section>

        <section className="rb-card mt-4 flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <p className="text-sm font-extrabold text-slate-900">Account actions</p>
            <p className="text-[11px] font-semibold text-slate-500">Payout and app settings live under Settings.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/settings" className="rb-secondary !min-h-[44px] !px-3 !text-xs">Settings</Link>
            <AdminLink user={user} />
            <button type="button" onClick={handleSignOut} className="rb-secondary !min-h-[44px] !px-3 !text-xs">
              <LogOut size={15} /> Sign out
            </button>
          </div>
        </section>
      </div>
    </main>
  )
}
