import { useEffect, useState } from 'react'
import { collection, onSnapshot } from 'firebase/firestore'
import { db } from '../firebase/config'
import { useAuth } from '../context/AppContext'
import { reviewPlaceSuggestion, seedFareRules, seedUgPlaces } from '../services/adminService'
import { subscribePlaceSuggestions } from '../services/placeService'
import { approveRefund, overrideRefundDecision, refreshDriverSubaccount } from '../services/paymentService'
import { pesewasToGhs } from '../utils'

const DEFAULT_FARES = [
  { id: 'shuttle', vehicleType: 'shuttle', fareModel: 'per_seat', amountPesewas: 350 },
  { id: 'cab_shared', vehicleType: 'cab_shared', fareModel: 'per_seat', amountPesewas: 500 },
  { id: 'campus_mobility', vehicleType: 'campus_mobility', fareModel: 'per_seat', amountPesewas: 500 },
  { id: 'cab_solo', vehicleType: 'cab_solo', fareModel: 'flat', amountPesewas: 1500 },
]

export default function AdminHome() {
  const { user, logout } = useAuth()
  const [fares, setFares] = useState(DEFAULT_FARES)
  const [seeding, setSeeding] = useState(false)
  const [message, setMessage] = useState('')
  const [refunds, setRefunds] = useState([])
  const [drivers, setDrivers] = useState([])
  const [suggestions, setSuggestions] = useState([])

  useEffect(() => {
    return onSnapshot(collection(db, 'fareRules'), (snap) => {
      if (!snap.empty) setFares(snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })))
    })
  }, [])

  useEffect(() => {
    return onSnapshot(collection(db, 'refunds'), (snap) => {
      setRefunds(snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })))
    })
  }, [])

  useEffect(() => {
    return onSnapshot(collection(db, 'driverProfiles'), (snap) => {
      setDrivers(snap.docs
        .map((doc) => ({ id: doc.id, ...doc.data() }))
        .filter((profile) => profile.paystackSubaccountCode))
    })
  }, [])

  useEffect(() => subscribePlaceSuggestions(setSuggestions), [])

  async function handleSeed() {
    setSeeding(true)
    setMessage('')
    try {
      const result = await seedFareRules()
      setMessage(result.seeded ? `Seeded ${result.seeded} fare rules.` : 'Fare rules already exist.')
    } catch (err) {
      setMessage(err.message || 'Could not seed fare rules.')
    } finally {
      setSeeding(false)
    }
  }

  return (
    <main className="min-h-screen bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
        <div className="font-bold text-beacon-800">RoadBeacon · Platform admin</div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-slate-500">{user?.displayName || user?.email}</span>
          <button onClick={logout} className="text-sm font-semibold text-slate-600 hover:text-slate-900">Sign out</button>
        </div>
      </header>

      <section className="mx-auto max-w-4xl px-6 py-12">
        <h1 className="text-3xl font-bold text-slate-900">Fare rules</h1>
        <p className="mt-2 text-slate-600">Platform fee: 0.80 GHS per paying passenger.</p>

        <button
          onClick={handleSeed}
          disabled={seeding}
          className="mt-4 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          {seeding ? 'Seeding…' : 'Seed default fares'}
        </button>
        {message && <p className="mt-2 text-sm text-beacon-700">{message}</p>}

        <div className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Model</th>
                <th className="px-4 py-3">Amount</th>
              </tr>
            </thead>
            <tbody>
              {fares.map((fare) => (
                <tr key={fare.id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-medium">{fare.vehicleType}</td>
                  <td className="px-4 py-3">{fare.fareModel}</td>
                  <td className="px-4 py-3">GHS {(fare.amountPesewas / 100).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2 className="mt-12 text-2xl font-bold text-slate-900">RoadBeacon Places</h2>
        <p className="mt-1 text-sm text-slate-600">Seeded UG landmarks are approximate until you verify their coordinates.</p>
        <button
          onClick={() => seedUgPlaces()
            .then((result) => setMessage(result.seeded ? `Seeded ${result.seeded} places.` : 'Places already seeded.'))
            .catch((err) => setMessage(err.message))}
          className="mt-3 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Seed UG places
        </button>

        <div className="mt-4 space-y-2">
          {suggestions.length === 0 && <p className="text-sm text-slate-500">No pending place suggestions.</p>}
          {suggestions.map((suggestion) => (
            <div key={suggestion.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
              <div>
                <p className="font-medium text-slate-900">{suggestion.name}</p>
                <p className="text-slate-500">
                  {suggestion.location?.latitude?.toFixed(5)}, {suggestion.location?.longitude?.toFixed(5)} · {suggestion.note || 'no note'}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => reviewPlaceSuggestion({ suggestionId: suggestion.id, decision: 'approved' })
                    .then(() => setMessage(`Approved ${suggestion.name}.`))
                    .catch((err) => setMessage(err.message))}
                  className="rounded-lg bg-beacon-700 px-3 py-2 text-xs font-semibold text-white"
                >
                  Approve
                </button>
                <button
                  onClick={() => reviewPlaceSuggestion({ suggestionId: suggestion.id, decision: 'rejected' })
                    .catch((err) => setMessage(err.message))}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>

        <h2 className="mt-12 text-2xl font-bold text-slate-900">Driver payouts</h2>
        <p className="mt-1 text-sm text-slate-600">Verify the first payout in the Paystack dashboard before marking a driver ready.</p>
        <div className="mt-4 space-y-2">
          {drivers.length === 0 && <p className="text-sm text-slate-500">No payout accounts registered yet.</p>}
          {drivers.map((driver) => (
            <div key={driver.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
              <div>
                <p className="font-medium text-slate-900">{driver.displayName || driver.id}</p>
                <p className="text-slate-500">{driver.paystackSubaccountCode} · {driver.subaccountVerified ? 'verified' : 'unverified'}</p>
              </div>
              <button
                onClick={() => refreshDriverSubaccount(driver.id).catch((err) => setMessage(err.message))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Refresh status
              </button>
            </div>
          ))}
        </div>

        <h2 className="mt-12 text-2xl font-bold text-slate-900">Refund requests</h2>
        <div className="mt-4 space-y-2">
          {refunds.length === 0 && <p className="text-sm text-slate-500">No refund requests.</p>}
          {refunds.map((refund) => (
            <div key={refund.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">GHS {pesewasToGhs(refund.amountPesewas)} · {refund.status}</p>
                  <p className="text-sm text-slate-500">{refund.reason}</p>
                </div>
                <div className="flex gap-2">
                  {refund.status === 'requested' && (
                    <button
                      onClick={() => approveRefund(refund.id).catch((err) => setMessage(err.message))}
                      className="rounded-lg bg-beacon-700 px-3 py-2 text-sm font-semibold text-white"
                    >
                      Approve & refund
                    </button>
                  )}
                  {!['approved', 'rejected', 'refunded'].includes(refund.status) && (
                    <button
                      onClick={() => overrideRefundDecision({ refundId: refund.id, decision: 'rejected', reason: 'Manual review' }).catch((err) => setMessage(err.message))}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"
                    >
                      Reject
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  )
}
