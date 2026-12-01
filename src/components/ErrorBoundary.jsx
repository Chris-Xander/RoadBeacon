import { Component } from 'react'

export default class ErrorBoundary extends Component {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, info) {
    console.error('RoadBeacon hit an unexpected error', error, info)
  }

  handleReset = () => this.setState({ hasError: false })

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <div
        role="alert"
        className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-6 text-center"
      >
        <h1 className="text-2xl font-bold text-slate-900">Something went wrong</h1>
        <p className="mt-2 max-w-md text-sm text-slate-600">
          RoadBeacon hit an unexpected error. Try again, and reload the page if the problem continues.
        </p>
        <button
          type="button"
          onClick={this.handleReset}
          className="mt-6 rounded-lg bg-beacon-700 px-6 py-3 font-semibold text-white hover:bg-beacon-800"
        >
          Reset
        </button>
      </div>
    )
  }
}
