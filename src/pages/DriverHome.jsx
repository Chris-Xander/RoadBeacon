import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { doc, onSnapshot } from 'firebase/firestore'
import {
  Banknote,
  Car,
  CheckCircle2,
  Clock,
  Crosshair,
  Navigation,
  Play,
  QrCode,
  Radio,
  Route,
} from 'lucide-react'
import { db } from '../firebase/config'
import { useAuth } from '../context/AppContext'
import { setDriverOnline } from '../services/vehicleService'
import * as rideApi from '../services/rideService'
import { subscribeOnlineVehicles } from '../services/rideService'
import { markCashBoarding, recordScan } from '../services/paymentService'
import {
  subscribeLiveLocations,
  subscribeRiderPings,
  updateDriverLocation,
  watchDeviceLocation,
} from '../services/locationService'
import { subscribePlaces } from '../services/placeService'
import {
  endShuttleRun,
  startShuttleRun,
  subscribeActiveShuttleRuns,
  subscribeRoutes,
  upsertShuttleRoute,
} from '../services/routeService'
import MapCanvas from '../components/ui/MapCanvas'
import PlacePicker from '../components/ui/PlacePicker'
import RequestPopup from '../components/ui/RequestPopup'
import {
  AdminLink,
  ChoiceTile,
  CountStepper,
  Field,
  Notice,
  RideEndedAlert,
  Pill,
  ProfileLink,
  SectionTitle,
  SettingsLink,
  Sheet,
  ToggleTile,
  Toast,
  TripStartedAlert,
  friendlyMessage,
} from '../components/ui/primitives'

const ACTIVE_STATUSES = ['requested', 'accepted', 'onboard']
const TABS = [
  { id: 'work', label: 'Work', icon: Radio },
  { id: 'routes', label: 'Routes', icon: Route },
  { id: 'tools', label: 'Tools', icon: QrCode },
]

