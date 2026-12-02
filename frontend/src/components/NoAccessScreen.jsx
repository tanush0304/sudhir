import pragatiUnnatiLogo from '../assets/pragati-unnati-logo.png'

/** Shown after sign-in when the user has no active "app users" row (missing,
 * is_active = false, or access_until in the past). The session has already
 * been signed out; "Back to login" just returns to the login screen. */
export default function NoAccessScreen({ onBack }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-page px-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <img src={pragatiUnnatiLogo} alt="Pragati & Unnati" className="mx-auto h-[70px] w-auto object-contain" />
        <h1 className="mt-6 text-2xl font-bold text-slate-800">No access — contact admin</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your account is not active for this app, or your access period has ended. Ask an administrator to enable your account.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-6 rounded-md bg-[#1E4C8A] px-4 py-2 text-sm font-medium text-white hover:bg-[#0F2A52] focus:outline-none focus:ring-2 focus:ring-[#1E4C8A]/40"
        >
          Back to login
        </button>
      </div>
    </main>
  )
}
