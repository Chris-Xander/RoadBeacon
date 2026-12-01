import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Banknote, LogOut, MapPin, ShieldCheck } from 'lucide-react'
import { useAuth } from '../context/AppContext'
import { createDriverSubaccount, refreshDriverSubaccount } from '../services/paymentService'
import { AdminLink, Brand, Field, Notice, Pill, SectionTitle, friendlyMessage, isPlatformAdmin } from '../components/ui/primitives'

const EMPTY_PAYOUT = {
  businessName: '',
  bankCode: '',
  accountNumber: '',
  accountName: '',
}

export default function SettingsPage() {
  const { user, logout, refreshSession } = useAuth()
  const navigate = useNavigate()
  const [payout, setPayout] = useState(EMPTY_PAYOUT)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const driver = user?.role === 'driver' || user?.role === 'operator'
  const backTo = driver ? '/driver' : isPlatformAdmin(user) ? '/admin' : '/plan'

  async function submitPayout(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await createDriverSubaccount(payout)
      await refreshSession()
      setPayout(EMPTY_PAYOUT)
      setNotice('Payout account registered. Paystack handles KYC; no ID images are stored here.')
    } catch (err) {
      setError(friendlyMessage(err, 'Could not register payout account.'))
    } finally {
      setBusy(false)
    }
  }

  async function handleSignOut() {
    await logout()
    navigate('/login', { replace: true })
  }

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
          <SectionTitle title="Settings" subtitle="Payout, payments and app preferences" />
          <p className="flex items-start gap-2 text-[11px] font-medium text-slate-500">
            <MapPin size={14} className="mt-0.5 shrink-0 text-amber-600" />
            Profile details and your last 5 trips are now under the profile icon. Each browser tab keeps its own sign-in.
          </p>
        </section>

        {(notice || error) && (
          <div className="mt-4"><Notice kind={error ? 'error' : 'success'}>{error || notice}</Notice></div>
        )}

        {driver && (
          <section className="rb-card mt-4 p-5">
            <SectionTitle title="Payout account" subtitle="Moved here to keep the driver map uncluttered." />
            {user?.profile?.paystackSubaccountCode ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                <p className="flex items-center gap-2 text-sm font-extrabold text-emerald-900">
                  <ShieldCheck size={17} /> Payout account registered
                </p>
                <p className="mt-1 text-xs font-semibold text-emerald-700">
                  {user.profile.paystackSubaccountCode} · {user.profile.subaccountVerified ? 'verified' : 'awaiting verification'}
                </p>
                {isPlatformAdmin(user) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true)
                      setError('')
                      setNotice('')
                      try {
                        await refreshDriverSubaccount(user.uid)
                        await refreshSession()
                        setNotice('Payout verification refreshed.')
                      } catch (err) {
                        setError(friendlyMessage(err, 'Could not refresh payout status.'))
                      } finally {
                        setBusy(false)
                      }
                    }}
                    className="rb-secondary mt-3 !min-h-[42px] !text-xs"
                  >
                    Refresh verification
                  </button>
                )}
              </div>
            ) : (
              <form onSubmit={submitPayout} className="grid gap-3 sm:grid-cols-2">
                {Object.entries(payout).map(([field, value]) => (
                  <Field
                    key={field}
                    label={field.replace(/([A-Z])/g, ' $1')}
                    value={value}
                    required
                    onChange={(event) => setPayout((current) => ({ ...current, [field]: event.target.value }))}
                  />
                ))}
                <button type="submit" disabled={busy} className="rb-primary col-span-full !min-h-[46px] !text-sm">
                  <Banknote size={16} /> {busy ? 'Registering…' : 'Register payout account'}
                </button>
              </form>
            )}
          </section>
        )}

        {!driver && (
          <section className="rb-card mt-4 p-5">
            <SectionTitle title="Payments" subtitle="Simple, transparent campus fares." />
            <p className="text-xs font-semibold leading-relaxed text-slate-600">
              The in-app Pay button is always available. A boarding QR is optional. The service fee is GHS 0.80 per seat, set by RoadBeacon admins.
            </p>
            <Pill tone="amber" className="mt-3">Paystack processing fee shown before payment</Pill>
          </section>
        )}

        <section className="rb-card mt-4 flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <p className="text-sm font-extrabold text-slate-900">Account actions</p>
            <p className="text-[11px] font-semibold text-slate-500">Admin tools stay separate from your ride map.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
