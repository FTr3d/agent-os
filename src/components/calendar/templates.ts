import type { EventType } from "../../../shared/types";
import { DEFAULT_EVENT_TYPE } from "../../../shared/types";

/**
 * Event templates (calendar plan Task 5): one-tap prefill for a NEW event.
 * A template fills title, type, notes and duration — exactly the four
 * fields the editor pre-derives; the start instant and calendar come from
 * where the editor was opened, and everything stays editable after
 * applying. `type` names a built-in row id (the seeded vocabulary); the
 * editor derives the end time from the referenced row's `duration` on
 * apply and again when the type is changed while the end is untouched.
 */
export type EventTemplate = {
  id: string;
  /** Chip label shown in the editor. */
  name: string;
  /** Title written into the editor. */
  title: string;
  /** The built-in type id the event carries. */
  type: string;
  /** Notes written into the event description. */
  notes: string;
  /** Minutes added to the start to derive ends_at on apply. */
  duration: number;
};

export const EVENT_TEMPLATES: EventTemplate[] = [
  {
    id: "one-on-one",
    name: "1:1",
    title: "1:1",
    type: "meeting",
    notes: "Agenda:\n- Wins since last time\n- Blockers\n- One growth area\n",
    duration: 30,
  },
  {
    id: "deep-work",
    name: "Deep work",
    title: "Deep work",
    type: "deep-work",
    notes: "Goal:\n- \n\nDone means:\n- \n",
    duration: 90,
  },
  {
    id: "weekly-review",
    name: "Weekly review",
    title: "Weekly review",
    type: "review",
    notes: "- Inbox to zero\n- Calendar next week\n- Commitments kept?\n",
    duration: 60,
  },
  {
    id: "school-run",
    name: "School run",
    title: "School run",
    type: "errand",
    notes: "Leave on time; check the bag the night before.\n",
    duration: 20,
  },
  {
    id: "workout",
    name: "Workout",
    title: "Workout",
    type: "workout",
    notes: "Warm-up, main set, cool-down.\n",
    duration: 60,
  },
];

export const eventTemplateById = (id: string): EventTemplate | null =>
  EVENT_TEMPLATES.find((template) => template.id === id) ?? null;

/**
 * The duration in minutes a type row prescribes; 60 for a row the store
 * never heard of (an imported event's opaque id edited outside the editor).
 */
export const typeDuration = (types: EventType[], id: string): number =>
  types.find((row) => row.id === id)?.duration ?? 60;

/** The type a fresh event carries before the user picks one. */
export const DEFAULT_EDITOR_TYPE = DEFAULT_EVENT_TYPE;
