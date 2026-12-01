// Local, unverified campus loop used for the RoadBeacon demo. It exists so the
// pilot never draws vehicles or routes through buildings. A production build
// should replace it with an authenticated road graph / map-matching service.
export const CAMPUS_ROAD_LOOP = Object.freeze([
  { latitude: 5.64888, longitude: -0.18462 },
  { latitude: 5.64958, longitude: -0.18696 },
  { latitude: 5.64986, longitude: -0.18735 },
  { latitude: 5.65004, longitude: -0.18756 },
  { latitude: 5.65036, longitude: -0.18712 },
  { latitude: 5.65014, longitude: -0.18635 },
  { latitude: 5.65077, longitude: -0.18618 },
  { latitude: 5.65116, longitude: -0.18724 },
  { latitude: 5.65154, longitude: -0.18601 },
])

const LOOP = CAMPUS_ROAD_LOOP
const FALLBACK = LOOP[0]

function distance(a, b) {
  const dLat = Number(b.latitude) - Number(a.latitude)
  const dLng = Number(b.longitude) - Number(a.longitude)
  return Math.hypot(dLat, dLng)
}

/** Project any point onto the nearest segment of the campus road loop. */
export function snapToCampusRoad(point) {
  if (!point || !Number.isFinite(Number(point.latitude)) || !Number.isFinite(Number(point.longitude))) {
    return { ...FALLBACK, segmentIndex: 0, ratio: 0 }
  }

  const raw = { latitude: Number(point.latitude), longitude: Number(point.longitude) }
  let best = { point: FALLBACK, segmentIndex: 0, ratio: 0, distance: Infinity }

  for (let index = 0; index < LOOP.length; index += 1) {
    const start = LOOP[index]
    const end = LOOP[(index + 1) % LOOP.length]
    const deltaLat = end.latitude - start.latitude
    const deltaLng = end.longitude - start.longitude
    const lengthSquared = deltaLat * deltaLat + deltaLng * deltaLng
    if (!lengthSquared) continue

    const ratio = Math.max(0, Math.min(1, (
      (raw.latitude - start.latitude) * deltaLat
      + (raw.longitude - start.longitude) * deltaLng
    ) / lengthSquared))
    const projected = {
      latitude: start.latitude + deltaLat * ratio,
      longitude: start.longitude + deltaLng * ratio,
    }
    const gap = distance(raw, projected)
    if (gap < best.distance) {
      best = { point: projected, segmentIndex: index, ratio, distance: gap }
    }
  }

  return {
    latitude: best.point.latitude,
    longitude: best.point.longitude,
    segmentIndex: best.segmentIndex,
    ratio: best.ratio,
  }
}

function addUnique(points, point) {
  const last = points[points.length - 1]
  if (!last || distance(last, point) > 0.0000005) points.push(point)
  return points
}

function pathLength(points) {
  let total = 0
  for (let index = 1; index < points.length; index += 1) total += distance(points[index - 1], points[index])
  return total
}

function traverse(start, end, forward) {
  const points = [{ latitude: start.latitude, longitude: start.longitude }]
  let cursor = start.segmentIndex
  let guard = 0

  while (cursor !== end.segmentIndex && guard < LOOP.length + 1) {
    if (forward) {
      cursor = (cursor + 1) % LOOP.length
      addUnique(points, LOOP[cursor])
    } else {
      cursor = (cursor - 1 + LOOP.length) % LOOP.length
      addUnique(points, LOOP[(cursor + 1) % LOOP.length])
    }
    guard += 1
  }

  addUnique(points, { latitude: end.latitude, longitude: end.longitude })
  return points
}

/** Shortest path along the demo road loop between two arbitrary map points. */
export function roadPathBetween(from, to) {
  const start = snapToCampusRoad(from)
  const end = snapToCampusRoad(to)
  if (start.segmentIndex === end.segmentIndex) {
    return [
      { latitude: start.latitude, longitude: start.longitude },
      { latitude: end.latitude, longitude: end.longitude },
    ]
  }
  const forward = traverse(start, end, true)
  const backward = traverse(start, end, false)
  return pathLength(forward) <= pathLength(backward) ? forward : backward
}
