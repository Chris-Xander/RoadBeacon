import { useEffect, useMemo, useRef, useState } from 'react'
import {
  GeolocateControl,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import {
  roadPathBetween,
  snapToCampusRoad,
} from '../../config/campusRoads'

// Marker glyphs are original inline SVG shapes (CC0-style simple geometry) drawn
// inside MapLibre's native marker layer. This keeps the pilot offline-capable
// and licence-safe; a GLB/Three.js or public road-service upgrade is documented
// in PROJECT_DOCUMENTATION.md as deferred.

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

const DEFAULT_CENTER = [-0.1874, 5.6501]
const SVG_NS = 'http://www.w3.org/2000/svg'

function svgElement(tag, attributes = {}) {
  const element = document.createElementNS(SVG_NS, tag)
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)))
  return element
}

function carSvg(size = 22) {
  const svg = svgElement('svg', {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.9,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  })
  svg.appendChild(svgElement('path', { d: 'M4.5 15.5h15l-1.4-5.1A2.2 2.2 0 0 0 16 8.8H8a2.2 2.2 0 0 0-2.1 1.6L4.5 15.5Z' }))
  svg.appendChild(svgElement('path', { d: 'M6.5 12h11M4.5 15.5v2M19.5 15.5v2' }))
  svg.appendChild(svgElement('circle', { cx: 7.5, cy: 17.5, r: 1.35, fill: 'currentColor', stroke: 'none' }))
  svg.appendChild(svgElement('circle', { cx: 16.5, cy: 17.5, r: 1.35, fill: 'currentColor', stroke: 'none' }))
  return svg
}

function busSvg(size = 22) {
  const svg = svgElement('svg', {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.9,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  })
  svg.appendChild(svgElement('rect', { x: 4.5, y: 3.5, width: 15, height: 14, rx: 2.5 }))
  svg.appendChild(svgElement('path', { d: 'M4.5 10h15M8 17.5v2M16 17.5v2' }))
  svg.appendChild(svgElement('path', { d: 'M8 6.5h3M13 6.5h3' }))
  svg.appendChild(svgElement('circle', { cx: 8, cy: 16, r: 1, fill: 'currentColor', stroke: 'none' }))
  svg.appendChild(svgElement('circle', { cx: 16, cy: 16, r: 1, fill: 'currentColor', stroke: 'none' }))
  return svg
}

function pinSvg(size = 21) {
  const svg = svgElement('svg', {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 2,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  })
  svg.appendChild(svgElement('path', { d: 'M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z' }))
  svg.appendChild(svgElement('circle', { cx: 12, cy: 10, r: 2.4 }))
  return svg
}

function makeMarker({
  background,
  glyph,
  svg,
  size = 38,
  pulse = false,
  staticMarker = false,
  kind = '',
  label = '',
  labelTone = 'dark',
}) {
  const element = document.createElement('div')
  element.className = `rb-map-marker${pulse ? ' rb-map-marker--pulse' : ''}${staticMarker ? ' rb-map-marker--static' : ''}${kind ? ` rb-map-marker--${kind}` : ''}`
  element.style.width = `${size}px`
  element.style.height = `${size}px`
  element.style.setProperty('--rb-marker-color', background)
  element.style.fontSize = size <= 20 ? '10px' : size <= 28 ? '13px' : '17px'

  if (svg) {
    element.appendChild(svg(Math.max(14, Math.round(size * 0.52))))
  } else if (glyph != null) {
    const dot = document.createElement('span')
    dot.className = 'rb-map-marker__glyph'
    dot.textContent = glyph
    element.appendChild(dot)
  }

  if (label) {
    const badge = document.createElement('span')
    badge.className = `rb-map-marker__label rb-map-marker__label--${labelTone}`
    badge.textContent = label
    element.appendChild(badge)
  }

  return element
}

function popupElement(text) {
  const element = document.createElement('div')
  element.className = 'rb-map-popup'
  element.textContent = text
  return element
}

function isShuttle(vehicle) {
  return String(vehicle?.vehicleType || vehicle?.type || '').toLowerCase().includes('shuttle')
}

function coordinates(item) {
  const latitude = Number(item?.latitude ?? item?.location?.latitude ?? item?.lat)
  const longitude = Number(item?.longitude ?? item?.location?.longitude ?? item?.lng)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  return { latitude, longitude }
}

/**
 * Full-screen MapLibre canvas shared by the rider, driver and map screens.
 * Driver markers appear only at the exact live GPS positions broadcast by
 * authenticated drivers. There is no synthetic position or map animation: a
 * stationary GPS broadcast stays stationary, and movement comes from the device.
 */
