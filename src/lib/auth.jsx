import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

const AuthContext = createContext(null)

async function postAuth(payload) {
  const res = await fetch('/api/auth', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Request failed')
  return data
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [emailCode, setEmailCode] = useState(false) // the shop can send codes by email

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/auth', { credentials: 'same-origin' })
      if (!res.ok) { setUser(null); return }
      const data = await res.json()
      setUser(data.user || null)
      setEmailCode(Boolean(data.emailCode))
    } catch {
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const signup = useCallback(async (fields) => {
    const data = await postAuth({ action: 'signup', ...fields })
    if (data.user) setUser(data.user)
    return data
  }, [])

  const login = useCallback(async ({ email, password }) => {
    const data = await postAuth({ action: 'login', email, password })
    setUser(data.user)
    return data.user
  }, [])

  const sendWhatsAppOtp = useCallback(async (phone) => postAuth({ action: 'send-whatsapp-otp', phone }), [])

  const verifyWhatsAppOtp = useCallback(async (fields) => {
    const data = await postAuth({ action: 'verify-whatsapp-otp', ...fields })
    if (data.user) setUser(data.user)
    return data
  }, [])

  const logout = useCallback(async () => {
    await postAuth({ action: 'logout' })
    setUser(null)
  }, [])

  const saveAddress = useCallback(async (fields) => {
    const data = await postAuth({ action: 'save-address', ...fields })
    setUser(data.user)
    return data.user
  }, [])

  const deleteAddress = useCallback(async (id) => {
    const data = await postAuth({ action: 'delete-address', id })
    setUser(data.user)
    return data.user
  }, [])

  const setDefaultAddress = useCallback(async (id) => {
    const data = await postAuth({ action: 'set-default-address', id })
    setUser(data.user)
    return data.user
  }, [])

  const value = useMemo(() => ({
    user,
    isAdmin: user?.role === 'admin',
    loading,
    emailCode,
    signup,
    login,
    sendWhatsAppOtp,
    verifyWhatsAppOtp,
    logout,
    saveAddress,
    deleteAddress,
    setDefaultAddress,
    refresh,
  }), [user, loading, emailCode, signup, login, sendWhatsAppOtp, verifyWhatsAppOtp, logout, saveAddress, deleteAddress, setDefaultAddress, refresh])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
