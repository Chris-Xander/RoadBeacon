import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, MapPin, Search, Send, X } from 'lucide-react'
import { useAuth } from '../context/AppContext'
import { subscribeLiveLocations, subscribeRiderPings } from '../services/locationService'
import { searchPlaces, subscribePlaces, suggestPlace } from '../services/placeService'
import { subscribeActiveShuttleRuns } from '../services/routeService'
import { subscribeOnlineVehicles } from '../services/rideService'
import MapCanvas from '../components/ui/MapCanvas'
import { AdminLink, Notice, Pill, TopBar, friendlyMessage } from '../components/ui/primitives'

export default function MapScreen() {
  const [liveVehicles, setLiveVehicles] = useState([])
  const [onlineVehicles, setOnlineVehicles] = useState([])
  const [pings, setPings] = useState([])
  const [runs, setRuns] = useState([])
  const [places, setPlaces] = useState([])
  const [search, setSearch] = useState('')
  const [selectedPoint, setSelectedPoint] = useState(null)
  const [placeName, setPlaceName] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selectedVehicle, setSelectedVehicle] = useState(null)
  const { user, logout } = useAuth()

  useEffect(() => {
    const unsubscribers = [
      subscribeLiveLocations(setLiveVehicles),
      subscribeOnlineVehicles(setOnlineVehicles),
      subscribeRiderPings(setPings),
      subscribeActiveShuttleRuns(setRuns),
      subscribePlaces(setPlaces),
    ]
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
  }, [])

  const myPings = useMemo(() => pings.filter((ping) => !user?.uid || ping.passengerId === user.uid), [pings, user?.uid])
  const visiblePlaces = useMemo(() => searchPlaces(places, search).slice(0, 8), [places, search])

  async function handleSuggestPlace(event) {
    event.preventDefault()
    if (!selectedPoint || !placeName.trim()) return
    setError('')
    setMessage('')
    setBusy(true)
    try {
      await suggestPlace({
        name: placeName.trim(),
        latitude: selectedPoint.latitude,
        longitude: selectedPoint.longitude,
      })
      setPlaceName('')
      setSelectedPoint(null)
      setMessage('Place suggested for admin review.')
    } catch (err) {
      setError(friendlyMessage(err, 'Could not suggest place.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="h-[100dvh] min-h-screen w-full overflow-hidden bg-canvas">
      <MapCanvas
        liveVehicles={liveVehicles}
        onlineVehicles={onlineVehicles}
        pings={myPings}
        runs={runs}
        places={visiblePlaces}
        showPlaces
        selectedPoint={selectedPoint}
        onMapClick={(point) => {
          setSelectedPoint(point)
          setMessage('')
        }}
        onVehicleClick={setSelectedVehicle}
      >
        <TopBar
          title="Campus map"
          subtitle="Tap the map to suggest a place"
          user={user}
          onLogout={logout}
          right={<AdminLink user={user} />}
        />

        <div className="absolute left-3 top-[5.2rem] z-20 w-[min(88vw,320px)] sm:left-5">
          <div className="rb-card p-3">
            <div className="flex items-center justify-between gap-2">
              <Link
                to={user?.role === 'driver' || user?.role === 'operator' ? '/driver' : '/plan'}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2 text-xs font-extrabold text-amber-700 hover:bg-amber-50"
              >
                <ArrowLeft size={15} /> Back
              </Link>
              <Pill tone="amber">{liveVehicles.length} live vehicles</Pill>
            </div>
            <div className="relative mt-2">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search UG places…"
                className="rb-input min-h-[46px] pl-9 text-sm"
              />
            </div>
            <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {visiblePlaces.length} places · tap a dot for its name
            </p>
            <div className="rb-hide-scrollbar mt-1 max-h-32 space-y-1 overflow-y-auto">
              {visiblePlaces.map((place) => (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => setSearch(place.name)}
                  className="flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2 text-left text-xs font-semibold text-slate-700 hover:bg-amber-50"
                >
                  <MapPin size={14} className="shrink-0 text-amber-600" />
                  <span className="truncate">{place.name}</span>
                </button>
              ))}
            </div>
          </div>

          {selectedVehicle && (
            <div className="rb-card mt-2 flex items-center justify-between gap-2 p-3">
              <div>
                <p className="text-xs font-extrabold text-slate-900">
                  {String(selectedVehicle.vehicleType || selectedVehicle.type || 'cab').replace(/_/g, ' ')} · {selectedVehicle.registration || selectedVehicle.id}
                </p>
                <p className="text-[10px] font-semibold text-slate-500">Live location shared</p>
              </div>
              <button type="button" onClick={() => setSelectedVehicle(null)} className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                <X size={15} />
              </button>
            </div>
          )}
        </div>

        {selectedPoint && (
          <form onSubmit={handleSuggestPlace} className="absolute bottom-[max(1rem,var(--rb-safe-bottom))] left-1/2 z-20 w-[min(92vw,380px)] -translate-x-1/2 space-y-2 rb-card p-3 !bg-white">
            <p className="text-[11px] font-bold text-slate-500">
              {selectedPoint.latitude.toFixed(5)}, {selectedPoint.longitude.toFixed(5)}
            </p>
            <input
              value={placeName}
              onChange={(event) => setPlaceName(event.target.value)}
              placeholder="Name this place"
              className="rb-input min-h-[46px]"
            />
            <button
              type="submit"
              disabled={busy || !placeName.trim()}
              className="rb-primary w-full !min-h-[46px] !text-sm"
            >
              <Send size={15} /> Suggest place
            </button>
          </form>
        )}

        {(message || error) && !selectedPoint && (
          <div className="absolute bottom-[max(1rem,var(--rb-safe-bottom))] right-3 z-20 w-[min(80vw,300px)] sm:right-5">
            <Notice kind={error ? 'error' : 'success'}>{error || message}</Notice>
          </div>
        )}
      </MapCanvas>
    </main>
  )
}
