import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabaseClient'
import Sidebar from './components/Sidebar'
import LoginScreen from './components/LoginScreen'
import NoAccessScreen from './components/NoAccessScreen'
import PlaceholderPage from './components/PlaceholderPage'
import ModuleErrorBoundary from './components/ModuleErrorBoundary'
import MainMenu from './modules/MainMenu'
import { ModuleThemeProvider } from './components/ModuleTheme'
import { headerBreadcrumb } from './utils/breadcrumb'
import { PageHeaderBandProvider } from './components/PageHeader'
import { getMyAppUser, hasAppAccess } from './data/queries/appUsers'
import { NAV_ITEMS, canWrite } from './utils/constants'
import { authTransition } from './utils/authTransition'

// Lazy: Masters pulls in the Excel/PDF export libraries.
const MastersModule = lazy(() => import('./modules/masters/MastersModule'))
const ProductionLogScreen = lazy(() => import('./modules/productionLog/ProductionLogScreen'))

function App() {
  const [session, setSession] = useState(undefined) // undefined = still checking, null = signed out
  // undefined = still resolving; otherwise the user's "app users" row
  const [appUser, setAppUser] = useState(undefined)
  const [noAccess, setNoAccess] = useState(false)
  const [activeKey, setActiveKey] = useState('dashboard')
  const [activeSubKey, setActiveSubKey] = useState(null)
  const [showMainMenu, setShowMainMenu] = useState(true)

  // Id of the signed-in user the current screen belongs to; see authTransition.
  const userIdRef = useRef(null)
  const userId = session?.user?.id ?? null

  useEffect(() => {
    function applySession(next) {
      const { userId: nextUserId, goToMainMenu } = authTransition(userIdRef.current, next)
      userIdRef.current = nextUserId
      if (goToMainMenu) setShowMainMenu(true)
      setSession(next)
    }
    supabase.auth.getSession().then(({ data }) => applySession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => applySession(next))
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!userId) {
      setAppUser(undefined)
      return
    }
    let cancelled = false
    setAppUser(undefined)
    // Look up "app users" by id = auth user id. Rows come only from the signup
    // trigger -- never inserted here. Missing / inactive / expired => no access.
    getMyAppUser(userId)
      .then((row) => row, (e) => {
        console.error('Failed to load app user', e)
        return null
      })
      .then((row) => {
        if (cancelled) return
        if (hasAppAccess(row)) {
          setAppUser(row)
        } else {
          setNoAccess(true)
          supabase.auth.signOut()
        }
      })
    return () => {
      cancelled = true
    }
    // Keyed on the user id, not the session object: token refreshes swap the
    // session but must not re-run this.
  }, [userId])

  function handleSelect(key) {
    setShowMainMenu(false)
    setActiveKey(key)
    setActiveSubKey(null)
  }

  function handleSelectSub(topKey, subKey) {
    setShowMainMenu(false)
    setActiveKey(topKey)
    setActiveSubKey(subKey)
  }

  const loading = <div className="min-h-screen flex items-center justify-center bg-page text-gray-400 text-sm">Loading...</div>

  if (noAccess) return <NoAccessScreen onBack={() => setNoAccess(false)} />
  if (session === undefined) return loading
  if (!session) return <LoginScreen />
  if (appUser === undefined) return loading

  const role = appUser.role
  const signOut = () => supabase.auth.signOut()

  if (showMainMenu) {
    return <MainMenu role={role} onNavigate={handleSelect} onSignOut={signOut} />
  }

  const module = NAV_ITEMS.find((item) => item.key === activeKey) ?? NAV_ITEMS[0]

  return (
    <div className="flex h-screen overflow-hidden bg-page">
      <Sidebar
        activeKey={module.key}
        activeSubKey={activeSubKey}
        onSelect={handleSelect}
        onSelectSub={handleSelectSub}
        onHome={() => setShowMainMenu(true)}
        isHome={showMainMenu}
        userEmail={appUser.full_name || session.user.email}
        onSignOut={signOut}
        role={role}
      />
      <ModuleThemeProvider module={module.key}>
        <PageHeaderBandProvider breadcrumb={headerBreadcrumb(module.key, activeSubKey, () => handleSelect(module.key))}>
          {/* min-w-0 lets every screen shrink to the space beside the sidebar. */}
          <div className="bg-page flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <ModuleErrorBoundary key={`${module.key}/${activeSubKey ?? ''}`} title={module.label}>
            <Suspense fallback={<div className="flex flex-1 items-center justify-center text-sm text-gray-400">Loading...</div>}>
            {module.key === 'masters' ? (
              <MastersModule key={activeSubKey ?? 'landing'} activeTab={activeSubKey} role={role} onSelect={(subKey) => handleSelectSub('masters', subKey)} />
            ) : module.key === 'production-log' ? (
              <ProductionLogScreen role={role} />
            ) : (
              <PlaceholderPage title={module.label} readOnly={!canWrite(module.key, role)} />
            )}
            </Suspense>
            </ModuleErrorBoundary>
          </div>
        </PageHeaderBandProvider>
      </ModuleThemeProvider>
    </div>
  )
}

export default App
