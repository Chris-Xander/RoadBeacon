import { useMemo, useState } from 'react'
import { Check, ChevronDown, MapPin, Search, X } from 'lucide-react'
import { searchPlaces } from '../../services/placeService'
import { ChoiceTile } from './primitives'

export function toRoutePoint(place) {
  if (!place) return null
  const latitude = Number(place.location?.latitude ?? place.latitude)
  const longitude = Number(place.location?.longitude ?? place.longitude)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  return {
    id: place.id || place.name,
    name: place.name || 'Pinned point',
    latitude,
    longitude,
  }
}

/** Tappable place picker with fuzzy suggestions — no native select. */
export default function PlacePicker({
  label,
  value,
  onChange,
  places = [],
  compact = false,
  limit = 5,
  allowPin = false,
  onPickOnMap,
  tone = 'amber',
}) {
  const [open, setOpen] = useState(false)
  const [term, setTerm] = useState('')
  const suggestions = useMemo(() => searchPlaces(places, term).slice(0, limit), [places, term, limit])

  function choose(place) {
    const point = toRoutePoint(place)
    if (!point) return
    onChange(point)
    setOpen(false)
    setTerm('')
  }

  return (
    <div>
      <span className="rb-label">{label}</span>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border-2 px-3 text-left transition ${
          open ? 'border-amber-400 bg-amber-50' : 'border-slate-100 bg-slate-50 hover:border-amber-200'
        }`}
      >
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone === 'green' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
          <MapPin size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-slate-900">{value?.name || `Choose ${label.toLowerCase()}`}</span>
          {!compact && <span className="block truncate text-[10px] font-medium text-slate-400">Tap to search campus places</span>}
        </span>
        {open ? <X size={16} className="shrink-0 text-slate-500" /> : <ChevronDown size={16} className="shrink-0 text-slate-500" />}
      </button>

      {open && (
        <div className="mt-2 rounded-xl border border-amber-100 bg-white p-2 shadow-sm">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Search halls, gates, landmarks…"
              className="rb-input min-h-[46px] py-2 pl-9 text-sm"
            />
          </div>
          <div className="rb-hide-scrollbar mt-2 max-h-56 space-y-1.5 overflow-y-auto">
            {suggestions.length === 0 && (
              <p className="px-2 py-3 text-center text-xs font-medium text-slate-500">No matching places yet.</p>
            )}
            {suggestions.map((place) => {
              const selected = value?.id === place.id
              return (
                <ChoiceTile
                  key={place.id}
                  compact
                  selected={selected}
                  icon={selected ? Check : MapPin}
                  title={place.name}
                  subtitle={place.category || 'UG place'}
                  onClick={() => choose(place)}
                />
              )
            })}
          </div>
          {allowPin && onPickOnMap && (
            <button
              type="button"
              onClick={() => {
                onPickOnMap()
                setOpen(false)
              }}
              className="mt-2 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 text-xs font-extrabold text-white"
            >
              <MapPin size={15} /> Pick this point on the map
            </button>
          )}
        </div>
      )}
    </div>
  )
}
