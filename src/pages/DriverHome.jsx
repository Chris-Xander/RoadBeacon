import { useEffect, useState } from 'react'
import { doc, onSnapshot } from 'firebase/firestore'
import { db } from '../firebase/config'
import { useAuth } from '../context/AppContext'
import { setDriverOnline } from '../services/vehicleService'
import {
  acceptRide,
  boardRider,
  cancelRide,
  completeRide,
  setOnboardCount,
  setSeatsFull,
  subscribeToDriverRides,
} from '../services/rideService'
import { createDriverSubaccount, markCashBoarding, recordScan } from '../services/paymentService'
import { updateDriverLocation, watchDeviceLocation } from '../services/locationService'
import { subscribePlaces } from '../services/placeService'
import {
  endShuttleRun,
  startShuttleRun,
  subscribeActiveShuttleRuns,
  subscribeRoutes,
  upsertShuttleRoute,
} from '../services/routeService'

const ACTIVE_STATUSES = ['requested', 'accepted', 'onboard']

export default function DriverHome() {
  const { user, logout } = useAuth()
  const [vehicle, setVehicle] = useState(null)
  const [rides, setRides] = useState([])
  const [onboardInput, setOnboardInput] = useState(0)
  const [scanToken, setScanToken] = useState('')
  const [payout, setPayout] = useState({ businessName: '', bankCode: '', accountNumber: '', accountName: '' })
  const [places, setPlaces] = useState([])
  const [routes, setRoutes] = useState([])
  const [activeRuns, setActiveRuns] = useState([])
  const [routeForm, setRouteForm] = useState({ name: '', originPlaceId: '', destinationPlaceId: '' })
  const [gpsError, setGpsError] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const vehicleId = user?.profile?.vehicleId

  useEffect(() => {
    if (!vehicleId) return undefined
    return onSnapshot(doc(db, 'vehicles', vehicleId), (snap) => {
      setVehicle(snap.exists() ? snap.data() : null)
    })
  }, [vehicleId])

  useEffect(() => {
    if (!user?.uid) return undefined
    return subscribeToDriverRides(user.uid, (list) => {
      setRides(list.filter((ride) => ACTIVE_STATUSES.includes(ride.status)))
    })
  }, [user?.uid])

  useEffect(() => {
    if (vehicle) setOnboardInput(Number(vehicle.occupiedSeats || 0))
  }, [vehicle?.occupiedSeats])

  useEffect(() => {
    const unsubscribers = [
      subscribePlaces(setPlaces),
      subscribeRoutes(setRoutes),
      subscribeActiveShuttleRuns(setActiveRuns),
    ]
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
  }, [])

  useEffect(() => {
    if (vehicle?.status !== 'online' || !vehicleId) return undefined
    let lastSent = 0
    return watchDeviceLocation(
      async (position) => {
        const current = Date.now()
        if (current - lastSent < 3000) return
        lastSent = current
        try {
          await updateDriverLocation({ vehicleId, ...position })
        } catch (err) {
          setGpsError(err.message || 'Could not broadcast location.')
        }
      },
      (err) => setGpsError(err.message || 'Location unavailable.'),
    )
  }, [vehicle?.status, vehicleId])

  async function run(action, key, payload) {
    setBusy(key)
    setError('')
    try {
      await action(payload)
    } catch (err) {
      setError(err.message || 'Action failed.')
    } finally {
      setBusy('')
    }
  }

  const online = vehicle?.status === 'online'
  const myRoutes = routes.filter((route) => route.driverId === user?.uid)
  const myActiveRun = activeRuns.find((run) => run.vehicleId === vehicleId)
  const capacity = Number(vehicle?.capacity || 0)
  const effectiveOnboard = Math.max(
    Number(vehicle?.occupiedSeats || 0),
    Number(vehicle?.reservedSeats || 0),
  )
  const seatLabel = vehicle?.seatsFull
    ? `${capacity}/${capacity} onboard`
    : `${effectiveOnboard}/${capacity} onboard`

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
        <div className="font-bold text-beacon-800">RoadBeacon · Driver</div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-slate-500">{user?.displayName || user?.email}</span>
          <button onClick={logout} className="text-sm font-semibold text-slate-600 hover:text-slate-900">Sign out</button>
        </div>
      </header>

      <section className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="text-3xl font-bold text-slate-900">Your vehicle</h1>

        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
          {vehicle ? (
            <>
              <div className="flex items-center justify-between">
                <span className={`rounded-full px-3 py-1 text-sm font-semibold ${online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                  {seatLabel}
                </span>
                <span className="text-sm font-semibold capitalize">{vehicle.type.replace('_', ' ')} · {vehicle.registration}</span>
              </div>

              <button
                onClick={() => run(setDriverOnline, 'status', { vehicleId, online: !online })}
                disabled={busy === 'status'}
                className={`mt-6 w-full rounded-lg py-3 font-semibold text-white disabled:opacity-60 ${online ? 'bg-slate-700 hover:bg-slate-800' : 'bg-beacon-700 hover:bg-beacon-800'}`}
              >
                {busy === 'status' ? 'Updating…' : online ? 'Go offline' : 'Go online'}
              </button>

              <div className="mt-6 grid gap-4 border-t border-slate-100 pt-6 sm:grid-cols-2">
                <label className="flex items-center gap-3 text-sm font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={vehicle.seatsFull === true}
                    onChange={(e) => run(setSeatsFull, 'full', { vehicleId, seatsFull: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  Seats full
                </label>

                <div className="flex items-end gap-2">
                  <label className="text-sm font-medium text-slate-700">
                    Onboard count
                    <input
                      type="number"
                      min={0}
                      max={capacity}
                      value={onboardInput}
                      onChange={(e) => setOnboardInput(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                  <button
                    onClick={() => run(setOnboardCount, 'onboard', { vehicleId, onboardSeats: Number(onboardInput) })}
                    disabled={busy === 'onboard'}
                    className="mb-0 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Save
                  </button>
                </div>
              </div>
            </>
          ) : (
            <p className="text-slate-500">No vehicle found for this account.</p>
          )}
        </div>

        {vehicle?.type === 'shuttle' && (
          <div className="mt-10 rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="font-semibold text-slate-900">Shuttle routes</h2>
            <p className="mt-1 text-sm text-slate-500">Routes are driver-defined. Riders see the destination bus marker on the map.</p>

            {myActiveRun && (
              <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
                Active run to {myActiveRun.destinationMarker?.name || 'destination'}
              </p>
            )}

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-medium text-slate-600">
                Route name
                <input
                  value={routeForm.name}
                  onChange={(e) => setRouteForm((prev) => ({ ...prev, name: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Origin
                <select
                  value={routeForm.originPlaceId}
                  onChange={(e) => setRouteForm((prev) => ({ ...prev, originPlaceId: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select place</option>
                  {places.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium text-slate-600">
                Destination
                <select
                  value={routeForm.destinationPlaceId}
                  onChange={(e) => setRouteForm((prev) => ({ ...prev, destinationPlaceId: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select place</option>
                  {places.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
                </select>
              </label>
            </div>
            <button
              onClick={() => run(upsertShuttleRoute, 'route', routeForm)}
              disabled={busy === 'route' || !routeForm.name || !routeForm.originPlaceId || !routeForm.destinationPlaceId}
              className="mt-3 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {busy === 'route' ? 'Saving…' : 'Save route'}
            </button>

            <div className="mt-4 space-y-2">
              {myRoutes.length === 0 && <p className="text-sm text-slate-500">No routes saved yet.</p>}
              {myRoutes.map((route) => (
                <div key={route.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-3 text-sm">
                  <span className="font-medium text-slate-800">{route.name} · to {route.destination?.name}</span>
                  {myActiveRun?.routeId === route.id ? (
                    <button
                      onClick={() => run(endShuttleRun, 'end', myActiveRun.runId)}
                      disabled={busy === 'end'}
                      className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      End run
                    </button>
                  ) : (
                    <button
                      onClick={() => run(startShuttleRun, 'start', { vehicleId, routeId: route.id })}
                      disabled={busy === 'start' || !online}
                      className="rounded-lg bg-beacon-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                    >
                      Start run
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-10 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="font-semibold text-slate-900">Payout account</h2>
          {user?.profile?.paystackSubaccountCode ? (
            <p className="mt-2 text-sm text-emerald-700">
              Registered: {user.profile.paystackSubaccountCode}
              {user.profile.subaccountVerified ? ' · verified' : ' · awaiting verification'}
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-slate-500">Paystack handles KYC. Do not upload Ghana Card images or selfies to Firebase.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {Object.entries(payout).map(([field, value]) => (
                  <label key={field} className="text-xs font-medium capitalize text-slate-600">
                    {field.replace(/([A-Z])/g, ' $1')}
                    <input
                      value={value}
                      onChange={(e) => setPayout((prev) => ({ ...prev, [field]: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                ))}
              </div>
              <button
                onClick={() => run(createDriverSubaccount, 'payout', payout)}
                disabled={busy === 'payout'}
                className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {busy === 'payout' ? 'Registering…' : 'Register payout account'}
              </button>
            </>
          )}
        </div>

        <div className="mt-10 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="font-semibold text-slate-900">Scan boarding token</h2>
          <p className="mt-1 text-sm text-slate-500">QR is optional — the in-app Pay button always works.</p>
          <div className="mt-3 flex gap-2">
            <input
              value={scanToken}
              onChange={(e) => setScanToken(e.target.value)}
              placeholder="Paste or scan token"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              onClick={() => run(recordScan, 'scan', scanToken.trim())}
              disabled={busy === 'scan' || !scanToken.trim()}
              className="rounded-lg bg-beacon-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy === 'scan' ? 'Checking…' : 'Board'}
            </button>
          </div>
        </div>

        <div className="mt-10">
          <h2 className="text-xl font-bold text-slate-900">Ride requests</h2>
          <div className="mt-4 space-y-3">
            {rides.length === 0 && <p className="text-sm text-slate-500">No active rides.</p>}
            {rides.map((ride) => (
              <div key={ride.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">{ride.originName || ride.origin?.name} → {ride.destinationName || ride.destination?.name}</p>
                    <p className="text-sm text-slate-500 capitalize">
                      {ride.rideMode} · {ride.requestedSeats} seat(s) · {ride.status} · payment: {ride.paymentStatus || 'unpaid'}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {ride.status === 'requested' && (
                      <>
                        <button onClick={() => run(acceptRide, ride.id, ride.id)} disabled={busy === ride.id} className="rounded-lg bg-beacon-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">Accept</button>
                        <button onClick={() => run(cancelRide, ride.id, ride.id)} disabled={busy === ride.id} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700">Cancel</button>
                      </>
                    )}
                    {ride.status === 'accepted' && (
                      <>
                        {ride.paymentStatus === 'paid' && (
                          <button onClick={() => run(boardRider, ride.id, ride.id)} disabled={busy === ride.id} className="rounded-lg bg-beacon-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">Board</button>
                        )}
                        {!['paid', 'cash'].includes(ride.paymentStatus) && (
                          <button onClick={() => run(markCashBoarding, ride.id, ride.id)} disabled={busy === ride.id} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">Cash boarding</button>
                        )}
                        <button onClick={() => run(completeRide, ride.id, ride.id)} disabled={busy === ride.id} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700">Complete</button>
                      </>
                    )}
                    {ride.status === 'onboard' && (
                      <button onClick={() => run(completeRide, ride.id, ride.id)} disabled={busy === ride.id} className="rounded-lg bg-beacon-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">Complete</button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {gpsError && <p className="mt-6 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">GPS: {gpsError}</p>}
        {error && <p className="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </section>
    </main>
  )
}
