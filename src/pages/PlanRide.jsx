import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Check,
  Clock3,
  Crosshair,
  MapPin,
  Navigation,
  Search,
  Settings,
  UserRound,
} from 'lucide-react'
import { useAuth } from '../context/AppContext'
import { subscribeToMyRideHistory } from '../services/rideService'
import { subscribePlaces } from '../services/placeService'
import { DEFAULT_DESTINATION, DEFAULT_ORIGIN, RIDE_OPTIONS } from '../config/rides'
import { AdminLink, Brand, ModalDialog, Notice } from '../components/ui/primitives'

function readPoint(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    const point = JSON.parse(raw)
    if (!Number.isFinite(Number(point.latitude)) || !Number.isFinite(Number(point.longitude))) return fallback
    return { ...point, latitude: Number(point.latitude), longitude: Number(point.longitude) }
  } catch {
    return fallback
  }
}

function toPoint(place) {
  if (!place) return null
  const location = place.location || place
  const latitude = Number(location.latitude ?? location.lat)
  const longitude = Number(location.longitude ?? location.lng)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  return {
    id: place.id || place.placeId || place.name,
    name: place.name,
    latitude,
    longitude,
  }
}

export default function PlanRide() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const savedDestination = useMemo(() => readPoint('rb-destination', DEFAULT_DESTINATION), [])
  const [query, setQuery] = useState(savedDestination.name)
  const [places, setPlaces] = useState([])
  const [history, setHistory] = useState([])
  const [origin, setOrigin] = useState(() => readPoint('rb-origin', DEFAULT_ORIGIN))
  const [pendingDestination, setPendingDestination] = useState(null)
  const [pendingRide, setPendingRide] = useState(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [step, setStep] = useState('destination')
  const [gpsBusy, setGpsBusy] = useState(false)
  const [gpsMessage, setGpsMessage] = useState('')

  useEffect(() => {
    const unsubscribers = [subscribePlaces(setPlaces)]
    if (user?.uid) unsubscribers.push(subscribeToMyRideHistory(user.uid, setHistory))
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
  }, [user?.uid])

  const suggestions = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term || term === savedDestination.name.toLowerCase()) return []
    return places
      .filter((place) => String(place.name || '').toLowerCase().includes(term))
      .map(toPoint)
      .filter(Boolean)
      .slice(0, 6)
  }, [places, query, savedDestination.name])

  const recentDestinations = useMemo(() => {
    const seen = new Set()
    return history
      .map((ride) => toPoint(ride.destination || (ride.destinationName ? {
        name: ride.destinationName,
        latitude: ride.destination?.latitude,
        longitude: ride.destination?.longitude,
      } : null)))
      .filter((point) => {
        if (!point?.name || seen.has(point.name)) return false
        seen.add(point.name)
        return true
      })
      .slice(0, 3)
  }, [history])

  function choose(point) {
    const normalized = toPoint(point)
    if (!normalized) return
    setQuery(normalized.name)
    setPendingDestination(normalized)
  }

  function resolveDestination() {
    const text = query.trim()
    if (!text) {
      setGpsMessage('Enter a destination first.')
      return
    }
    const exact = places.map(toPoint).find((place) => place?.name.toLowerCase() === text.toLowerCase())
    const point = exact
      || (text === savedDestination.name.toLowerCase() ? savedDestination : null)
      || toPoint({ ...DEFAULT_DESTINATION, name: text, id: `typed_${text.toLowerCase().replace(/\s+/g, '_')}` })
    setPendingDestination(point)
    setGpsMessage('')
    setStep('destination')
    setDialogOpen(true)
  }

  function startConfirm(option = null) {
    setPendingRide(option)
    resolveDestination()
  }

  function confirmDestination() {
    if (!pendingDestination) return
    setStep('pickup')
    setGpsMessage('')
  }

  function useCurrentLocation() {
    setGpsBusy(true)
    setGpsMessage('')
    if (!navigator.geolocation) {
      setOrigin(DEFAULT_ORIGIN)
      setGpsBusy(false)
      setGpsMessage('GPS is not available here. We will use the campus pickup point.')
      return
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = {
          id: 'my_current_location',
          name: 'My current location',
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        }
        setOrigin(point)
        setGpsBusy(false)
        setGpsMessage('Location confirmed. You can change it before continuing.')
      },
      () => {
        setOrigin(DEFAULT_ORIGIN)
        setGpsBusy(false)
        setGpsMessage('We could not get GPS. Confirm the campus pickup point below.')
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 },
    )
  }

  function confirmAndContinue() {
    if (!pendingDestination) return
    window.localStorage.setItem('rb-destination', JSON.stringify(pendingDestination))
    window.localStorage.setItem('rb-origin', JSON.stringify(origin))
    setDialogOpen(false)
    navigate(`/rider${pendingRide ? `?ride=${pendingRide.id}` : ''}`)
  }

  return (
    <main className="min-h-[100dvh] bg-canvas px-4 pb-[max(2rem,var(--rb-safe-bottom))] pt-[max(1rem,var(--rb-safe-top))] sm:px-6">
      <div className="mx-auto w-full max-w-2xl">
        <header className="flex items-center justify-between gap-3">
          <Link to="/settings" className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-amber-300" aria-label="Open settings">
            <Settings size={20} />
          </Link>
          <Link to="/" className="rounded-xl"><Brand /></Link>
          <Link to="/profile" className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm" aria-label="Open profile">
            <UserRound size={20} />
          </Link>
        </header>

        <section className="mt-7">
          <h1 className="text-3xl font-black tracking-tight text-slate-900 sm:text-4xl">Go where you need.</h1>
          <p className="mt-1 text-sm font-medium text-slate-500">Campus rides, fixed fares, live drivers.</p>
        </section>

        <section className="rb-card mt-6 p-3 !bg-white" aria-label="Plan your destination">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 transition focus-within:border-amber-400 focus-within:ring-4 focus-within:ring-amber-100">
            <Search size={19} className="shrink-0 text-amber-700" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') resolveDestination()
              }}
              placeholder="Where we headed?"
              aria-label="Destination"
              className="min-h-[54px] w-full bg-transparent text-sm font-bold text-slate-900 outline-none placeholder:text-slate-400"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} className="text-xs font-extrabold text-slate-400" aria-label="Clear destination">
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={resolveDestination}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white shadow-sm transition hover:bg-amber-600 focus:outline-none focus:ring-4 focus:ring-amber-200 active:scale-[0.98]"
              aria-label="Confirm destination"
              title="Confirm destination"
            >
              <ArrowRight size={20} />
            </button>
          </div>
          <p className="mt-2 flex items-center gap-2 px-1 text-[11px] font-semibold text-slate-500">
            <MapPin size={13} className="text-emerald-600" /> Pickup: {origin.name}
          </p>

          {suggestions.length > 0 && (
            <div className="mt-2 space-y-1 rounded-xl border border-slate-100 bg-white p-1">
              {suggestions.map((place) => (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => choose(place)}
                  className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-left text-xs font-bold text-slate-700 transition hover:bg-amber-50"
                >
                  <MapPin size={14} className="shrink-0 text-amber-600" /> {place.name}
                </button>
              ))}
            </div>
          )}
        </section>

        {recentDestinations.length > 0 && (
          <section className="mt-6">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <Clock3 size={16} className="text-amber-600" /> Recent destinations
            </h2>
            <div className="mt-2 space-y-2">
              {recentDestinations.map((point) => (
                <button
                  key={point.name}
                  type="button"
                  onClick={() => choose(point)}
                  className="flex min-h-[54px] w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 text-left transition hover:border-amber-300"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><MapPin size={16} /></span>
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-900">{point.name}</span>
                  <ArrowRight size={16} className="text-amber-600" />
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="mt-7">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-slate-900">Choose a ride</h2>
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-700">Fixed fares</span>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {RIDE_OPTIONS.map((option) => {
              const Icon = option.icon
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => startConfirm(option)}
                  className="rb-card flex min-h-[92px] items-center gap-3 p-3 text-left transition hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-float"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white">
                    <Icon size={21} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-extrabold text-slate-900">{option.title}</span>
                    <span className="mt-0.5 block truncate text-[11px] font-semibold text-slate-500">{option.subtitle}</span>
                    <span className="mt-1.5 block text-sm font-black text-amber-700">{option.price}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 text-[11px] font-semibold text-slate-500">
          <span>Every request is shown to all eligible online drivers.</span>
          <span>Solo cab is one flat fare.</span>
          <AdminLink user={user} />
          {user && (
            <button type="button" onClick={logout} className="font-extrabold text-slate-700">Sign out</button>
          )}
        </div>
      </div>

      <ModalDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        eyebrow="Step 1 of 2 · route"
        title={step === 'destination' ? 'Confirm your destination' : 'Confirm your pickup'}
        size="md"
      >
        <div className="space-y-3">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700"><MapPin size={17} /></span>
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">Pickup</p>
                <p className="truncate text-sm font-extrabold text-slate-900">{origin.name}</p>
              </div>
            </div>
            <div className="my-2 ml-[17px] h-5 border-l-2 border-dashed border-amber-300" />
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><Navigation size={17} /></span>
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">Destination</p>
                <p className="truncate text-sm font-extrabold text-slate-900">{pendingDestination?.name || 'Choose a destination'}</p>
                {pendingRide && <p className="text-[11px] font-semibold text-amber-700">{pendingRide.title} · {pendingRide.price}</p>}
              </div>
            </div>
          </div>

          {step === 'destination' ? (
            <>
              <p className="text-xs font-semibold leading-relaxed text-slate-500">
                Check the name before continuing. You can still adjust the pickup on the ride screen.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setDialogOpen(false)} className="rb-secondary !min-h-[48px] !text-xs">
                  Change
                </button>
                <button type="button" onClick={confirmDestination} data-autofocus className="rb-primary !min-h-[48px] !text-xs">
                  Confirm destination <ArrowRight size={15} />
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={useCurrentLocation}
                disabled={gpsBusy}
                className="flex min-h-[52px] w-full items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 text-left transition hover:bg-amber-100 disabled:opacity-60"
              >
                <Crosshair size={18} className="shrink-0 text-amber-700" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-extrabold text-slate-900">{gpsBusy ? 'Getting your location…' : 'Use my current location'}</span>
                  <span className="block text-[11px] font-semibold text-amber-800">Shows drivers where to meet you</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOrigin(DEFAULT_ORIGIN)
                  setGpsMessage('Campus pickup selected.')
                }}
                className="rb-secondary w-full !min-h-[48px] !text-xs"
              >
                Use campus pickup instead
              </button>
              {gpsMessage && <Notice kind={gpsMessage.includes('could not') || gpsMessage.includes('not available') ? 'error' : 'info'}>{gpsMessage}</Notice>}
              <button
                type="button"
                onClick={confirmAndContinue}
                data-autofocus
                className="rb-primary w-full !min-h-[50px] !text-sm"
              >
                <Check size={17} /> Confirm and continue
              </button>
            </>
          )}
        </div>
      </ModalDialog>
    </main>
  )
}
