import PageHeader from './PageHeader'

/** Title-only placeholder for a module that hasn't been built yet. */
export default function PlaceholderPage({ title, readOnly = false }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title={title} subtitle={readOnly ? 'Read-only access' : undefined} />
    </div>
  )
}
