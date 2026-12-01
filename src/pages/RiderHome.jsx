import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import QRCode from 'qrcode'
import {
  ArrowLeft,
  Banknote,
  CheckCircle2,
  CreditCard,
  Crosshair,
  Info,
  MapPin,
  Navigation,
  QrCode,
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '../context/AppContext'
import {
  cancelRide,
  completeRide,
  requestRide,
  startRide,
  subscribeOnlineVehicles,
  subscribeToMyRideSummaries,
  subscribeToTracking,
  updateRidePickup,
} from '../services/rideService'
import {
  createBoardingToken,
  getRideQuote,
  initiatePayment,
  requestRefund,
} from '../services/paymentService'
import { subscribeLiveLocations, subscribeRiderPings } from '../services/locationService'
import { subscribePlaces } from '../services/placeService'
import { pesewasToGhs } from '../utils'
import { DEFAULT_DESTINATION, DEFAULT_ORIGIN, RIDE_OPTIONS, findRideOption } from '../config/rides'
import MapCanvas from '../components/ui/MapCanvas'
import PlacePicker from '../components/ui/PlacePicker'
import {
  AdminLink,
  ChoiceTile,
  DriverCard,
  ProfileLink,
  RideEndedAlert,
  SectionTitle,
  SettingsLink,
  Sheet,
  StatusPill,
  Toast,
  TripStartedAlert,
  friendlyMessage,
} from '../components/ui/primitives'

const ACTIVE_STATUSES = ['requested', 'accepted', 'onboard']

function readSavedPoint(key = 'rb-destination') {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!Number.isFinite(Number(parsed.latitude)) || !Number.isFinite(Number(parsed.longitude))) return null
    return parsed
  } catch {
    return null
  }
}

