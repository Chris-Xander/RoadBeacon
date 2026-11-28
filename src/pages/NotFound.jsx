import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-4 text-center">
      <div>
        <h1 className="text-4xl font-bold text-slate-900">404</h1>
        <p className="mt-2 text-slate-600">This page does not exist.</p>
        <Link to="/" className="mt-6 inline-block rounded-lg bg-beacon-700 px-5 py-3 font-semibold text-white">
          Go home
        </Link>
      </div>
    </main>
  )
}
