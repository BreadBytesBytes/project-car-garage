import type { Uuid } from './index';
export type CalendarSource = Readonly<{
  kind: 'event' | 'work_plan';
  id: Uuid;
  title: string;
  on: string;
  url?: string | null;
  venue?: string | null;
  notes?: string | null;
}>;
export type CalendarSaveResult = Readonly<{
  status: 'saved' | 'updated' | 'opened' | 'canceled';
  id?: string;
}>;
