import { Suspense, useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabaseClient'
import Sidebar from './components/Sidebar'
import LoginScreen from './components/LoginScreen'
import NoAccessScreen from './components/NoAccessScreen'
import ModuleErrorBoundary from './components/ModuleErrorBoundary'
import MainMenu from './modules/MainMenu'
import ModuleScreen from './modules/ModuleScreen'
import { ModuleThemeProvider } from './components/ModuleTheme'
import { headerBreadcrumb } from './utils/breadcrumb'
import { PageHeaderBandProvider } from './components/PageHeader'
import { getMyAppUser, hasAppAccess } from './data/queries/appUsers'
import { NAV_ITEMS, subItemLabel, visibleSubItems } from './utils/constants'
import { authTransition } from './utils/authTransition'
import ReorderBell from './components/ReorderBell'
import { useReorderAlerts } from './hooks/useReorderAlerts'
import { useCertAlerts } from './hooks/useCertAlerts'

function App() {
  const [session, setSession] = useState(undefined) // undefined = still checking, null = signed out
  // undefined = still resolving; otherwise the user's "app users" row
  const [appUser, setAppUser] = useState(undefined)
  const [noAccess, setNoAccess] = useState(false)
  const [activeKey, setActiveKey] = useState('masters')
  const [activeSubKey, setActiveSubKey] = useState(null)
  const [showMainMenu, setShowMainMenu] = useState(true)
  // Header re-order bell (admin + stores): refreshes on login, every 5 min and on every screen change.
  const reorder = useReorderAlerts(appUser?.role, `${showMainMenu}/${activeKey}/${activeSubKey ?? ''}`)
  // Same bell, certificate section (admin + stores + quality, sql/018).
  const certs = useCertAlerts(appUser?.role, `${showMainMenu}/${activeKey}/${activeSubKey ?? ''}`)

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

  // A module click opens its landing tiles -- or, when the role can see only
  // one screen in it (Stores, Dashboard), that screen directly.
  function handleSelect(key) {
    setShowMainMenu(false)
    setActiveKey(key)
    const subs = visibleSubItems(key, appUser?.role)
    setActiveSubKey(subs.length === 1 ? subs[0].key : null)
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

  const bell =
    reorder.enabled || certs.enabled ? (
      <ReorderBell
        rmEnabled={reorder.enabled}
        rows={reorder.rows}
        error={reorder.error}
        onOpenReport={() => handleSelectSub('dashboard', 'rm-reorder')}
        cert={certs.enabled ? { rows: certs.rows, error: certs.error } : null}
        onOpenCertReport={() => handleSelectSub('dashboard', 'approved-parties')}
      />
    ) : null

  if (showMainMenu) {
    return <MainMenu role={role} onNavigate={handleSelect} onSignOut={signOut} headerRight={bell} />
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
        <PageHeaderBandProvider breadcrumb={headerBreadcrumb(module.key, activeSubKey, () => handleSelect(module.key))} headerRight={bell}>
          {/* min-w-0 lets every screen shrink to the space beside the sidebar. */}
          <div className="bg-page flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <ModuleErrorBoundary key={`${module.key}/${activeSubKey ?? ''}`} title={subItemLabel(module.key, activeSubKey) || module.label}>
            <Suspense fallback={<div className="flex flex-1 items-center justify-center text-sm text-gray-400">Loading...</div>}>
              <ModuleScreen key={`${module.key}/${activeSubKey ?? ''}`} moduleKey={module.key} subKey={activeSubKey} role={role} onSelectSub={handleSelectSub} />
            </Suspense>
            </ModuleErrorBoundary>
          </div>
        </PageHeaderBandProvider>
      </ModuleThemeProvider>
    </div>
  )
}

export default App