export default function MapCanvas({
  center = DEFAULT_CENTER,
  zoom = 14,
  liveVehicles = [],
  onlineVehicles = [],
  pings = [],
  runs = [],
  places = [],
  routeOrigin = null,
  routeDestination = null,
  showRoute = false,
  selectedPoint = null,
  onMapClick,
  onVehicleClick,
  onPlaceClick,
  focusVehicleId = '',
  focusPingId = '',
  focusToken = 0,
  showPlaces = false,
  showControls = true,
  className = '',
  children,
}) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const markersRef = useRef(new Map())
  const reducedMotionRef = useRef(false)
  const onMapClickRef = useRef(onMapClick)
  const onVehicleClickRef = useRef(onVehicleClick)
  const onPlaceClickRef = useRef(onPlaceClick)
  onMapClickRef.current = onMapClick
  onVehicleClickRef.current = onVehicleClick
  onPlaceClickRef.current = onPlaceClick

  const [mapReady, setMapReady] = useState(false)

  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const update = () => { reducedMotionRef.current = Boolean(query?.matches) }
    update()
    query?.addEventListener?.('change', update)
    return () => query?.removeEventListener?.('change', update)
  }, [])

  useEffect(() => {
    if (!containerRef.current) return undefined

    const map = new MapLibreMap({
      container: containerRef.current,
      style: MAP_STYLE,
      center,
      zoom,
      attributionControl: true,
    })
    if (showControls) {
      map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
      map.addControl(new GeolocateControl({ trackUserLocation: true }), 'top-right')
    }
    const handleClick = (event) => {
      onMapClickRef.current?.({ latitude: event.lngLat.lat, longitude: event.lngLat.lng })
    }
    map.on('click', handleClick)
    map.on('load', () => setMapReady(true))
    mapRef.current = map

    return () => {
      map.off('click', handleClick)
      markersRef.current.forEach(({ marker }) => marker.remove())
      markersRef.current = new Map()
      map.remove()
      mapRef.current = null
      setMapReady(false)
    }
    // Mount-only: the map instance should not be recreated on data updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A driver marker is shown only when all three facts are true: the vehicle is
  // online in Firestore, its assigned driver account matches the RTDB writer,
  // and a real GPS coordinate was broadcast. Missing/old demo points are hidden.
  const mapVehicles = useMemo(() => {
    const onlineById = new Map(onlineVehicles.map((item) => [String(item.id || ''), item]))

    return liveVehicles.flatMap((live) => {
      const id = String(live?.vehicleId || live?.id || '')
      if (!id || live?.demo === true) return []

      const online = onlineById.get(id)
      if (!online || online.status !== 'online' || !online.driverId) return []
      if (!live.driverId || live.driverId !== online.driverId) return []

      const livePoint = coordinates(live)
      if (!livePoint) return []

      return [{
        ...online,
        ...live,
        id,
        vehicleId: id,
        vehicleType: live.vehicleType || online.type || online.vehicleType || 'cab',
        latitude: livePoint.latitude,
        longitude: livePoint.longitude,
      }]
    })
  }, [liveVehicles, onlineVehicles])

  const visiblePlaces = useMemo(() => (showPlaces ? places : []), [places, showPlaces])

  // Route line follows the same road loop instead of cutting across campus.
  const routeFeature = useMemo(() => {
    if (!showRoute) return null
    const origin = coordinates(routeOrigin)
    const destination = coordinates(routeDestination)
    if (!origin || !destination) return null
    // Start and end at the nearest road stations so the route overlay follows
    // the local loop; the real place markers remain at their exact known points.
    const points = roadPathBetween(snapToCampusRoad(origin), snapToCampusRoad(destination))
    const deduped = points.filter((point, index) => (
      index === 0 || Math.abs(point.latitude - points[index - 1].latitude) > 0.0000005
        || Math.abs(point.longitude - points[index - 1].longitude) > 0.0000005
    ))
    return {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: deduped.map((point) => [point.longitude, point.latitude]),
      },
    }
  }, [showRoute, routeOrigin, routeDestination])

  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map) return
    const sourceId = 'rb-route'
    const layerId = 'rb-route-line'
    const clear = () => {
      if (map.getLayer(layerId)) map.removeLayer(layerId)
      if (map.getSource(sourceId)) map.removeSource(sourceId)
    }

    if (!routeFeature) {
      clear()
      return
    }

    const data = { type: 'FeatureCollection', features: [routeFeature] }
    if (map.getSource(sourceId)) {
      map.getSource(sourceId).setData(data)
      return
    }

    map.addSource(sourceId, { type: 'geojson', data })
    map.addLayer({
      id: layerId,
      type: 'line',
      source: sourceId,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#f59e0b',
        'line-width': 5,
        'line-opacity': 0.85,
        'line-dasharray': [1, 1.2],
      },
    })
  }, [mapReady, routeFeature])

  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map) return

    const markers = markersRef.current
    const seen = new Set()

    function syncMarker(key, kind, coords, createElement, popupText, onClick, signature = '') {
      seen.add(key)
      let entry = markers.get(key)
      if (!entry || entry.kind !== kind || (signature && entry.signature !== signature)) {
        entry?.marker.remove()
        const element = createElement()
        const marker = new Marker({ element }).setLngLat([coords.longitude, coords.latitude]).addTo(map)
        if (popupText) marker.setPopup(new Popup({ offset: 18 }).setDOMContent(popupElement(popupText)))
        markers.set(key, { marker, kind, element, signature })
        entry = markers.get(key)
      } else {
        entry.marker.setLngLat([coords.longitude, coords.latitude])
      }
      entry.element.onclick = onClick
        ? (event) => {
            event.stopPropagation()
            onClick()
          }
        : null
    }

    visiblePlaces.forEach((place) => {
      const coords = coordinates(place.location || place)
      if (!coords) return
      syncMarker(
        `place:${place.id || place.name}`,
        'place',
        coords,
        () => makeMarker({ background: '#64748b', glyph: '•', size: 18, staticMarker: true, kind: 'place' }),
        `${place.name}${place.verified ? '' : ' (unverified)'}`,
        onPlaceClick ? () => onPlaceClickRef.current?.(place) : undefined,
      )
    })

    mapVehicles.forEach((vehicle) => {
      const coords = { latitude: vehicle.latitude, longitude: vehicle.longitude }
      const shuttle = isShuttle(vehicle)
      syncMarker(
        `vehicle:${vehicle.id}`,
        'vehicle',
        coords,
        () => makeMarker({
          background: shuttle ? '#b45309' : '#f59e0b',
          svg: shuttle ? busSvg : carSvg,
          size: 44,
          pulse: vehicle.id === focusVehicleId,
          kind: 'vehicle',
          label: vehicle.id === focusVehicleId ? 'YOUR DRIVER' : (vehicle.registration || 'DRIVER').slice(0, 10),
          labelTone: 'amber',
        }),
        `${shuttle ? 'Shuttle' : 'Cab'} · ${vehicle.registration || vehicle.id} · live GPS`,
        onVehicleClick ? () => onVehicleClickRef.current?.(vehicle) : undefined,
        `${shuttle}:${vehicle.registration || ''}:${vehicle.id === focusVehicleId}`,
      )
    })

    pings.forEach((ping, index) => {
      const rawCoords = coordinates(ping.origin)
      if (!rawCoords) return
      const coords = snapToCampusRoad(rawCoords)
      const minimal = ping.minimal === true || String(ping.vehicleType || '').toLowerCase() === 'shuttle'
      syncMarker(
        `ping:${ping.rideId || index}`,
        'ping',
        coords,
        () => makeMarker({
          background: minimal ? '#f59e0b' : '#dc2626',
          glyph: minimal ? '•' : undefined,
          svg: minimal ? undefined : pinSvg,
          size: minimal ? 20 : 46,
          pulse: true,
          staticMarker: true,
          label: minimal ? '' : 'RIDER HERE',
          labelTone: 'red',
        }),
        minimal
          ? `Shuttle rider · ${ping.passengerName || 'rider'}`
          : `Pickup · ${ping.passengerName || 'rider'}`,
        undefined,
        `${minimal}:${ping.passengerName || ''}:${ping.rideId || index}`,
      )
    })

    runs.forEach((run, index) => {
      const rawCoords = coordinates(run.destinationMarker)
      if (!rawCoords) return
      const coords = snapToCampusRoad(rawCoords)
      syncMarker(
        `run:${run.runId || run.id || index}`,
        'run',
        coords,
        () => makeMarker({ background: '#1e293b', glyph: '🚌', size: 42, staticMarker: true }),
        `Bus destination · ${run.destinationMarker?.name || ''}`,
        undefined,
      )
    })

    if (selectedPoint) {
      const coords = coordinates(selectedPoint)
      if (coords) {
        syncMarker(
          'point',
          'point',
          coords,
          () => makeMarker({ background: '#dc2626', glyph: '+', size: 34, staticMarker: true }),
          'Selected point',
          undefined,
        )
      } else {
        seen.add('point')
      }
    }

    markers.forEach((entry, key) => {
      if (!seen.has(key)) {
        entry.marker.remove()
        markers.delete(key)
      }
    })
  }, [mapReady, visiblePlaces, mapVehicles, pings, runs, selectedPoint, focusVehicleId, onVehicleClick, onPlaceClick])

  // Bring the vehicle and its pickup ping into view when a ride becomes active.
  const focusKey = `${focusPingId}:${focusVehicleId}:${focusToken}`
  useEffect(() => {
    const map = mapRef.current
    if (!map || !focusPingId) return
    const ping = pings.find((item) => item.rideId === focusPingId)
    const pingCoords = coordinates(ping?.origin)
    if (!pingCoords) return

    const vehicleCoords = coordinates(mapVehicles.find((item) => item.id === focusVehicleId))
    const mapCenter = vehicleCoords
      ? [(pingCoords.longitude + vehicleCoords.longitude) / 2, (pingCoords.latitude + vehicleCoords.latitude) / 2]
      : [pingCoords.longitude, pingCoords.latitude]
    map.easeTo({ center: mapCenter, zoom: 15, duration: reducedMotionRef.current ? 0 : 900 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, mapReady])

  return (
    <div className={`relative h-full w-full overflow-hidden bg-stone-100 ${className}`}>
      <div ref={containerRef} className="absolute inset-0" />
      <div className="rb-overlay">{children}</div>
    </div>
  )
}
