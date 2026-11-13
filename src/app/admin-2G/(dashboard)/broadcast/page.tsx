import BroadcastComposer from "@/frontend/components/admin/BroadcastComposer";
import { listMembers } from "@/backend/services/admin/members";
import { listUpcomingHolidays } from "@/backend/services/gymCalendar";
import { DashboardEmptyState } from "@/frontend/components/dashboard/Primitives";

function formatHolidayDate(iso: string): string {
  return new Date(`${iso}T00:00:00+05:30`).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default async function AdminBroadcastPage() {
  // Needed for the "Selected Members" send-to option's search picker — the
  // fixed segments (all/overdue/inactive) don't need this, but hand-picking
  // specific members does.
  const [members, holidays] = await Promise.all([listMembers(), listUpcomingHolidays()]);

  return (
    <div className="flex flex-col gap-10">
      <div>
        <h1 className="font-display text-2xl text-on-surface uppercase tracking-wide mb-2">Broadcast</h1>
        <p className="font-body text-sm text-tertiary mb-6">
          Sends over WhatsApp only — members with a phone number on file get it there; no email is sent.
        </p>
        <BroadcastComposer members={members} />
      </div>

      <div>
        <h2 className="font-display text-xl text-on-surface uppercase tracking-wide mb-2">Upcoming Holidays</h2>
        <p className="font-body text-sm text-tertiary mb-4">
          Every date already marked closed via &ldquo;Mark Holiday&rdquo; above — nothing here is editable, this is just the calendar so far.
        </p>
        {holidays.length === 0 ? (
          <DashboardEmptyState icon="event_available">No upcoming holidays marked.</DashboardEmptyState>
        ) : (
          <div className="flex flex-col divide-y divide-surface-variant/40 bg-surface-container-low rounded-2xl shadow-soft overflow-hidden">
            {holidays.map((h) => (
              <div key={h.date} className="flex items-center gap-3 px-5 py-3.5">
                <span className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-surface-container-high text-primary-container">
                  <span className="material-symbols-outlined text-base leading-none">event_busy</span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-body text-sm text-on-surface truncate">{h.reason}</p>
                  <p className="font-label text-[9px] uppercase tracking-wider text-outline mt-0.5">{formatHolidayDate(h.date)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
