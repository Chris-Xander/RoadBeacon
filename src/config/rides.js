import { Bus, Car, Users } from 'lucide-react'

export const DEFAULT_ORIGIN = {
  id: 'commonwealth_hall',
  name: 'Commonwealth Hall',
  latitude: 5.6501,
  longitude: -0.1874,
}

export const DEFAULT_DESTINATION = {
  id: 'main_campus_gate',
  name: 'Main Campus Gate',
  latitude: 5.6494,
  longitude: -0.1867,
}

export const RIDE_OPTIONS = [
  {
    id: 'shuttle',
    title: 'Shuttle',
    subtitle: 'Per seat · driver picks you up',
    price: 'GHS 3.50',
    icon: Bus,
    mode: 'shared',
    types: ['shuttle'],
    verb: 'Request shuttle',
  },
  {
    id: 'shared',
    title: 'Shared cab',
    subtitle: '1 seat · fixed fare',
    price: 'GHS 5.00',
    icon: Users,
    mode: 'shared',
    types: ['cab', 'campus_mobility'],
    verb: 'Request shared cab',
  },
  {
    id: 'solo',
    title: 'Solo cab',
    subtitle: 'Exclusive · flat fare',
    price: 'GHS 15.00',
    icon: Car,
    mode: 'solo',
    types: ['cab'],
    verb: 'Request solo cab',
  },
]

export function findRideOption(id) {
  return RIDE_OPTIONS.find((option) => option.id === id) || RIDE_OPTIONS[1]
}

export function placeToPoint(place) {
  if (!place) return null
  const location = place.location || place
  const latitude = Number(location.latitude ?? location.lat)
  const longitude = Number(location.longitude ?? location.lng)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  return {
    id: place.id || place.placeId || place.name,
    name: place.name,
    latitude,
    longitude,
  }
}
