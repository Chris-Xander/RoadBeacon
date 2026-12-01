import { useEffect, useId, useRef, useState } from 'react'
import { Car, Check, LogOut, Minus, Plus, Settings, ShieldCheck, UserRound, X } from 'lucide-react'
import { Link } from 'react-router-dom'

/** Small, dependency-free error formatter for Firebase/Callable errors. */
export function friendlyMessage(error, fallback = 'Something went wrong. Please try again.') {
  const raw = typeof error === 'string' ? error : error?.message
  if (!raw) return fallback

  const message = String(raw)
    .replace(/^FirebaseError:\s*/, '')
    .replace(/^Error:\s*/, '')
    .replace(/\s*\(.*\)$/, '')
    .trim()

  const known = {
    'permission-denied': 'You do not have permission to do that.',
    'failed-precondition': 'That is not available right now. Please check the ride status and try again.',
    'not-found': 'We could not find that record. Please refresh and try again.',
    'invalid-argument': 'Please check the details and try again.',
    unauthenticated: 'Please sign in again to continue.',
  }

  return known[message] || message || fallback
}

export function isPlatformAdmin(user) {
  return Boolean(user?.platformAdmin || user?.role === 'platformAdmin')
}

export function Brand({ compact = false }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="relative inline-flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500 shadow-sm">
        <span className="h-2.5 w-2.5 rounded-full bg-white" />
      </span>
      {!compact && <span className="text-lg font-extrabold tracking-tight text-slate-900">RoadBeacon</span>}
    </span>
  )
}

export function AdminLink({ user, className = '' }) {
  if (!isPlatformAdmin(user)) return null
  return (
    <Link
      to="/admin"
      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-extrabold text-amber-800 transition hover:bg-amber-100 ${className}`}
      title="Platform admin console is at /#/admin"
    >
      <ShieldCheck size={16} />
      <span>Admin · /#/admin</span>
    </Link>
  )
}

export function TopBar({ title, subtitle, user, onLogout, right, adminHint = false }) {
  return (
    <header className="pointer-events-none relative z-20 w-full px-3 pt-[max(0.75rem,var(--rb-safe-top))] sm:px-5">
      <div className="rb-card pointer-events-auto mx-auto flex max-w-3xl items-center gap-3 px-3 py-2.5 sm:px-4">
        <Link to="/" className="shrink-0 rounded-xl px-1 py-1" aria-label="RoadBeacon home">
          <Brand compact />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-extrabold text-slate-900 sm:text-base">{title}</p>
          {subtitle && <p className="truncate text-[11px] font-medium text-slate-500 sm:text-xs">{subtitle}</p>}
          {adminHint && isPlatformAdmin(user) && (
            <p className="truncate text-[10px] font-bold text-amber-700">Platform admin console: /#/admin</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {right}
          {user && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-amber-300 hover:text-slate-900"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={17} />
            </button>
          )}
        </div>
      </div>
    </header>
  )
}

export function Pill({ tone = 'neutral', children, className = '' }) {
  const tones = {
    neutral: 'bg-slate-100 text-slate-600',
    amber: 'bg-amber-100 text-amber-800',
    green: 'bg-emerald-100 text-emerald-700',
    red: 'bg-red-100 text-red-700',
    slate: 'bg-slate-800 text-white',
  }
  return <span className={`rb-pill ${tones[tone] || tones.neutral} ${className}`}>{children}</span>
}

export function StatusPill({ status, paid }) {
  const label = status ? String(status).replace(/_/g, ' ') : 'new'
  const tone = status === 'completed' ? 'green' : status === 'cancelled' || status === 'rejected' ? 'red' : 'amber'
  return (
    <Pill tone={tone}>
      <span className={`h-1.5 w-1.5 rounded-full ${tone === 'green' ? 'bg-emerald-500' : tone === 'red' ? 'bg-red-500' : 'bg-amber-500'}`} />
      {label}
      {paid ? ' · paid' : ''}
    </Pill>
  )
}

export function ChoiceTile({
  selected = false,
  icon: Icon,
  title,
  subtitle,
  badge,
  onClick,
  disabled = false,
  className = '',
  compact = false,
  vertical = false,
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`group relative flex w-full rounded-2xl border-2 p-3 transition focus:outline-none focus:ring-4 focus:ring-amber-100 disabled:cursor-not-allowed disabled:opacity-50 ${
        vertical ? 'min-h-[96px] flex-col items-center justify-center gap-1.5 text-center' : compact ? 'flex min-h-[64px] items-center gap-3 text-left' : 'flex min-h-[78px] items-center gap-3 text-left'
      } ${
        selected
          ? 'border-amber-400 bg-amber-50 shadow-sm'
          : 'border-slate-100 bg-white hover:border-amber-200 hover:bg-amber-50/40'
      } ${className}`}
    >
      {Icon && (
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${selected ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-600 group-hover:bg-amber-100 group-hover:text-amber-700'}`}>
          <Icon size={19} strokeWidth={2.2} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-extrabold text-slate-900">{title}</span>
        {subtitle && <span className="mt-0.5 block truncate text-[11px] font-medium text-slate-500">{subtitle}</span>}
      </span>
      {badge && <span className="shrink-0 text-xs font-black text-amber-700">{badge}</span>}
      {selected && !badge && (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-white">
          <Check size={14} strokeWidth={3} />
        </span>
      )}
    </button>
  )
}