function rideTime(value) {
  if (!value) return 0
  if (typeof value.toMillis === 'function') return value.toMillis()
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export default function DriverHome() {
  const { user, logout } = useAuth()
  const [vehicle, setVehicle] = useState(null)
  const [rides, setRides] = useState([])
  const [offers, setOffers] = useState([])
  const [liveVehicles, setLiveVehicles] = useState([])
  const [pings, setPings] = useState([])
  const [onlineVehicles, setOnlineVehicles] = useState([])
  const [focusToken, setFocusToken] = useState(0)
  const [onboardInput, setOnboardInput] = useState(0)
  const [scanToken, setScanToken] = useState('')
  const [places, setPlaces] = useState([])
  const [routes, setRoutes] = useState([])
  const [activeRuns, setActiveRuns] = useState([])
  const [routeForm, setRouteForm] = useState({ name: '', origin: null, destination: null })
  const [tab, setTab] = useState('work')
  const [dismissedRideIds, setDismissedRideIds] = useState(() => new Set())
  const [endedFeedback, setEndedFeedback] = useState(null)
  const [gpsError, setGpsError] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const offerStatusRef = useRef(new Map())
  const driverStatusRef = useRef(new Map())

  const vehicleId = user?.profile?.vehicleId || ''

  useEffect(() => {
    if (!vehicleId) return undefined
    return onSnapshot(doc(db, 'vehicles', vehicleId), (snap) => {
      setVehicle(snap.exists() ? snap.data() : null)
    })
  }, [vehicleId])

  useEffect(() => {
    if (!user?.uid) return undefined
    driverStatusRef.current = new Map()
    return rideApi.subscribeToDriverRides(user.uid, (list) => {
      setRides(list
        .filter((ride) => ACTIVE_STATUSES.includes(ride.status))
        .sort((a, b) => rideTime(b.createdAt) - rideTime(a.createdAt)))

      // Only announce a real active → terminal transition. The first snapshot
      // is history and must never replay old jobs as fresh popups.
      if (driverStatusRef.current.size) {
        list.forEach((ride) => {
          const previous = driverStatusRef.current.get(ride.id)
          if (!ACTIVE_STATUSES.includes(previous)) return
          if (!['completed', 'cancelled', 'rejected'].includes(ride.status)) return
          setEndedFeedback({
            rideId: ride.id,
            status: ride.status,
            reason: ride.cancelReason || '',
          })
        })
      }
      driverStatusRef.current = new Map(list.map((ride) => [ride.id, ride.status]))
    })
  }, [user?.uid])

  // Every eligible driver receives an offer. Winners get the ride; everyone
  // else sees a short "Ride taken" state instead of silent disappearance.
  useEffect(() => {
    if (!user?.uid) return undefined
    return rideApi.subscribeToDriverOffers(user.uid, (list) => {
      const recent = list
        .filter((offer) => ['offered', 'taken', 'accepted', 'declined'].includes(offer.status))
        .filter((offer) => Date.now() - rideTime(offer.createdAt) < 30 * 60 * 1000)
        .sort((a, b) => rideTime(b.createdAt) - rideTime(a.createdAt))

      recent.forEach((offer) => {
        const key = offer.offerId || offer.id
        const previous = offerStatusRef.current.get(key)
        if (previous === 'offered' && offer.status === 'taken') {
          setNotice('Ride taken by another driver.')
        }
        offerStatusRef.current.set(key, offer.status)
      })
      setOffers(recent)
    })
  }, [user?.uid])

  useEffect(() => {
    if (vehicle) setOnboardInput(Number(vehicle.occupiedSeats || 0))
  }, [vehicle?.occupiedSeats])

  useEffect(() => {
    const unsubscribers = [
      subscribeLiveLocations(setLiveVehicles),
      subscribeOnlineVehicles(setOnlineVehicles),
      subscribeRiderPings(setPings),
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
          setGpsError(friendlyMessage(err, 'Could not broadcast location.'))
        }
      },
      (err) => setGpsError(friendlyMessage(err, 'Location unavailable.')),
    )
  }, [vehicle?.status, vehicleId])

  const online = vehicle?.status === 'online'
  const ownLiveLocation = useMemo(
    () => liveVehicles.find((item) => String(item.vehicleId || item.id) === vehicleId),
    [liveVehicles, vehicleId],
  )
  const myRoutes = useMemo(() => routes.filter((route) => route.driverId === user?.uid), [routes, user?.uid])
  const myActiveRun = useMemo(
    () => activeRuns.find((run) => run.vehicleId === vehicleId),
    [activeRuns, vehicleId],
  )
  const capacity = Number(vehicle?.capacity || 0)
  const effectiveOnboard = Math.max(
    Number(vehicle?.occupiedSeats || 0),
    Number(vehicle?.reservedSeats || 0),
  )
  const seatLabel = vehicle?.seatsFull ? `${capacity}/${capacity} onboard` : `${effectiveOnboard}/${capacity} onboard`
  const primaryRide = rides[0] || null
  const pendingOffer = offers.find((offer) => (
    offer.status === 'offered' && !dismissedRideIds.has(offer.rideId)
  )) || null
  const recentTakenOffer = offers.find((offer) => (
    offer.status === 'taken'
    && !dismissedRideIds.has(offer.rideId)
    && Date.now() - rideTime(offer.updatedAt || offer.createdAt) < 12 * 1000
  )) || null
  const popupRide = rides.find((ride) => !dismissedRideIds.has(ride.id))
    || pendingOffer
    || recentTakenOffer
  const mapVehicles = useMemo(() => {
    const byId = new Map(onlineVehicles.map((item) => [item.id, item]))
    if (vehicle && vehicleId) byId.set(vehicleId, { ...byId.get(vehicleId), ...vehicle, id: vehicleId })
    return [...byId.values()]
  }, [onlineVehicles, vehicle, vehicleId])
  const relevantPings = useMemo(() => {
    const byRide = new Map()
    pings
      .filter((ping) => ping.vehicleId === vehicleId
        || (Array.isArray(ping.vehicleIds) && ping.vehicleIds.includes(vehicleId))
        || rides.some((ride) => ride.id === ping.rideId))
      .forEach((ping) => byRide.set(ping.rideId || ping.id || String(byRide.size), ping))

    // Keep a local rider pin while RTDB catches up after a new request.
    const localSources = [
      ...rides,
      ...offers.filter((offer) => offer.status === 'offered'),
    ]
    localSources.forEach((item) => {
      const key = item.rideId || item.id
      if (!key || byRide.has(key) || item.origin?.latitude == null) return
      const shuttle = String(item.vehicleType || '').toLowerCase() === 'shuttle' || item.minimalRequest === true
      byRide.set(key, {
        rideId: item.rideId || key,
        passengerId: item.passengerId,
        passengerName: item.passengerName || 'Rider',
        vehicleId: item.vehicleId || vehicleId,
        vehicleType: item.vehicleType,
        rideMode: item.rideMode,
        minimal: shuttle,
        origin: item.origin,
        destination: item.destination,
        localFallback: true,
      })
    })

    return [...byRide.values()]
  }, [pings, vehicleId, rides, offers])

  async function run(key, action, onSuccess) {
    setBusy(key)
    setError('')
    setNotice('')
    try {
      const result = await action()
      await onSuccess?.(result)
      return result
    } catch (err) {
      setError(friendlyMessage(err))
      return null
    } finally {
      setBusy('')
    }
  }

  function rideIdentifier(ride) {
    return ride?.rideId || ride?.id || ''
  }

  function dismissRide(id) {
    if (!id) return
    setDismissedRideIds((current) => new Set(current).add(id))
  }

  function handleAccept(ride) {
    const rideId = rideIdentifier(ride)
    return run(
      `ride:${rideId}`,
      () => rideApi.acceptRide(rideId),
      () => setNotice('Ride claimed. Head to the pickup ping.'),
    )
  }

  function handleReject(ride) {
    const rideId = rideIdentifier(ride)
    return run(
      `ride:${rideId}`,
      () => rideApi.rejectRide(rideId, 'Driver declined'),
      () => {
        dismissRide(rideId)
        setNotice('Offer declined. You are available for the next request.')
      },
    )
  }

  function handleStart(ride) {
    const rideId = rideIdentifier(ride)
    const shuttle = String(ride.vehicleType || '').toLowerCase() === 'shuttle'
    const action = shuttle && ride.pickupConfirmed !== true
      ? () => rideApi.confirmShuttlePickup(rideId)
      : () => rideApi.startRide(rideId)
    const message = shuttle && ride.pickupConfirmed !== true
      ? 'Seat counted. Start the trip when ready.'
      : 'Trip started. Your route is live.'
    return run(`ride:${rideId}`, action, () => setNotice(message))
  }

  function handleCash(ride) {
    const rideId = rideIdentifier(ride)
    return run(
      `ride:${rideId}`,
      () => markCashBoarding(rideId),
      () => setNotice('Cash payment confirmed.'),
    )
  }

  function handleComplete(ride) {
    const rideId = rideIdentifier(ride)
    return run(`ride:${rideId}`, () => rideApi.completeRide(rideId), () => setNotice('Ride completed.'))
  }

  function handleCancel(ride) {
    const rideId = rideIdentifier(ride)
    return run(
      `ride:${rideId}`,
      () => rideApi.cancelRide(rideId, 'Cancelled by driver'),
      () => {
        dismissRide(rideId)
        setNotice('Request cancelled.')
      },
    )
  }

  function handleSaveRoute(event) {
    event.preventDefault()
    return run('route', () => upsertShuttleRoute({
      name: routeForm.name.trim(),
      originPlaceId: routeForm.origin?.id,
      destinationPlaceId: routeForm.destination?.id,
    }), () => {
      setRouteForm({ name: '', origin: null, destination: null })
      setNotice('Shuttle route saved.')
    })
  }

  const rideStatus = primaryRide?.status || ''
  const ridePaid = ['paid', 'cash'].includes(primaryRide?.paymentStatus)
  const rideShuttle = String(primaryRide?.vehicleType || '').toLowerCase() === 'shuttle'

  return (
    <main className="h-[100dvh] min-h-screen w-full overflow-hidden bg-canvas">
      <MapCanvas
        liveVehicles={liveVehicles}
        onlineVehicles={mapVehicles}
        pings={relevantPings}
        runs={activeRuns}
        places={tab === 'routes' ? places : []}
        routeOrigin={primaryRide?.origin}
        routeDestination={primaryRide?.destination}
        showRoute={Boolean(primaryRide) && ['accepted', 'onboard'].includes(rideStatus)}
        showPlaces={tab === 'routes'}
        focusVehicleId={vehicleId}
        focusPingId={primaryRide?.id || ''}
        focusToken={focusToken}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 px-2 pt-[max(0.6rem,var(--rb-safe-top))] sm:px-4">
          <div className="rb-card pointer-events-auto mx-auto flex max-w-3xl items-center gap-3 px-3 py-2 !bg-white/97 sm:px-4">
            <Link to="/" className="shrink-0 rounded-xl px-1 py-1" aria-label="RoadBeacon home">
              <span className="relative inline-flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500"><span className="h-2.5 w-2.5 rounded-full bg-white" /></span>
            </Link>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-extrabold text-slate-900">Driver · UG Legon</p>
              <p className="truncate text-[11px] font-semibold text-slate-500">{vehicle?.registration || vehicle?.type || 'Your vehicle'} · {seatLabel}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Pill tone={online ? 'green' : 'neutral'}>
                <span className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                {online ? 'Online' : 'Offline'}
              </Pill>
              <SettingsLink />
              <ProfileLink />
            </div>
          </div>
        </div>

        <RequestPopup
          ride={popupRide}
          busy={Boolean(popupRide) && busy === `ride:${rideIdentifier(popupRide)}`}
          onAccept={() => handleAccept(popupRide)}
          onReject={() => handleReject(popupRide)}
          onStart={() => handleStart(popupRide)}
          onConfirmPickup={() => handleStart(popupRide)}
          onCash={() => handleCash(popupRide)}
          onComplete={() => handleComplete(popupRide)}
          onCancel={() => handleCancel(popupRide)}
          onDismiss={() => dismissRide(rideIdentifier(popupRide))}
          onLocate={() => setFocusToken((value) => value + 1)}
        />

        <TripStartedAlert rideId={primaryRide?.id} startedAt={primaryRide?.tripStartedAt} title="Trip started" />
        <RideEndedAlert
          rideId={endedFeedback?.rideId}
          status={endedFeedback?.status}
          reason={endedFeedback?.reason}
          audience="driver"
          onClose={() => setEndedFeedback(null)}
        />

        <div className="pointer-events-none absolute bottom-[min(62dvh,570px)] left-1/2 z-30 w-[min(92vw,380px)] -translate-x-1/2">
          <div className="pointer-events-auto flex justify-center">
            <Toast
              message={error || notice}
              kind={error ? 'error' : undefined}
              onDismiss={() => {
                setError('')
                setNotice('')
              }}
            />
          </div>
        </div>

        <div className="absolute inset-x-0 bottom-0 z-20 px-2 pb-2 sm:px-4 sm:pb-4">
          <Sheet
            title="Driver controls"
            action={<Pill tone="amber">{vehicle?.type?.replace('_', ' ') || 'cab'}</Pill>}
            draggable
            collapsedHeight="30dvh"
            expandedHeight="80dvh"
          >
            <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
              {TABS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  aria-pressed={tab === id}
                  className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-extrabold transition ${
                    tab === id ? 'bg-white text-amber-700 shadow-sm' : 'text-slate-500'
                  }`}
                >
                  <Icon size={16} /> {label}
                </button>
              ))}
            </div>

            {tab === 'work' && (
              <div className="space-y-2.5 pb-2">
                <ToggleTile
                  checked={online}
                  busy={busy === 'status'}
                  disabled={!vehicle}
                  icon={Car}
                  title={online ? (ownLiveLocation ? 'You are live on the map' : 'Online — waiting for GPS') : 'Go online to get rides'}
                  subtitle={online ? (ownLiveLocation ? 'Your real GPS is visible to riders' : 'Allow location access to appear on the map') : 'Riders cannot see you yet'}
                  onChange={(next) => run('status', () => setDriverOnline({ vehicleId, online: next }), () => setNotice(next ? 'You are online.' : 'You are offline.'))}
                />

                {primaryRide ? (
                  <div className="rounded-2xl border border-amber-100 bg-amber-50/60 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-black text-slate-900">
                          {primaryRide.passengerName || 'Rider'} · {primaryRide.rideTypeLabel || (rideShuttle ? 'Shuttle' : 'Ride')}
                        </p>
                        <p className="truncate text-[11px] font-semibold text-slate-600">
                          {primaryRide.originName || primaryRide.origin?.name} → {primaryRide.destinationName || primaryRide.destination?.name}
                        </p>
                      </div>
                      <Pill tone={rideStatus === 'onboard' ? 'green' : 'amber'}>{rideStatus}</Pill>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {rideStatus === 'requested' && primaryRide.rideMode === 'solo' && (
                        <>
                          <button type="button" disabled={busy} onClick={() => handleAccept(primaryRide)} className="rb-primary !min-h-[42px] !text-xs"><CheckCircle2 size={14} /> Accept</button>
                          <button type="button" disabled={busy} onClick={() => handleReject(primaryRide)} className="rb-secondary !min-h-[42px] !text-xs !text-red-600">Reject</button>
                        </>
                      )}
                      {rideShuttle && rideStatus !== 'onboard' && primaryRide.pickupConfirmed !== true && (
                        <button type="button" disabled={busy} onClick={() => handleStart(primaryRide)} className="rb-primary col-span-2 !min-h-[42px] !text-xs"><CheckCircle2 size={14} /> I'm in — count seat</button>
                      )}
                      {rideStatus !== 'onboard' && (!rideShuttle || primaryRide.pickupConfirmed === true) && (
                        <button type="button" disabled={busy} onClick={() => handleStart(primaryRide)} className="rb-primary col-span-2 !min-h-[42px] !text-xs"><Play size={14} /> Start trip</button>
                      )}
                      {rideStatus === 'onboard' && !ridePaid && (
                        <button type="button" disabled={busy} onClick={() => handleCash(primaryRide)} className="rb-secondary !min-h-[42px] !text-xs"><Banknote size={14} /> Confirm cash</button>
                      )}
                      {rideStatus === 'onboard' && (
                        <button type="button" disabled={busy || !ridePaid} onClick={() => handleComplete(primaryRide)} className="rb-primary !min-h-[42px] !text-xs"><CheckCircle2 size={14} /> Complete</button>
                      )}
                      {['requested', 'accepted'].includes(rideStatus) && (
                        <button type="button" disabled={busy} onClick={() => handleCancel(primaryRide)} className="rb-secondary col-span-2 !min-h-[40px] !text-[11px] !text-red-600">Cancel request</button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-[11px] font-bold text-slate-500">
                    No active ride. Stay online to receive the next request.
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-100 bg-red-50/70 px-3 py-2">
                  <p className="text-[11px] font-bold text-red-800">
                    {relevantPings.length
                      ? `${relevantPings.length} rider ping${relevantPings.length === 1 ? '' : 's'} on the map`
                      : 'Rider pings appear here as small map markers'}
                  </p>
                  {relevantPings.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setFocusToken((value) => value + 1)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-2.5 text-[10px] font-extrabold text-red-700"
                    >
                      <Crosshair size={13} /> Locate
                    </button>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-3">
                  <SectionTitle
                    title="Seats & onboard count"
                    subtitle={vehicle?.seatsFull ? 'Marked as full — no new requests' : `${effectiveOnboard}/${capacity} counted`}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <CountStepper value={onboardInput} onChange={setOnboardInput} max={capacity || 100} label="Onboard" />
                    <button
                      type="button"
                      disabled={busy === 'onboard'}
                      onClick={() => run('onboard', () => rideApi.setOnboardCount({ vehicleId, onboardSeats: Number(onboardInput) }), () => setNotice('Onboard count saved.'))}
                      className="rb-secondary !min-h-[44px] !px-4 !text-xs"
                    >
                      Save count
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={busy === 'full'}
                    onClick={() => run('full', () => rideApi.setSeatsFull({ vehicleId, seatsFull: vehicle?.seatsFull !== true }), () => setNotice('Seats full status updated.'))}
                    className={`mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border-2 text-xs font-extrabold transition ${
                      vehicle?.seatsFull ? 'border-amber-400 bg-amber-50 text-amber-800' : 'border-slate-100 bg-white text-slate-600'
                    }`}
                  >
                    <CheckCircle2 size={16} /> {vehicle?.seatsFull ? 'Seats are full — tap to reopen' : 'Mark seats full'}
                  </button>
                </div>

                {rides.length > 1 && (
                  <div>
                    <SectionTitle title="Other active rides" subtitle={`${rides.length} in progress`} />
                    <div className="space-y-2">
                      {rides.filter((ride) => ride.id !== primaryRide?.id).map((ride) => (
                        <div key={ride.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-extrabold text-slate-900">{ride.passengerName || 'Rider'} · {ride.destinationName || ride.destination?.name}</p>
                            <p className="text-[10px] font-semibold capitalize text-slate-500">{ride.rideMode} · {ride.status}</p>
                          </div>
                          <button type="button" onClick={() => handleStart(ride)} className="rb-secondary !min-h-[38px] !px-3 !text-xs">Start</button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {gpsError && <Notice kind="error">GPS: {gpsError}</Notice>}
                {!vehicle && <Notice>Assign a vehicle to this driver account to go online.</Notice>}
              </div>
            )}

            {tab === 'routes' && (
              <div className="space-y-3 pb-2">
                {myActiveRun && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                    <div>
                      <p className="text-sm font-extrabold text-emerald-900">Run active → {myActiveRun.destinationMarker?.name || 'destination'}</p>
                      <p className="text-[11px] font-semibold text-emerald-700">Riders can see your bus marker.</p>
                    </div>
                    <button
                      type="button"
                      disabled={busy === 'end'}
                      onClick={() => run('end', () => endShuttleRun(myActiveRun.runId || myActiveRun.id), () => setNotice('Shuttle run ended.'))}
                      className="rb-secondary !min-h-[42px] !px-3 !text-xs"
                    >
                      End run
                    </button>
                  </div>
                )}

                <form onSubmit={handleSaveRoute} className="rounded-2xl border border-slate-200 bg-white p-3">
                  <SectionTitle title="New shuttle route" subtitle="Choose origin and destination from campus places." />
                  <Field label="Route name" value={routeForm.name} onChange={(event) => setRouteForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="e.g. Commonwealth → Gate" />
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <PlacePicker
                      label="Origin"
                      compact
                      tone="green"
                      value={routeForm.origin}
                      places={places}
                      onChange={(origin) => setRouteForm((prev) => ({ ...prev, origin }))}
                    />
                    <PlacePicker
                      label="Destination"
                      compact
                      value={routeForm.destination}
                      places={places}
                      onChange={(destination) => setRouteForm((prev) => ({ ...prev, destination }))}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy === 'route' || !routeForm.name.trim() || !routeForm.origin || !routeForm.destination}
                    className="rb-secondary mt-3 w-full !text-xs"
                  >
                    {busy === 'route' ? 'Saving…' : 'Save shuttle route'}
                  </button>
                </form>

                {myRoutes.length === 0 ? (
                  <p className="rounded-xl bg-slate-50 p-3 text-xs font-semibold text-slate-500">No routes saved yet.</p>
                ) : (
                  <div className="space-y-2">
                    {myRoutes.map((route) => {
                      const isActive = myActiveRun?.routeId === route.id
                      return (
                        <div key={route.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-extrabold text-slate-900">{route.name}</p>
                            <p className="truncate text-[10px] font-semibold text-slate-500">To {route.destination?.name || 'campus'}</p>
                          </div>
                          <button
                            type="button"
                            disabled={busy === (isActive ? 'end' : 'start') || (!isActive && !online)}
                            onClick={() => run(
                              isActive ? 'end' : 'start',
                              () => isActive ? endShuttleRun(myActiveRun.runId || myActiveRun.id) : startShuttleRun({ vehicleId, routeId: route.id }),
                              () => setNotice(isActive ? 'Run ended.' : 'Shuttle run started.'),
                            )}
                            className={isActive ? 'rb-secondary !min-h-[40px] !px-3 !text-xs' : 'rb-primary !min-h-[40px] !px-3 !text-xs'}
                          >
                            {isActive ? 'End run' : 'Start run'}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {tab === 'tools' && (
              <div className="space-y-3 pb-2">
                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    run('scan', () => recordScan(scanToken.trim()), () => {
                      setScanToken('')
                      setNotice('Boarding token accepted.')
                    })
                  }}
                  className="rounded-2xl border border-slate-200 bg-white p-3"
                >
                  <SectionTitle title="Scan boarding token" subtitle="QR is optional — the rider's Pay button works too." />
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      value={scanToken}
                      onChange={(event) => setScanToken(event.target.value)}
                      placeholder="Paste or scan token"
                      className="rb-input"
                    />
                    <button type="submit" disabled={busy === 'scan' || !scanToken.trim()} className="rb-primary shrink-0 !min-h-[46px] !text-sm">
                      {busy === 'scan' ? 'Checking…' : 'Board'}
                    </button>
                  </div>
                </form>

                <div className="grid gap-2 sm:grid-cols-2">
                  <ChoiceTile
                    compact
                    icon={Navigation}
                    title="Open full map"
                    subtitle="Places, vehicles and pings"
                    onClick={() => { window.location.hash = '#/map' }}
                  />
                  <ChoiceTile
                    compact
                    icon={Clock}
                    title="GPS status"
                    subtitle={gpsError || (online ? 'Broadcasting every 3s' : 'Off while you are offline')}
                    onClick={() => setTab('work')}
                  />
                </div>

                <div className="rounded-xl bg-slate-50 p-3 text-[11px] font-semibold text-slate-500">
                  Payout settings now live under <Link to="/settings" className="font-extrabold text-amber-700">Settings</Link>, away from the map.
                </div>
                <AdminLink user={user} className="w-full !justify-center" />
              </div>
            )}
          </Sheet>
        </div>
      </MapCanvas>
    </main>
  )
}
