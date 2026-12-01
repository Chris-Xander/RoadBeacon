import { Link } from 'react-router-dom'
import { MapPin } from 'lucide-react'
import { Brand } from '../components/ui/primitives'

export default function NotFound() {
  return (
    <main className="grid min-h-[100dvh] place-items-center bg-canvas px-4 py-10 text-center">
      <div className="rb-card w-full max-w-md p-8">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
          <MapPin size={26} />
        </div>
        <p className="mt-5 text-xs font-extrabold uppercase tracking-[0.2em] text-amber-700">Off the map</p>
        <h1 className="mt-2 text-4xl font-black text-slate-900">404</h1>
        <p className="mt-2 text-sm font-medium text-slate-500">This page does not exist on RoadBeacon.</p>
        <div className="mt-6 flex justify-center"><Brand /></div>
        <Link to="/" className="rb-primary mt-6 w-full">Go home</Link>
        <p className="mt-4 text-xs font-semibold text-slate-400">Looking for admin? The console is at <code className="rounded bg-amber-50 px-1.5 py-0.5 font-bold text-amber-800">/#/admin</code>.</p>
      </div>
    </main>
  )
}
