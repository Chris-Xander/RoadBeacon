import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { collection, onSnapshot } from 'firebase/firestore'
import { CheckCircle2, MapPin, RefreshCw, ShieldCheck, Wallet } from 'lucide-react'
import { db } from '../firebase/config'
import { useAuth } from '../context/AppContext'
import { reviewPlaceSuggestion, seedFareRules, seedUgPlaces } from '../services/adminService'
import { subscribePlaceSuggestions } from '../services/placeService'
import { approveRefund, overrideRefundDecision, refreshDriverSubaccount } from '../services/paymentService'
import { pesewasToGhs } from '../utils'
import { Notice, Pill, SectionTitle, TopBar, friendlyMessage } from '../components/ui/primitives'

const DEFAULT_FARES = [
  { id: 'shuttle', vehicleType: 'shuttle', fareModel: 'per_seat', amountPesewas: 350 },
  { id: 'cab_shared', vehicleType: 'cab_shared', fareModel: 'per_seat', amountPesewas: 500 },
  { id: 'campus_mobility', vehicleType: 'campus_mobility', fareModel: 'per_seat', amountPesewas: 500 },
  { id: 'cab_solo', vehicleType: 'cab_solo', fareModel: 'flat', amountPesewas: 1500 },
]

export default function AdminHome() {
  const { user, logout } = useAuth()
  const [fares, setFares] = useState(DEFAULT_FARES)
  const [seeding, setSeeding] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [refunds, setRefunds] = useState([])
  const [drivers, setDrivers] = useState([])
  const [suggestions, setSuggestions] = useState([])

  useEffect(() => {
    const unsubscribers = [
      onSnapshot(collection(db, 'fareRules'), (snap) => {
        if (!snap.empty) setFares(snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })))
      }),
      onSnapshot(collection(db, 'refunds'), (snap) => {
        setRefunds(snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })))
      }),
      onSnapshot(collection(db, 'driverProfiles'), (snap) => {
        setDrivers(snap.docs
          .map((doc) => ({ id: doc.id, ...doc.data() }))
          .filter((profile) => profile.paystackSubaccountCode))
      }),
      subscribePlaceSuggestions(setSuggestions),
    ]
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
  }, [])

  async function act(key, action, success) {
    setSeeding(key)
    setMessage('')
    setError('')
    try {
      const result = await action()
      if (success) setMessage(success(result))
    } catch (err) {
      setError(friendlyMessage(err))
    } finally {
      setSeeding('')
    }
  }

  return (
    <main className="min-h-[100dvh] bg-canvas pb-[max(2rem,var(--rb-safe-bottom))]">
      <TopBar
        title="Platform admin"
        subtitle="Console URL: /#/admin"
        user={user}
        onLogout={logout}
        right={<Pill tone="amber"><ShieldCheck size={14} /> /#/admin</Pill>}
      />

      <section className="mx-auto w-full max-w-5xl px-4 pt-5 sm:px-6">
        <div className="rb-card overflow-hidden p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Platform controls</h1>
              <p className="mt-1 text-sm font-medium text-slate-500">Fares, places, payouts and refunds — all in one place.</p>
              <p className="mt-2 text-xs font-bold text-amber-700">You are viewing /#/admin</p>
            </div>
            <Link to="/map" className="rb-secondary !min-h-[44px] !text-xs">Open campus map</Link>
          </div>
          {(message || error) && <div className="mt-4"><Notice kind={error ? 'error' : 'success'}>{error || message}</Notice></div>}
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div className="rb-card-flat p-5">
            <SectionTitle
              title="Fare rules"
              subtitle="Platform fee: 0.80 GHS per paying passenger."
              right={
                <button
                  type="button"
                  disabled={Boolean(seeding)}
                  onClick={() => act('fares', seedFareRules, (result) => result.seeded ? `Seeded ${result.seeded} fare rules.` : 'Fare rules already exist.')}
                  className="rb-secondary !min-h-[40px] !px-3 !text-xs"
                >
                  {seeding === 'fares' ? 'Seeding…' : 'Seed fares'}
                </button>
              }
            />
            <div className="space-y-2">
              {fares.map((fare) => (
                <div key={fare.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-white p-3">
                  <div>
                    <p className="text-sm font-extrabold capitalize text-slate-900">{String(fare.vehicleType).replace(/_/g, ' ')}</p>
                    <p className="text-[11px] font-semibold text-slate-500">{fare.fareModel}</p>
                  </div>
                  <Pill tone="amber">GHS {pesewasToGhs(fare.amountPesewas)}</Pill>
                </div>
              ))}
            </div>
          </div>

          <div className="rb-card-flat p-5">
            <SectionTitle
              title="RoadBeacon places"
              subtitle="Seeded UG landmarks are approximate until verified."
              right={
                <button
                  type="button"
                  disabled={Boolean(seeding)}
                  onClick={() => act('places', seedUgPlaces, (result) => result.seeded ? `Seeded ${result.seeded} places.` : 'Places already seeded.')}
                  className="rb-secondary !min-h-[40px] !px-3 !text-xs"
                >
                  {seeding === 'places' ? 'Seeding…' : 'Seed places'}
                </button>
              }
            />
            <div className="rb-hide-scrollbar max-h-64 space-y-2 overflow-y-auto">
              {suggestions.length === 0 && <p className="rounded-xl bg-slate-50 p-3 text-xs font-semibold text-slate-500">No pending place suggestions.</p>}
              {suggestions.map((suggestion) => (
                <div key={suggestion.id} className="rounded-xl border border-slate-100 bg-white p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 truncate text-sm font-extrabold text-slate-900"><MapPin size={14} className="text-amber-600" /> {suggestion.name}</p>
                      <p className="mt-0.5 text-[11px] font-semibold text-slate-500">
                        {Number(suggestion.location?.latitude || 0).toFixed(5)}, {Number(suggestion.location?.longitude || 0).toFixed(5)} · {suggestion.note || 'no note'}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => act(`approve:${suggestion.id}`, () => reviewPlaceSuggestion({ suggestionId: suggestion.id, decision: 'approved' }), () => `Approved ${suggestion.name}.`)}
                      className="rb-primary !min-h-[40px] !text-xs"
                    >
                      <CheckCircle2 size={15} /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => act(`reject:${suggestion.id}`, () => reviewPlaceSuggestion({ suggestionId: suggestion.id, decision: 'rejected' }), () => `Rejected ${suggestion.name}.`)}
                      className="rb-secondary !min-h-[40px] !text-xs"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div className="rb-card-flat p-5">
            <SectionTitle title="Driver payouts" subtitle="Verify the first payout in Paystack before marking a driver ready." />
            <div className="space-y-2">
              {drivers.length === 0 && <p className="rounded-xl bg-slate-50 p-3 text-xs font-semibold text-slate-500">No payout accounts registered yet.</p>}
              {drivers.map((driver) => (
                <div key={driver.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-white p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-slate-900">{driver.displayName || driver.id}</p>
                    <p className="truncate text-[11px] font-semibold text-slate-500">
                      <Wallet size={12} className="mr-1 inline" />{driver.paystackSubaccountCode} · {driver.subaccountVerified ? 'verified' : 'unverified'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(seeding)}
                    onClick={() => act(`payout:${driver.id}`, () => refreshDriverSubaccount(driver.id), () => 'Payout status refreshed.')}
                    className="rb-secondary !min-h-[40px] !px-3 !text-xs"
                  >
                    <RefreshCw size={14} /> Refresh
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rb-card-flat p-5">
            <SectionTitle title="Refund requests" subtitle="Approve a refund or reject it after manual review." />
            <div className="space-y-2">
              {refunds.length === 0 && <p className="rounded-xl bg-slate-50 p-3 text-xs font-semibold text-slate-500">No refund requests.</p>}
              {refunds.map((refund) => (
                <div key={refund.id} className="rounded-xl border border-slate-100 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-extrabold text-slate-900">GHS {pesewasToGhs(refund.amountPesewas)} · {refund.status}</p>
                      <p className="text-[11px] font-semibold text-slate-500">{refund.reason}</p>
                    </div>
                    <div className="grid w-full grid-cols-2 gap-2 sm:w-auto">
                      {refund.status === 'requested' && (
                        <button
                          type="button"
                          disabled={Boolean(seeding)}
                          onClick={() => act(`refund:${refund.id}`, () => approveRefund(refund.id), () => 'Refund approved.')}
                          className="rb-primary !min-h-[40px] !text-xs"
                        >
                          Approve & refund
                        </button>
                      )}
                      {!['approved', 'rejected', 'refunded'].includes(refund.status) && (
                        <button
                          type="button"
                          disabled={Boolean(seeding)}
                          onClick={() => act(`reject:${refund.id}`, () => overrideRefundDecision({ refundId: refund.id, decision: 'rejected', reason: 'Manual review' }), () => 'Refund rejected.')}
                          className="rb-secondary !min-h-[40px] !text-xs"
                        >
                          Reject
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </main>
  )
}
