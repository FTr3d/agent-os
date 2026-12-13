import type { Event } from "../../../shared/types";
import { startOfDay, type Occurrence, type WorkingHours } from "./date";
import { HourGridView } from "./WeekView";

/**
 * Day renderer (calendar plan Task 3): the week grid with a single column —
 * same all-day row, hour window, overlap lanes and current-time line, and it
 * stays usable at 390px (narrowed gutter, stacked chips). The single column
 * uncaps the all-day row: the month's "+N more" drill-in lands here, so every
 * all-day event of the day is rendered and selectable.
 */
export function DayView({
  day,
  occurrences,
  hours,
  now,
  selectEnabled,
  createEnabled,
  colorOf,
  onOpenDay,
  onSlotCreate,
  onSelectEvent,
}: {
  /** The day to show. */
  day: Date;
  occurrences: Occurrence[];
  hours?: WorkingHours;
  now?: Date;
  selectEnabled?: boolean;
  createEnabled?: boolean;
  colorOf: (event: Event) => string;
  onOpenDay: (day: Date) => void;
  onSlotCreate: (day: Date, hour: number) => void;
  onSelectEvent: (event: Event) => void;
}) {
  return (
    <HourGridView
      start={startOfDay(day)}
      days={1}
      occurrences={occurrences}
      hours={hours}
      now={now}
      selectEnabled={selectEnabled}
      createEnabled={createEnabled}
      colorOf={colorOf}
      onOpenDay={onOpenDay}
      onSlotCreate={onSlotCreate}
      onSelectEvent={onSelectEvent}
    />
  );
}
