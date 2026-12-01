import { Banknote, Bus, Car, Check, Crosshair, Phone, Play, X } from 'lucide-react'
import { Pill } from './primitives'

/** Floating offer/trip card. It sits above the sheet and uses the same light language. */
export default function RequestPopup({
  ride,
  busy,
  onAccept,
  onReject,
  onStart,
  onConfirmPickup,
  onCash,
  onComplete,
  onCancel,
  onDismiss,
  onLocate,
}) {
  if (!ride) return null

  const status = ride.status || 'requested'
  const taken = status === 'taken'
  const solo = ride.rideMode === 'solo' || ride.rideType === 'solo'
  const shuttle = String(ride.vehicleType || '').toLowerCase() === 'shuttle'
    || ride.rideType === 'shuttle'
    || ride.minimalRequest === true
  const pending = status === 'requested' || status === 'offered'
  const onboard = status === 'onboard'
  const paid = ['paid', 'cash'].includes(ride.paymentStatus)
  const pickupConfirmed = ride.pickupConfirmed === true
  const name = ride.passengerName || ride.passengerDisplayName || 'Rider'
  const phone = ride.passengerPhone || ride.phone || ride.passenger?.phone
  const destination = ride.destinationName || ride.destination?.name || 'Campus destination'
  const origin = ride.originName || ride.origin?.name || 'Pickup point'
  const rideType = ride.rideTypeLabel || (solo ? 'Solo cab' : shuttle ? 'Shuttle' : 'Shared cab')
  const Icon = shuttle ? Bus : Car

  const heading = taken
    ? 'Ride taken'
    : pending
      ? `New ${rideType.toLowerCase()} request`
      : shuttle && !pickupConfirmed
        ? 'Shuttle rider nearby'
        : onboard
          ? 'Trip in progress'
          : `${rideType} · ready`

  return (
    <div className="absolute left-1/2 top-[max(5.5rem,calc(var(--rb-safe-top)+4.5rem))] z-40 w-[min(92vw,380px)] -translate-x-1/2">
      <div className="rb-card overflow-hidden !bg-white shadow-float">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-[#fffdf8] px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${taken ? 'bg-slate-100 text-slate-500' : 'bg-amber-100 text-amber-700'}`}>
              {taken ? <Check size={19} /> : <Icon size={19} />}
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-700">
                {taken ? 'Offer closed' : pending ? 'Broadcast request' : 'Active ride'}
              </p>
              <h2 className="truncate text-sm font-black text-slate-900 sm:text-base">{heading}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-amber-300 hover:bg-amber-50 hover:text-slate-900"
            aria-label="Close ride alert"
          >
            <X size={17} />
          </button>
        </div>

        <div className="p-4">
          {taken ? (
            <>
              <p className="text-sm font-bold text-slate-700">Another driver claimed this ride.</p>
              <p className="mt-1 text-xs font-semibold text-slate-500">You are available for the next request.</p>
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-lg font-extrabold text-slate-900">{name}</p>
                  <p className="mt-0.5 truncate text-xs font-medium text-slate-500">
                    {shuttle ? `to ${destination}` : `${origin} → ${destination}`}
                  </p>
                </div>
                <Pill tone={pending ? 'amber' : onboard ? 'green' : 'neutral'}>
                  {pending ? 'New' : onboard ? 'On trip' : 'Ready'}
                </Pill>
              </div>

              {phone && (
                <a
                  href={`tel:${String(phone).replace(/[^+\d]/g, '')}`}
                  className="mt-3 flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold text-slate-700"
                >
                  <Phone size={16} className="text-amber-600" /> {phone}
                </a>
              )}

              <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-100 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-800">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500 ring-4 ring-amber-100" />
                Pickup ping: {origin}
              </div>

              {onLocate && (
                <button
                  type="button"
                  onClick={onLocate}
                  className="mt-2 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-extrabold text-slate-700 transition hover:border-amber-300 hover:bg-amber-50"
                >
                  <Crosshair size={15} className="text-amber-600" /> Locate rider
                </button>
              )}

              <div className="mt-3 grid grid-cols-2 gap-2">
                {pending && (
                  <>
                    <button type="button" disabled={busy} onClick={onAccept} className="rb-primary !min-h-[46px] !px-3 !text-sm">
                      <Check size={16} /> Claim ride
                    </button>
                    <button type="button" disabled={busy} onClick={onReject} className="rb-secondary !min-h-[46px] !px-3 !text-sm !text-red-600">
                      Decline
                    </button>
                  </>
                )}

                {!pending && shuttle && !pickupConfirmed && !onboard && (
                  <button type="button" disabled={busy} onClick={onConfirmPickup} className="rb-primary col-span-2 !min-h-[46px] !text-sm">
                    <Check size={16} /> I'm in — count seat
                  </button>
                )}

                {!pending && !onboard && (!shuttle || pickupConfirmed) && (
                  <button type="button" disabled={busy} onClick={onStart} className="rb-primary col-span-2 !min-h-[46px] !text-sm">
                    <Play size={15} /> Start trip
                  </button>
                )}

                {onboard && !paid && (
                  <button type="button" disabled={busy} onClick={onCash} className="rb-secondary col-span-2 !min-h-[46px] !text-sm">
                    <Banknote size={16} /> Confirm cash payment
                  </button>
                )}

                {onboard && (
                  <button
                    type="button"
                    disabled={busy || !paid}
                    onClick={onComplete}
                    className="rb-primary col-span-2 !min-h-[46px] !text-sm"
                  >
                    <Check size={16} /> Complete trip
                  </button>
                )}

                {!pending && !onboard && status === 'accepted' && (
                  <button type="button" disabled={busy} onClick={onCancel} className="rb-secondary col-span-2 !min-h-[42px] !text-xs !text-red-600">
                    Cancel request
                  </button>
                )}
              </div>

              <p className="mt-2 text-center text-[10px] font-medium text-slate-400">
                {pending
                  ? 'The first driver to claim gets the ride.'
                  : shuttle && !pickupConfirmed
                    ? "Tap “I'm in” only when this rider has boarded."
                    : 'Trip controls are also available in the driver sheet.'}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