export default function RiderHome() {
  const { user, logout } = useAuth()
  const [searchParams] = useSearchParams()
  const requestedType = searchParams.get('ride')
  const [vehicles, setVehicles] = useState([])
  const [category, setCategory] = useState(findRideOption(requestedType).id)
  const [route, setRoute] = useState(() => ({
    origin: readSavedPoint('rb-origin') || DEFAULT_ORIGIN,
    destination: readSavedPoint() || DEFAULT_DESTINATION,
  }))
  const [editingPlace, setEditingPlace] = useState(null)
  const [places, setPlaces] = useState([])
  const [liveVehicles, setLiveVehicles] = useState([])
  const [pings, setPings] = useState([])
  const [rideId, setRideId] = useState('')
  const [tracking, setTracking] = useState(null)
  const [endedFeedback, setEndedFeedback] = useState(null)
  const [quote, setQuote] = useState(null)
  const [payUrl, setPayUrl] = useState('')
  const [qrImage, setQrImage] = useState('')
  const [refundReason, setRefundReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [placeOpen, setPlaceOpen] = useState(false)
  const [pickupEditorOpen, setPickupEditorOpen] = useState(false)
  const [showRequesting, setShowRequesting] = useState(false)
  const [focusToken, setFocusToken] = useState(0)
  const [sheetKey, setSheetKey] = useState(0)
  const requestTimer = useRef(null)
  const clearRideRef = useRef(null)
  const dismissedRideIds = useRef(new Set())

  const selectedCategory = findRideOption(category)
  const myPings = useMemo(() => {
    const live = pings.filter((ping) => !user?.uid || ping.passengerId === user.uid)
    if (!rideId || live.length) return live

    // Keep a local fallback so a reload or slow RTDB subscription still shows
    // the rider's own pickup marker.
    const origin = tracking?.origin || route.origin
    if (origin?.latitude == null) return []
    return [{
      rideId,
      passengerId: user?.uid,
      passengerName: user?.displayName || 'You',
      minimal: tracking?.vehicleType === 'shuttle',
      origin,
      destination: tracking?.destination || route.destination,
    }]
  }, [pings, user?.uid, user?.displayName, rideId, tracking, route.origin, route.destination])
  useEffect(() => {
    const unsubscribers = [
      subscribePlaces(setPlaces),
      subscribeLiveLocations(setLiveVehicles),
      subscribeOnlineVehicles(setVehicles),
      subscribeRiderPings(setPings),
    ]
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
  }, [])

  useEffect(() => {
    if (requestedType) setCategory(findRideOption(requestedType).id)
  }, [requestedType])

  // Riders cannot read raw rides, so restore an active ride from the safe mirror.
  useEffect(() => {
    if (!user?.uid) return undefined
    return subscribeToMyRideSummaries(user.uid, (summary) => {
      if (!summary) return
      const summaryId = summary.rideId || summary.trackingId || ''
      if (dismissedRideIds.current.has(summaryId)) return
      setTracking(summary)
      setRideId(summaryId)
    })
  }, [user?.uid])

  // The active-ride mirror intentionally stops publishing terminal rides. This
  // direct subscription catches the one transition to completed/cancelled.
  useEffect(() => {
    if (!rideId) return undefined
    return subscribeToTracking(rideId, (snapshot) => {
      if (!snapshot) return
      setTracking(snapshot)
      if (!['completed', 'cancelled', 'rejected'].includes(snapshot.status)) return

      dismissedRideIds.current.add(rideId)
      setEndedFeedback({
        rideId,
        status: snapshot.status,
        reason: snapshot.cancelReason || '',
      })
      // Ended rides belong in profile history only. Clearing here keeps the
      // terminal state out of the sheet; the dialog above is the sole feedback.
      clearRideRef.current?.(rideId)
    })
  }, [rideId])

  useEffect(() => {
    setQuote(null)
    setPayUrl('')
    setQrImage('')
    const status = tracking?.status
    if (!rideId || !ACTIVE_STATUSES.includes(status) || ['paid', 'cash'].includes(tracking?.paymentStatus)) {
      return undefined
    }

    let cancelled = false
    getRideQuote(rideId)
      .then((result) => { if (!cancelled) setQuote(result) })
      .catch(() => { /* Quote will refresh when the ride or payment status changes. */ })
    return () => { cancelled = true }
  }, [rideId, tracking?.status, tracking?.paymentStatus])

  useEffect(() => () => window.clearTimeout(requestTimer.current), [])

  async function run(action, onSuccess) {
    setBusy(true)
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
      setBusy(false)
    }
  }

  function handleRequest() {
    window.clearTimeout(requestTimer.current)
    setShowRequesting(true)
    requestTimer.current = window.setTimeout(() => setShowRequesting(false), 1400)

    run(
      () => requestRide({
        rideType: selectedCategory.id,
        rideMode: selectedCategory.mode,
        requestedSeats: 1,
        origin: route.origin,
        destination: route.destination,
      }),
      (result) => {
        setRideId(result.rideId)
        setTracking({ status: 'requested', origin: route.origin, destination: route.destination })
        setPlaceOpen(false)
        setPickupEditorOpen(false)
        setNotice('Request sent to nearby online drivers.')
      },
    )
  }

  function handleMapClick(point) {
    if (!editingPlace) return
    const name = editingPlace === 'origin' ? 'Pinned pickup' : 'Pinned destination'
    setRoute((current) => ({
      ...current,
      [editingPlace]: { id: `pin_${editingPlace}`, name, ...point },
    }))
    setEditingPlace(null)
    setNotice(`${name} saved from the map.`)
  }

  function clearRide(idToClear = rideId) {
    window.clearTimeout(requestTimer.current)
    setShowRequesting(false)
    const finishedId = idToClear || tracking?.rideId || tracking?.trackingId || ''
    if (finishedId) {
      // A dismissed ride is never allowed back into the active sheet. New
      // requests must not clear this set.
      dismissedRideIds.current.add(finishedId)
    }
    setRideId('')
    setTracking(null)
    setQuote(null)
    setPayUrl('')
    setQrImage('')
    setPickupEditorOpen(false)
    setSheetKey((value) => value + 1)
  }

  clearRideRef.current = clearRide

  const status = tracking?.status || ''
  const phase = showRequesting || status === 'requested'
    ? 'requesting'
    : status === 'accepted'
      ? 'found'
      : status === 'onboard'
        ? 'trip'
        : status === 'completed'
          ? 'completed'
          : status === 'cancelled' || status === 'rejected'
            ? 'cancelled'
            : 'idle'

  const paid = ['paid', 'cash'].includes(tracking?.paymentStatus)
  const canCancel = ['requested', 'accepted'].includes(status)
  const activeVehicleId = tracking?.vehicleId || ''
  const activeVehicle = liveVehicles.find((item) => String(item.vehicleId || item.id) === activeVehicleId)
    || vehicles.find((item) => item.id === activeVehicleId)
  const pickupPoint = tracking?.origin || route.origin
  const destinationPoint = tracking?.destination || route.destination
  const distanceAway = activeVehicle ? distanceMeters(activeVehicle, pickupPoint) : null

  const phaseTitle = {
    requesting: status === 'requested' && !showRequesting ? 'Waiting for a driver' : 'Requesting your ride',
    found: 'Found a driver',
    trip: 'Heading to destination',
    completed: 'Ride complete',
    cancelled: 'Request ended',
    idle: 'Pick your ride',
  }[phase]

  return (
    <main className="h-[100dvh] min-h-screen w-full overflow-hidden bg-canvas">
      <MapCanvas
        liveVehicles={liveVehicles}
        onlineVehicles={vehicles}
        pings={myPings}
        places={editingPlace ? places : []}
        routeOrigin={ACTIVE_STATUSES.includes(status) ? pickupPoint : null}
        routeDestination={ACTIVE_STATUSES.includes(status) ? destinationPoint : null}
        showRoute={ACTIVE_STATUSES.includes(status) && Boolean(rideId)}
        selectedPoint={null}
        onMapClick={handleMapClick}
        focusVehicleId={rideId ? activeVehicleId : ''}
        focusPingId={rideId}
        focusToken={focusToken}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 px-2 pt-[max(0.6rem,var(--rb-safe-top))] sm:px-4">
          <div className="pointer-events-auto inline-flex items-center">
            <Link
              to="/plan"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-amber-100 bg-white text-amber-600 shadow-card transition hover:border-amber-300 hover:bg-amber-50"
              aria-label="Back to ride planner"
            >
              <ArrowLeft size={20} />
            </Link>
          </div>
        </div>

        <div className="pointer-events-none absolute left-1/2 top-[8.6rem] z-30 w-[min(92vw,420px)] -translate-x-1/2">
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

        {editingPlace && (
          <div className="absolute left-1/2 top-[12.8rem] z-20 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-amber-200 bg-white px-4 py-2 text-xs font-bold text-amber-800 shadow-float">
            <MapPin size={14} /> Tap the map to set {editingPlace}
          </div>
        )}

        {placeOpen && !rideId && (
          <div className="absolute left-1/2 top-[8.6rem] z-20 w-[min(92vw,420px)] -translate-x-1/2">
            <div className="rb-card grid gap-2 p-2.5 !bg-white/98 sm:grid-cols-2">
              <PlacePicker
                label="Pickup"
                tone="green"
                compact
                value={route.origin}
                places={places}
                onChange={(point) => setRoute((current) => ({ ...current, origin: point }))}
                allowPin
                onPickOnMap={() => setEditingPlace('origin')}
              />
              <PlacePicker
                label="Destination"
                compact
                value={route.destination}
                places={places}
                onChange={(point) => setRoute((current) => ({ ...current, destination: point }))}
                allowPin
                onPickOnMap={() => setEditingPlace('destination')}
              />
            </div>
          </div>
        )}

        {pickupEditorOpen && rideId && (
          <div className="absolute left-1/2 top-[8.6rem] z-20 w-[min(92vw,420px)] -translate-x-1/2">
            <div className="rb-card space-y-2 p-2.5 !bg-white/98">
              <PlacePicker
                label="Adjust pickup"
                tone="green"
                compact
                value={pickupPoint}
                places={places}
                onChange={(point) => setRoute((current) => ({ ...current, origin: point }))}
                allowPin
                onPickOnMap={() => setEditingPlace('origin')}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => run(
                    () => updateRidePickup(rideId, route.origin),
                    () => {
                      setPickupEditorOpen(false)
                      setNotice('Pickup point updated for your driver.')
                    },
                  )}
                  disabled={busy}
                  className="rb-primary !min-h-[42px] flex-1 !text-xs"
                >
                  Save pickup
                </button>
                <button type="button" onClick={() => setPickupEditorOpen(false)} className="rb-secondary !min-h-[42px] !px-3 !text-xs">
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        <TripStartedAlert
          rideId={rideId}
          startedAt={tracking?.tripStartedAt}
          title="Trip started"
        >
          {tracking?.destinationName || route.destination.name}
        </TripStartedAlert>

        <RideEndedAlert
          rideId={endedFeedback?.rideId}
          status={endedFeedback?.status}
          reason={endedFeedback?.reason}
          onClose={() => setEndedFeedback(null)}
        />

        <div className="absolute inset-x-0 bottom-0 z-20 px-2 pb-2 sm:px-4 sm:pb-4">
          <Sheet
            key={sheetKey}
            title={rideId ? 'Your ride' : 'Pick your ride'}
            draggable
            collapsedHeight="27dvh"
            expandedHeight="80dvh"
            action={
              <div className="flex shrink-0 items-center gap-1.5">
                <span className={`hidden text-[10px] font-extrabold sm:inline ${rideId && paid ? 'text-emerald-700' : rideId ? 'text-amber-700' : 'text-slate-500'}`}>
                  {rideId ? (paid ? 'Payment confirmed' : 'Pull up for fare') : '1 seat per ride'}
                </span>
                {rideId && ACTIVE_STATUSES.includes(status) && (
                  <button
                    type="button"
                    onClick={() => setFocusToken((value) => value + 1)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[10px] font-extrabold text-slate-700 transition hover:border-amber-300 hover:bg-amber-50"
                    aria-label="Recenter map on your ride"
                  >
                    <Crosshair size={13} className="text-amber-600" /> Center
                  </button>
                )}
                <ProfileLink />
                <SettingsLink />
              </div>
            }
          >
            {rideId ? (
              <div className="space-y-2.5 pb-2">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-100 bg-amber-50/70 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black text-slate-900">{phaseTitle}</p>
                    <p className="truncate text-[11px] font-semibold text-slate-600">
                      {tracking?.originName || route.origin.name} → {tracking?.destinationName || route.destination.name}
                    </p>
                  </div>
                  <StatusPill status={status} paid={paid} />
                </div>

                {phase === 'requesting' && <RequestingState solo={status === 'requested' && !showRequesting} />}

                {phase === 'found' && (
                  <DriverCard
                    name={tracking?.driverName}
                    phone={null}
                    plate={tracking?.vehicleRegistration}
                    rideType={tracking?.rideTypeLabel || selectedCategory.title}
                    eta={tracking?.arrivalEtaMinutes}
                  />
                )}

                {phase === 'trip' && (
                  <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-600">
                    <Navigation size={15} className="shrink-0 text-amber-600" />
                    <span className="min-w-0 flex-1 truncate">
                      {paid ? 'Payment received — you can finish the ride.' : 'Your driver is on the route. Pay any time or on arrival.'}
                    </span>
                    {distanceAway != null && (
                      <span className="shrink-0 text-[10px] font-extrabold text-slate-500">
                        {distanceAway < 1000 ? `${distanceAway} m` : `${(distanceAway / 1000).toFixed(1)} km`}
                      </span>
                    )}
                  </div>
                )}

                {phase === 'completed' && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
                    <CheckCircle2 size={16} /> Thanks for riding with RoadBeacon.
                  </div>
                )}

                {quote && ACTIVE_STATUSES.includes(status) && !paid && (
                  <div className="rounded-xl border border-amber-100 bg-white p-3">
                    <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Total due</span>
                    <p className="rb-money mt-1">GHS {pesewasToGhs(quote.totalPayablePesewas)}</p>
                    <p className="mt-1.5 text-[10px] font-semibold leading-relaxed text-slate-500">
                      Base GHS {pesewasToGhs(quote.baseFarePesewas)} · service fee GHS {pesewasToGhs(quote.platformFeePesewas)} · Paystack GHS {pesewasToGhs(quote.processingFeePesewas)}
                    </p>
                  </div>
                )}

                <div className="grid gap-2 sm:grid-cols-2">
                  {ACTIVE_STATUSES.includes(status) && !paid && quote && (
                    <button
                      type="button"
                      onClick={() => run(
                        () => initiatePayment(quote.quoteId),
                        (result) => {
                          setPayUrl(result.authorizationUrl)
                          window.open(result.authorizationUrl, '_blank', 'noopener,noreferrer')
                          setNotice('Complete payment in the Paystack tab. The driver can also confirm cash.')
                        },
                      )}
                      disabled={busy}
                      className="rb-primary !min-h-[46px] !text-sm"
                    >
                      <CreditCard size={16} /> Pay GHS {pesewasToGhs(quote.totalPayablePesewas)}
                    </button>
                  )}

                  {status === 'accepted' && (
                    <button
                      type="button"
                      onClick={() => run(() => startRide(rideId), () => setNotice('Trip started. Your route is live.'))}
                      disabled={busy}
                      className="rb-primary !min-h-[46px] !text-sm"
                    >
                      <Navigation size={16} /> Start trip
                    </button>
                  )}

                  {status === 'onboard' && paid && (
                    <button
                      type="button"
                      onClick={() => run(() => completeRide(rideId), () => setNotice('Ride completed.'))}
                      disabled={busy}
                      className="rb-primary !min-h-[46px] !text-sm"
                    >
                      <CheckCircle2 size={16} /> Finish ride
                    </button>
                  )}

                  {canCancel && (
                    <button
                      type="button"
                      onClick={() => run(
                        () => cancelRide(rideId, 'Cancelled by rider'),
                        () => setNotice('Request cancelled.'),
                      )}
                      disabled={busy}
                      className="rb-secondary !min-h-[46px] !text-xs !text-red-600"
                    >
                      Cancel request
                    </button>
                  )}

                  {canCancel && (
                    <button
                      type="button"
                      onClick={() => setPickupEditorOpen((value) => !value)}
                      className="rb-secondary !min-h-[46px] !text-xs"
                    >
                      <MapPin size={15} /> Adjust pickup
                    </button>
                  )}
                </div>

                {payUrl && (
                  <a href={payUrl} target="_blank" rel="noreferrer" className="rb-secondary w-full !min-h-[42px] !text-xs">
                    Reopen payment page
                  </a>
                )}

                {paid && (
                  <button
                    type="button"
                    onClick={() => run(
                      async () => {
                        const result = await createBoardingToken(rideId)
                        return QRCode.toDataURL(result.token)
                      },
                      setQrImage,
                    )}
                    disabled={busy}
                    className="rb-secondary w-full !min-h-[42px] !text-xs"
                  >
                    <QrCode size={15} /> Show optional QR
                  </button>
                )}

                {qrImage && (
                  <div className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white p-3">
                    <img src={qrImage} alt="Boarding QR" className="h-16 w-16 rounded-lg border border-slate-200" />
                    <p className="text-[11px] font-semibold text-slate-500">Show this to your driver. The in-app Pay button always works too.</p>
                  </div>
                )}

                <div className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[10px] font-semibold text-amber-900">
                  <Banknote size={14} className="mt-0.5 shrink-0" />
                  <span>Offline? Ask your driver to confirm cash payment, then finish the ride.</span>
                </div>

                {status === 'completed' && tracking?.paymentStatus === 'paid' && (
                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <SectionTitle title="Request a refund" subtitle="Tell us what went wrong on this ride." />
                    <textarea
                      value={refundReason}
                      onChange={(event) => setRefundReason(event.target.value)}
                      rows={2}
                      placeholder="e.g. Driver did not arrive"
                      className="rb-input resize-none"
                    />
                    <button
                      type="button"
                      onClick={() => run(
                        () => requestRefund({ rideId, reason: refundReason }),
                        () => setNotice('Refund request submitted.'),
                      )}
                      disabled={busy || !refundReason.trim()}
                      className="rb-secondary mt-2 w-full !min-h-[42px] !text-xs"
                    >
                      Submit refund request
                    </button>
                  </div>
                )}

                <button type="button" onClick={clearRide} className="rb-secondary w-full !min-h-[42px] !text-xs">
                  {['completed', 'cancelled', 'rejected'].includes(status) ? 'Request another ride' : 'Back to ride planner'}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5 pb-1">
                <button
                  type="button"
                  onClick={() => setPlaceOpen(true)}
                  className="flex min-h-[50px] w-full items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3 text-left"
                >
                  <MapPin size={17} className="shrink-0 text-amber-700" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-extrabold text-slate-900">{route.destination.name}</span>
                    <span className="block truncate text-[10px] font-semibold text-slate-500">Pickup: {route.origin.name} · tap to change</span>
                  </span>
                  <span className="shrink-0 text-[10px] font-extrabold text-amber-700">Edit</span>
                </button>

                <div>
                  <SectionTitle title="Choose a ride" subtitle="One seat, one fixed price." />
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {RIDE_OPTIONS.map((item) => (
                      <ChoiceTile
                        key={item.id}
                        icon={item.icon}
                        title={item.title}
                        subtitle={item.subtitle}
                        badge={item.price}
                        selected={category === item.id}
                        onClick={() => setCategory(item.id)}
                        className="min-h-[86px]"
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRequest}
                  disabled={busy}
                  className="rb-primary w-full !min-h-[48px] !text-sm"
                >
                  {busy ? 'Requesting…' : selectedCategory.verb} <Navigation size={16} />
                </button>

                <p className="flex items-start gap-2 text-[10px] font-medium leading-relaxed text-slate-500">
                  <Info size={13} className="mt-0.5 shrink-0 text-amber-600" />
                  Shared rides are one fixed seat. Solo cabs are one flat fare. <ShieldCheck size={12} className="inline text-emerald-600" /> Fares are set by RoadBeacon admins only.
                </p>
                <AdminLink user={user} className="w-full !justify-center" />
              </div>
            )}
          </Sheet>
        </div>
      </MapCanvas>
    </main>
  )
}

function RequestingState({ solo }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-amber-100 bg-white p-3">
      <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-100">
        <span className="absolute inset-0 animate-ping rounded-full bg-amber-300/60" />
        <span className="relative h-3 w-3 rounded-full bg-amber-600" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-extrabold text-slate-900">{solo ? 'Waiting for driver acceptance' : 'Finding your ride…'}</p>
        <p className="text-[11px] font-semibold text-slate-500">
          {solo ? 'The driver can see your name and destination.' : 'Your pickup is pinned and the nearest vehicle is being notified.'}
        </p>
      </div>
      <div className="flex gap-1" aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="h-1.5 w-1.5 animate-bounce rounded-full bg-amber-500"
            style={{ animationDelay: `${index * 120}ms` }}
          />
        ))}
      </div>
    </div>
  )
}

function distanceMeters(pointA, pointB) {
  if (!pointA || !pointB) return null
  const toRad = (value) => value * Math.PI / 180
  const lat1 = Number(pointA.latitude)
  const lon1 = Number(pointA.longitude)
  const lat2 = Number(pointB.latitude)
  const lon2 = Number(pointB.longitude)
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return null

  const deltaLat = toRad(lat2 - lat1)
  const deltaLon = toRad(lon2 - lon1)
  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(deltaLon / 2) ** 2
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
}
