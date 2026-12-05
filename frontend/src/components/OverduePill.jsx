/** Red "OVERDUE +n d" pill for a job-work DC past its lead time (sql/017). */
export default function OverduePill({ days }) {
  return (
    <span className="inline-block whitespace-nowrap rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700" title="Days out are more than the job-work lead time">
      OVERDUE +{days} d
    </span>
  )
}