export function CountStepper({ value, onChange, min = 0, max = 100, label = 'Count' }) {
  const number = Math.max(min, Math.min(max, Number(value) || 0))
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, number - 1))}
        className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:border-amber-300"
        aria-label={`Decrease ${label}`}
      >
        <Minus size={17} />
      </button>
      <div className="min-w-[60px] rounded-xl bg-slate-50 px-2 py-2.5 text-center">
        <span className="text-lg font-extrabold tabular-nums text-slate-900">{number}</span>
        <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</span>
      </div>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, number + 1))}
        className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:border-amber-300"
        aria-label={`Increase ${label}`}
      >
        <Plus size={17} />
      </button>
    </div>
  )
}

export function ToggleTile({ checked, onChange, title, subtitle, icon: Icon, disabled = false, busy = false }) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      aria-pressed={checked}
      onClick={() => onChange(!checked)}
      className={`flex min-h-[72px] w-full items-center gap-3 rounded-2xl border-2 px-3 py-3 text-left transition disabled:opacity-50 ${
        checked ? 'border-emerald-300 bg-emerald-50' : 'border-slate-100 bg-white hover:border-amber-200'
      }`}
    >
      {Icon && (
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${checked ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600'}`}>
          <Icon size={19} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-extrabold text-slate-900">{title}</span>
        {subtitle && <span className="block truncate text-[11px] font-medium text-slate-500">{subtitle}</span>}
      </span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition ${checked ? 'bg-emerald-500' : 'bg-slate-300'}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'left-6' : 'left-1'}`} />
      </span>
    </button>
  )
}

/** Native top-layer dialog: Esc, focus handling, backdrop and z-index come from the browser. */
export function ModalDialog({
  open,
  onClose,
  title,
  eyebrow,
  children,
  className = '',
  size = 'sm',
}) {
  const dialogRef = useRef(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || !open) return undefined

    const handleCancel = (event) => {
      event.preventDefault()
      onClose?.()
    }
    const handleBackdrop = (event) => {
      if (event.target === dialog) onClose?.()
    }
    dialog.addEventListener('cancel', handleCancel)
    dialog.addEventListener('click', handleBackdrop)
    const focusTarget = dialog.querySelector('[data-autofocus]') || dialog.querySelector('button, input')
    focusTarget?.focus?.()

    return () => {
      dialog.removeEventListener('cancel', handleCancel)
      dialog.removeEventListener('click', handleBackdrop)
    }
  }, [open, onClose])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={`rb-dialog rb-dialog--${size} ${className}`}
    >
      <div className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          {eyebrow && (
            <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-700">{eyebrow}</p>
          )}
          <h2 id={titleId} className="mt-1 text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">{title}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-amber-300 hover:bg-amber-50 hover:text-slate-900"
          aria-label="Close dialog"
        >
          <X size={18} />
        </button>
      </div>
      <div className="px-5 pb-[max(1.25rem,var(--rb-safe-bottom))] pt-4 sm:px-6">{children}</div>
    </dialog>
  )
}

export function Sheet({
  title,
  action,
  children,
  className = '',
  draggable = false,
  collapsedHeight = '34dvh',
  expandedHeight = '80dvh',
  defaultExpanded = false,
}) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [dragDelta, setDragDelta] = useState(0)
  const dragStart = useRef(null)
  const didDrag = useRef(false)

  function startDrag(event) {
    if (!draggable) return
    dragStart.current = event.clientY
    didDrag.current = false
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function moveDrag(event) {
    if (dragStart.current == null) return
    setDragDelta(Math.max(-80, Math.min(80, event.clientY - dragStart.current)))
  }

  function endDrag(event, cancelled = false) {
    if (dragStart.current == null) return
    const distance = event.clientY - dragStart.current
    dragStart.current = null
    setDragDelta(0)
    if (cancelled || Math.abs(distance) < 24) return
    didDrag.current = true
    setExpanded(distance < 0)
  }

  const style = draggable
    ? {
        height: expanded ? expandedHeight : collapsedHeight,
        transform: dragDelta ? `translateY(${dragDelta}px)` : undefined,
        transition: dragStart.current == null ? 'height 260ms ease-out, transform 180ms ease-out' : 'none',
      }
    : undefined

  return (
    <section className={`rb-sheet relative flex w-full flex-col overflow-hidden ${className}`} style={style}>
      {draggable ? (
        <button
          type="button"
          aria-label={expanded ? 'Collapse panel' : 'Expand panel'}
          aria-expanded={expanded}
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={(event) => endDrag(event)}
          onPointerCancel={(event) => endDrag(event, true)}
          onClick={() => {
            if (didDrag.current) {
              didDrag.current = false
              return
            }
            setExpanded((current) => !current)
          }}
          className="flex w-full shrink-0 touch-none flex-col items-center justify-center gap-1 px-4 pb-1 pt-2 sm:px-5"
        >
          <span className="h-1.5 w-12 rounded-full bg-slate-300" />
          <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400">
            {expanded ? 'Pull down' : 'Pull up for all controls'}
          </span>
        </button>
      ) : (
        <div className="flex shrink-0 justify-center px-4 pt-2 sm:px-5">
          <span className="mb-1 h-1.5 w-10 rounded-full bg-slate-200" />
        </div>
      )}
      {(title || action) && (
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-2 sm:px-5">
          {title && <h2 className="text-base font-extrabold text-slate-900">{title}</h2>}
          {action}
        </div>
      )}
      <div className="rb-hide-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-2 sm:px-5">
        {children}
      </div>
    </section>
  )
}

export function Notice({ kind = 'info', children }) {
  const tones = {
    info: 'bg-amber-50 text-amber-900 border-amber-100',
    success: 'bg-emerald-50 text-emerald-800 border-emerald-100',
    error: 'bg-red-50 text-red-700 border-red-100',
  }
  return <div className={`rounded-xl border px-3 py-2.5 text-xs font-semibold ${tones[kind] || tones.info}`}>{children}</div>
}

/** Cancellation/decline messages are red; sent/started/completed are green. */
export function toastTone(message, explicitKind) {
  if (explicitKind) return explicitKind
  const text = String(message || '').toLowerCase()
  if (/cancel|declin|reject|error|fail|denied|unavailable|could not|blocked|expired/.test(text)) return 'error'
  if (/sent|online|accepted|started|complete|confirm|saved|submitted|updated|registered|ready|received/.test(text)) return 'success'
  return 'info'
}

/** Small auto-dismissing map toast, not a full-width notice rectangle. */
export function Toast({ message, kind, duration = 4000, onDismiss }) {
  const [visible, setVisible] = useState(Boolean(message))
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss
  const tone = toastTone(message, kind)

  useEffect(() => {
    setVisible(Boolean(message))
    if (!message) return undefined
    const timer = window.setTimeout(() => {
      setVisible(false)
      dismissRef.current?.()
    }, duration)
    return () => window.clearTimeout(timer)
  }, [message, duration])

  if (!visible || !message) return null

  const tones = {
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    error: 'border-red-200 bg-red-50 text-red-700',
    info: 'border-amber-200 bg-amber-50 text-amber-900',
  }
  const dotTones = {
    success: 'bg-emerald-500',
    error: 'bg-red-500',
    info: 'bg-amber-500',
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-2 text-[11px] font-extrabold shadow-float ${tones[tone] || tones.info}`}
    >
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotTones[tone] || dotTones.info}`} />
      <span className="max-w-[68vw] truncate">{message}</span>
      <button
        type="button"
        onClick={() => {
          setVisible(false)
          dismissRef.current?.()
        }}
        className="-mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full opacity-60 transition hover:bg-black/5 hover:opacity-100"
        aria-label="Dismiss message"
      >
        {tone === 'error' ? <X size={13} /> : <Check size={13} />}
      </button>
    </div>
  )
}

export function Field({ label, className = '', ...props }) {
  return (
    <label className="block">
      <span className="rb-label">{label}</span>
      <input {...props} className={`rb-input ${className}`} />
    </label>
  )
}

export function SectionTitle({ title, subtitle, right }) {
  return (
    <div className="mb-3 flex items-start justify-between gap-3">
      <div>
        <h2 className="text-base font-extrabold text-slate-900">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs font-medium text-slate-500">{subtitle}</p>}
      </div>
      {right}
    </div>
  )
}

export function IconLink({ to, label, icon: Icon = Settings }) {
  return (
    <Link
      to={to}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-amber-300 hover:text-amber-700"
      title={label}
      aria-label={label}
    >
      <Icon size={18} />
    </Link>
  )
}

export function SettingsLink() {
  return <IconLink to="/settings" label="Settings" icon={Settings} />
}

export function ProfileLink() {
  return <IconLink to="/profile" label="Profile and trip history" icon={UserRound} />
}

function timestampValue(value) {
  if (!value) return ''
  if (typeof value.toMillis === 'function') return String(value.toMillis())
  if (value instanceof Date) return String(value.getTime())
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? String(parsed) : String(value)
}

/** One-time, closeable alert shown to both sides when a trip starts. */
export function TripStartedAlert({ rideId, startedAt, title = 'Trip started', children, onClose }) {
  const key = `${rideId || ''}:${timestampValue(startedAt)}`
  const storageKey = `rb-trip-alert:${key}`
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!rideId || !startedAt || key.endsWith(':')) {
      setVisible(false)
      return
    }
    try {
      setVisible(window.sessionStorage.getItem(storageKey) !== 'seen')
    } catch {
      setVisible(true)
    }
  }, [key, rideId, startedAt, storageKey])

  function acknowledge() {
    try {
      window.sessionStorage.setItem(storageKey, 'seen')
    } catch {
      /* Private browsing can block storage; the alert still closes. */
    }
    setVisible(false)
    onClose?.()
  }

  return (
    <ModalDialog
      open={visible}
      onClose={acknowledge}
      eyebrow="Ride update"
      title={title}
    >
      <div className="flex items-start gap-3 rounded-2xl border border-amber-100 bg-amber-50 p-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white">
          <Check size={20} strokeWidth={3} />
        </span>
        <p className="pt-0.5 text-xs font-semibold leading-relaxed text-amber-900">
          Your route is now live on the map.
        </p>
      </div>
      {children && <div className="mt-3 text-sm font-medium text-slate-600">{children}</div>}
      <button type="button" onClick={acknowledge} data-autofocus className="rb-primary mt-4 w-full !min-h-[48px] !text-sm">
        Okay
      </button>
    </ModalDialog>
  )
}

/** One-time completion/cancellation confirmation, keyed by ride and status. */
export function RideEndedAlert({ rideId, status, reason, audience = 'rider', onClose }) {
  const key = `${rideId || ''}:${status || ''}`
  const storageKey = `rb-ride-ended:${key}`
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!rideId || !status || key.endsWith(':')) {
      setVisible(false)
      return
    }
    try {
      setVisible(window.sessionStorage.getItem(storageKey) !== 'seen')
    } catch {
      setVisible(true)
    }
  }, [key, rideId, status, storageKey])

  function acknowledge() {
    try {
      window.sessionStorage.setItem(storageKey, 'seen')
    } catch {
      /* Storage can be blocked; the dialog still closes. */
    }
    setVisible(false)
    onClose?.()
  }

  const cancelled = status === 'cancelled' || status === 'rejected'
  const driver = audience === 'driver'
  const title = cancelled ? 'Request ended' : driver ? 'Job complete' : 'Ride complete'
  const message = reason
    || (cancelled
      ? driver
        ? 'This request is closed. You are available for the next one.'
        : 'This request is closed. You can request another ride whenever you are ready.'
      : driver
        ? 'Job complete. Thanks for driving with RoadBeacon.'
        : 'Thanks for riding with RoadBeacon.')

  return (
    <ModalDialog
      open={visible}
      onClose={acknowledge}
      eyebrow="Ride update"
      title={title}
    >
      <div className={`flex items-start gap-3 rounded-2xl border p-3 ${cancelled ? 'border-red-100 bg-red-50' : 'border-emerald-100 bg-emerald-50'}`}>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white ${cancelled ? 'bg-red-500' : 'bg-emerald-500'}`}>
          {cancelled ? <X size={20} strokeWidth={3} /> : <Check size={20} strokeWidth={3} />}
        </span>
        <p className={`pt-0.5 text-xs font-semibold leading-relaxed ${cancelled ? 'text-red-800' : 'text-emerald-800'}`}>{message}</p>
      </div>
      <button type="button" onClick={acknowledge} data-autofocus className="rb-primary mt-4 w-full !min-h-[48px] !text-sm">
        Done
      </button>
    </ModalDialog>
  )
}

export function DriverCard({ name, phone, plate, rideType, eta }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-700" aria-hidden="true">
        <Car size={26} strokeWidth={2} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-extrabold text-slate-900">{name || 'Your driver'}</p>
        <p className="truncate text-[11px] font-semibold text-slate-500">
          {plate || 'RoadBeacon'} · {rideType || 'Ride'}
          {eta != null ? ` · ≈${eta} min away` : ''}
        </p>
        {phone && (
          <a href={`tel:${String(phone).replace(/[^+\d]/g, '')}`} className="mt-1 inline-block text-[11px] font-extrabold text-amber-700">
            Call driver
          </a>
        )}
      </div>
    </div>
  )
}
