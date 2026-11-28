import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  GeolocateControl,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useAuth } from '../context/AppContext'
import { subscribeLiveLocations, subscribeRiderPings } from '../services/locationService'
import { searchPlaces, subscribePlaces, suggestPlace } from '../services/placeService'
import { subscribeActiveShuttleRuns } from '../services/routeService'

const MAP_STYLE = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
}

function makeMarker(background, glyph, size = 30) {
  const element = document.createElement('div')
  element.style.cssText = [
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'border-radius:9999px',
    'color:white',
    'font-size:14px',
    'font-weight:700',
    'box-shadow:0 2px 8px rgba(15,23,42,.35)',
    'border:2px solid white',
    `width:${size}px`,
    `height:${size}px`,
    `background:${background}`,
  ].join(';')
  element.textContent = glyph
  return element
}

export default function MapScreen() {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const markersRef = useRef([])
  const [mapReady, setMapReady] = useState(false)
  const [vehicles, setVehicles] = useState([])
  const [pings, setPings] = useState([])
  const [runs, setRuns] = useState([])
  const [places, setPlaces] = useState([])
  const [search, setSearch] = useState('')
  const [selectedPoint, setSelectedPoint] = useState(null)
  const [placeName, setPlaceName] = useState('')
  const [message, setMessage] = useState('')
  const { user, logout } = useAuth()

  useEffect(() => {
    if (!containerRef.current) return undefined

    const map = new MapLibreMap({
      container: containerRef.current,
      style: MAP_STYLE,
      center: [-0.1874, 5.6501],
      zoom: 14,
    })
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    map.addControl(new GeolocateControl({ trackUserLocation: true }), 'top-right')
    map.on('click', (event) => {
      setSelectedPoint({ latitude: event.lngLat.lat, longitude: event.lngLat.lng })
      setMessage('')
    })
    mapRef.current = map
    map.on('load', () => setMapReady(true))

    return () => {
      markersRef.current.forEach((marker) => marker.remove())
      markersRef.current = []
      map.remove()
      mapRef.current = null
      setMapReady(false)
    }
  }, [])

  useEffect(() => {
    const unsubscribers = [
      subscribeLiveLocations(setVehicles),
      subscribeRiderPings(setPings),
      subscribeActiveShuttleRuns(setRuns),
      subscribePlaces(setPlaces),
    ]
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
  }, [])

  const myPings = useMemo(
    () => pings.filter((ping) => ping.passengerId === user?.uid),
    [pings, user?.uid],
  )
  const visiblePlaces = useMemo(() => searchPlaces(places, search), [places, search])

  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map) return

    markersRef.current.forEach((marker) => marker.remove())
    const markers = []

    visiblePlaces.forEach((place) => {
      const location = place.location || {}
      if (location.latitude == null || location.longitude == null) return
      const marker = new Marker({ element: makeMarker('#64748b', '·', 14) })
        .setLngLat([location.longitude, location.latitude])
        .setPopup(new Popup({ content: `${place.name}${place.verified ? '' : ' (unverified)'}` }))
        .addTo(map)
      markers.push(marker)
    })

    vehicles.forEach((vehicle) => {
      const color = vehicle.vehicleType === 'shuttle' ? '#0f766e' : '#2563eb'
      const marker = new Marker({ element: makeMarker(color, vehicle.vehicleType === 'shuttle' ? 'S' : 'C') })
        .setLngLat([vehicle.longitude, vehicle.latitude])
        .setPopup(new Popup({ content: `Vehicle · ${vehicle.vehicleType || 'cab'}` }))
        .addTo(map)
      markers.push(marker)
    })

    myPings.forEach((ping) => {
      const origin = ping.origin || {}
      if (origin.latitude == null || origin.longitude == null) return
      const marker = new Marker({ element: makeMarker('#d97706', 'You') })
        .setLngLat([origin.longitude, origin.latitude])
        .addTo(map)
      markers.push(marker)
    })

    runs.forEach((run) => {
      const destination = run.destinationMarker || {}
      if (destination.latitude == null || destination.longitude == null) return
      const marker = new Marker({ element: makeMarker('#7c3aed', '🚌', 34) })
        .setLngLat([destination.longitude, destination.latitude])
        .setPopup(new Popup({ content: `Bus destination · ${destination.name || ''}` }))
        .addTo(map)
      markers.push(marker)
    })

    if (selectedPoint) {
      const marker = new Marker({ element: makeMarker('#dc2626', '+') })
        .setLngLat([selectedPoint.longitude, selectedPoint.latitude])
        .addTo(map)
      markers.push(marker)
    }

    markersRef.current = markers
  }, [mapReady, visiblePlaces, vehicles, myPings, runs, selectedPoint])

  async function handleSuggestPlace(event) {
    event.preventDefault()
    if (!selectedPoint || !placeName.trim()) return
    setMessage('')
    try {
      await suggestPlace({
        name: placeName.trim(),
        latitude: selectedPoint.latitude,
        longitude: selectedPoint.longitude,
      })
      setPlaceName('')
      setSelectedPoint(null)
      setMessage('Place suggested for admin review.')
    } catch (error) {
      setMessage(error.message || 'Could not suggest place.')
    }
  }

  return (
    <main className="relative h-screen w-screen">
      <div ref={containerRef} className="h-full w-full" />

      <div className="absolute left-4 top-4 z-10 w-72 space-y-2 rounded-xl bg-white/95 p-4 shadow">
        <div className="flex items-center justify-between">
          <Link to={user?.role === 'driver' ? '/driver' : '/rider'} className="text-sm font-semibold text-beacon-700">
            ← Back
          </Link>
          <button onClick={logout} className="text-xs font-semibold text-slate-500 hover:text-slate-900">Sign out</button>
        </div>
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search UG places…"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <p className="text-xs text-slate-500">{visiblePlaces.length} places · {vehicles.length} live vehicles</p>
      </div>

      {selectedPoint && (
        <form onSubmit={handleSuggestPlace} className="absolute bottom-6 left-1/2 z-10 w-[min(90vw,380px)] -translate-x-1/2 space-y-2 rounded-xl bg-white p-4 shadow-lg">
          <p className="text-xs text-slate-500">
            {selectedPoint.latitude.toFixed(5)}, {selectedPoint.longitude.toFixed(5)}
          </p>
          <input
            value={placeName}
            onChange={(event) => setPlaceName(event.target.value)}
            placeholder="Name this place"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" disabled={!placeName.trim()} className="w-full rounded-lg bg-beacon-700 py-2 text-sm font-semibold text-white disabled:opacity-60">
            Suggest place
          </button>
        </form>
      )}

      {message && (
        <p className="absolute bottom-6 right-4 z-10 rounded-lg bg-white px-4 py-2 text-sm text-slate-700 shadow">{message}</p>
      )}
    </main>
  )
}
