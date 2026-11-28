import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import QRCode from 'qrcode'
import { useAuth } from '../context/AppContext'
import {
  getOnlineVehicles,
  requestRide,
  subscribeToTracking,
} from '../services/rideService'
import {
  confirmBoarding,
  createBoardingToken,
  getRideQuote,
  initiatePayment,
  requestRefund,
} from '../services/paymentService'
import { pesewasToGhs } from '../utils'

const ORIGIN = {
  id: 'commonwealth_hall',
  name: 'Commonwealth Hall',
  latitude: 5.6501,
  longitude: -0.1874,
}

const DESTINATION = {
  id: 'main_campus_gate',
  name: 'Main Campus Gate',
  latitude: 5.6494,
  longitude: -0.1867,
}

export default function RiderHome() {
  const { user, logout } = useAuth()
  const [vehicles, setVehicles] = useState([])
  const [vehicleId, setVehicleId] = useState('')
  const [rideMode, setRideMode] = useState('shared')
  const [seats, setSeats] = useState(1)
  const [rideId, setRideId] = useState('')
  const [tracking, setTracking] = useState(null)
  const [quote, setQuote] = useState(null)
  const [payUrl, setPayUrl] = useState('')
  const [qrImage, setQrImage] = useState('')
  const [refundReason, setRefundReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const unsubscribeTracking = useRef(null)

  useEffect(() => {
    getOnlineVehicles()
      .then((list) => {
        setVehicles(list)
        setVehicleId((current) => current || list[0]?.id || '')
      })
      .catch((err) => setError(err.message || 'Could not load vehicles.'))
  }, [])

  useEffect(() => () => unsubscribeTracking.current?.(), [])

  async function run(action, success) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await action()
      if (success) await success(result)
    } catch (err) {
      setError(err.message || 'Action failed.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRequest() {
    if (!vehicleId) {
      setError('Choose a vehicle first.')
      return
    }

    const selectedVehicle = vehicles.find((vehicle) => vehicle.id === vehicleId)
    await run(
      () => requestRide({
        vehicleId,
        rideMode: selectedVehicle?.type === 'shuttle' ? 'shared' : rideMode,
        requestedSeats: Number(seats),
        origin: ORIGIN,
        destination: DESTINATION,
      }),
      async (result) => {
        setRideId(result.rideId)
        setQuote(null)
        setQrImage('')
        setPayUrl('')
        unsubscribeTracking.current?.()
        unsubscribeTracking.current = subscribeToTracking(result.trackingId, setTracking)
        const freshQuote = await getRideQuote(result.rideId)
        setQuote(freshQuote)
      },
    )
  }

  const effectiveOnboard = Number(tracking?.effectiveOnboard || 0)
  const capacity = Number(tracking?.capacity || 0)
  const paid = ['paid', 'cash'].includes(tracking?.paymentStatus)

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
        <div className="font-bold text-beacon-800">RoadBeacon · Rider</div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-slate-500">{user?.displayName || user?.email}</span>
          <button onClick={logout} className="text-sm font-semibold text-slate-600 hover:text-slate-900">Sign out</button>
        </div>
      </header>

      <section className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="text-3xl font-bold text-slate-900">Where are you going?</h1>
        <p className="mt-2 text-slate-600">Search UG, halls, gates or landmarks.</p>

        <input
          type="search"
          placeholder="Search UG, halls, gates or landmarks…"
          className="mt-6 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none focus:border-beacon-600"
        />

        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="font-semibold text-slate-900">Request a ride</h2>
          <p className="mt-1 text-sm text-slate-500">{ORIGIN.name} → {DESTINATION.name}</p>

          <label className="mt-4 block text-sm font-medium text-slate-700">
            Vehicle
            <select
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            >
              <option value="">Select an online vehicle</option>
              {vehicles.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>
                  {vehicle.type.replace('_', ' ')} · {vehicle.registration} · {vehicle.capacity} seats
                </option>
              ))}
            </select>
          </label>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-slate-700">
              Mode
              <select value={rideMode} onChange={(e) => setRideMode(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                <option value="shared">Shared</option>
                <option value="solo" disabled={vehicles.find((v) => v.id === vehicleId)?.type === 'shuttle'}>Solo</option>
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Seats
              <input type="number" min={1} max={100} value={seats} onChange={(e) => setSeats(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </label>
          </div>

          <button
            onClick={handleRequest}
            disabled={busy || !vehicleId}
            className="mt-6 w-full rounded-lg bg-beacon-700 py-3 font-semibold text-white hover:bg-beacon-800 disabled:opacity-60"
          >
            {busy ? 'Working…' : 'Request ride'}
          </button>
        </div>

        {tracking && (
          <div className="mt-6 rounded-2xl border border-beacon-200 bg-beacon-50 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-beacon-900">Ride {tracking.status}</h2>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${paid ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                {paid ? `Paid (${tracking.paymentStatus})` : 'Payment pending'}
              </span>
            </div>
            <p className="mt-1 text-sm text-beacon-800">
              {effectiveOnboard}/{capacity} onboard · {tracking.originName} → {tracking.destinationName}
            </p>
          </div>
        )}

        {quote && (
          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-slate-900">Fare quote</h2>
              <button
                onClick={() => run(() => getRideQuote(rideId), setQuote)}
                disabled={busy}
                className="text-sm font-semibold text-beacon-700 hover:text-beacon-800"
              >
                Refresh
              </button>
            </div>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">Base fare (driver)</dt><dd className="font-medium">GHS {pesewasToGhs(quote.baseFarePesewas)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Platform fee</dt><dd className="font-medium">GHS {pesewasToGhs(quote.platformFeePesewas)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Paystack fee</dt><dd className="font-medium">GHS {pesewasToGhs(quote.processingFeePesewas)}</dd></div>
              <div className="flex justify-between border-t border-slate-100 pt-2"><dt className="font-semibold text-slate-900">You pay</dt><dd className="font-bold text-beacon-800">GHS {pesewasToGhs(quote.totalPayablePesewas)}</dd></div>
            </dl>
            <p className="mt-2 text-xs text-slate-500">Locked until {new Date(quote.expiresAt).toLocaleTimeString()} · fare rule v{quote.fareRuleVersion}</p>

            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              <button
                onClick={() => run(
                  () => initiatePayment(quote.quoteId),
                  (result) => {
                    setPayUrl(result.authorizationUrl)
                    window.open(result.authorizationUrl, '_blank', 'noopener,noreferrer')
                    setNotice('Complete payment in the Paystack tab, then tap “I have paid”.')
                  },
                )}
                disabled={busy || !['active', 'failed'].includes(quote.status) || paid}
                className="rounded-lg bg-beacon-700 py-3 font-semibold text-white hover:bg-beacon-800 disabled:opacity-60"
              >
                Pay with Paystack
              </button>
              <button
                onClick={() => run(() => confirmBoarding(rideId), () => setNotice('Boarding confirmed.'))}
                disabled={busy || !paid}
                className="rounded-lg border border-slate-300 py-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                I have paid — board me
              </button>
              <button
                onClick={() => run(
                  async () => {
                    const result = await createBoardingToken(rideId)
                    return QRCode.toDataURL(result.token)
                  },
                  setQrImage,
                )}
                disabled={busy || !paid}
                className="rounded-lg border border-slate-300 py-3 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Show boarding QR (optional)
              </button>
            </div>

            {payUrl && <a href={payUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-semibold text-beacon-700 underline">Reopen payment page</a>}
            {qrImage && <img src={qrImage} alt="Boarding QR" className="mt-4 h-40 w-40 rounded-lg border border-slate-200" />}
          </div>
        )}

        {tracking?.status === 'completed' && (
          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="font-semibold text-slate-900">Request a refund</h2>
            <textarea
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Tell us why"
              className="mt-3 w-full rounded-lg border border-slate-300 p-3 text-sm"
            />
            <button
              onClick={() => run(() => requestRefund({ rideId, reason: refundReason }), () => setNotice('Refund request submitted.'))}
              disabled={busy || !refundReason.trim()}
              className="mt-3 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Submit refund request
            </button>
          </div>
        )}

        {notice && <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <Link to="/map" className="mt-8 inline-block rounded-lg border border-slate-300 px-5 py-3 font-semibold text-slate-700 hover:bg-white">
          Choose a point on the map
        </Link>
      </section>
    </main>
  )
}
