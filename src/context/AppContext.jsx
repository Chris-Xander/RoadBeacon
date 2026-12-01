import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import * as authService from '../services/authService'

const AppContext = createContext(null)

export function AppProvider({ children }) {
  const [user, setUser] = useState(null)
  const [authChecked, setAuthChecked] = useState(false)

  useEffect(() => {
    let unsubscribe = () => {}
    let active = true

    authService
      .onAuthChange((session) => {
        if (!active) return
        setUser(session)
        setAuthChecked(true)
      })
      .then((stop) => {
        if (active) unsubscribe = stop
        else stop()
      })
      .catch((error) => {
        console.error('Failed to listen for auth changes', error)
        if (active) setAuthChecked(true)
      })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const refreshSession = useCallback(async () => {
    const session = await authService.refreshSession()
    setUser(session)
    setAuthChecked(true)
    return session
  }, [])

  const logout = useCallback(async () => {
    await authService.logout()
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({ user, authChecked, refreshSession, logout }),
    [user, authChecked, refreshSession, logout],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useAuth() {
  const context = useContext(AppContext)
  if (!context) {
    throw new Error('useAuth must be used inside AppProvider')
  }
  return context
}
