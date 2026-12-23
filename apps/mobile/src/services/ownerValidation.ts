import { devicePreferences } from './devicePreferences';

export const ownerChecks = [
  {
    id: 'capture',
    group: 'Core garage',
    title: 'Capture and keyboard',
    route: '/quick-add',
    deviceOnly: true,
    steps:
      'On iPhone, type a long Quick Add note with the keyboard open. Keep the text and Save visible. Save once, then confirm the note appears in Garage Inbox.',
  },
  {
    id: 'media',
    group: 'Core garage',
    title: 'Photos and voice',
    route: '/quick-add',
    deviceOnly: true,
    steps:
      'On iPhone, capture a photo and voice note, save, reopen and play/pause/replay. With AI off, recording and playback must still work. Keep audio if upload fails and retry when connected.',
  },
  {
    id: 'work',
    group: 'Core garage',
    title: 'Work and history',
    route: '/(tabs)/work',
    deviceOnly: false,
    steps:
      'Choose Tasks for a Work Plan, use its checklist, and complete deliberately. Confirm the Work Record and Vehicle history preserve completed work and selected sources.',
  },
  {
    id: 'maintenance',
    group: 'Core garage',
    title: 'Maintenance history',
    route: '/(tabs)',
    deviceOnly: false,
    steps:
      'Open a Vehicle and Maintenance. Unknown history must remain unknown, not automatically overdue. Record a real inspection or service only if you intend to add that history; check the resulting status.',
  },
  {
    id: 'events',
    group: 'Events and device',
    title: 'Event creation and preparation',
    route: '/(tabs)/events',
    deviceOnly: false,
    steps:
      'Create an Event using the date picker. Open it, select Tasks/blockers yourself, toggle and undo checklist items, then confirm preparation and Event Day use the same state.',
  },
  {
    id: 'notifications',
    group: 'Events and device',
    title: 'Native reminders',
    route: '/notifications',
    deviceOnly: true,
    steps:
      'In an iPhone development build, enable reminders contextually and verify delivery/tapping opens the matching record. Check denial leaves the garage usable. Web/Expo Go results do not establish native acceptance.',
  },
  {
    id: 'calendar',
    group: 'Events and device',
    title: 'Native calendar',
    route: '/(tabs)/events',
    deviceOnly: true,
    steps:
      'On iPhone, deliberately add an Event to a calendar, then update it and check no duplicate. Cancel/deny permission and confirm the Event is retained. Check the all-day date in your timezone.',
  },
  {
    id: 'sources',
    group: 'Knowledge and AI',
    title: 'References and applicability',
    route: '/knowledge',
    deviceOnly: false,
    steps:
      'Open Knowledge, inspect original sources and evidence. Check S13 chassis and M50 engine independently; FR-S oil guidance must not become an S13 interval. Save a private Reference and verify it stays unverified.',
  },
  {
    id: 'ai-off',
    group: 'Knowledge and AI',
    title: 'AI off leaves core usable',
    route: '/ai-settings',
    deviceOnly: false,
    steps:
      'Save Off. Capture a note, create/open work and browse Knowledge. In Inbox, obvious actions still receive a rules suggestion without AI. An ambiguous capture can still be classified manually.',
  },
  {
    id: 'ai-demand',
    group: 'Knowledge and AI',
    title: 'Optional suggestions',
    route: '/inbox',
    deviceOnly: false,
    steps:
      'Save On-demand in AI settings. Capture an ambiguous note and request AI explicitly. With no provider or budget available, verify a clear fallback and preserved note. With a configured provider, confirm the suggestion is labeled AI-assisted and changes nothing until you choose a destination.',
  },
  {
    id: 'transcription',
    group: 'Knowledge and AI',
    title: 'Voice transcription and edits',
    route: '/voice-notes',
    deviceOnly: true,
    steps:
      'On iPhone, record/save a voice note, then open Voice notes. Playback works with AI off. Request transcription explicitly when configured; verify terminology against the retained audio, edit a misheard word and save once. On failure, retry without losing the original.',
  },
  {
    id: 'source-assistance',
    group: 'Knowledge and AI',
    title: 'Saved source excerpts',
    route: '/references',
    deviceOnly: false,
    steps:
      'Open a Reference containing a URL and saved source text. Request optional source assistance. Excerpts must link to the original and leave evidence unchanged. Without saved text, AI off or no budget, original research remains usable.',
  },
  {
    id: 'related-assistance',
    group: 'Knowledge and AI',
    title: 'Other Task connections',
    route: '/(tabs)/work',
    deviceOnly: false,
    steps:
      'Open a Work Plan and its ordinary suggestions first. Optionally request other connections. Read the quoted saved context; nothing is added until you select Add existing Task. Later/Not relevant saves feedback. Existing readiness and completion remain deterministic.',
  },
] as const;
export type OwnerCheckId = (typeof ownerChecks)[number]['id'];
export type OwnerCheckStatus = 'pending' | 'passed' | 'needs_work';
export type OwnerValidation = Partial<
  Record<OwnerCheckId, { status: OwnerCheckStatus; updatedAt: string }>
>;
const key = 'owner-validation-v1';

export function parseOwnerValidation(raw: string | null): OwnerValidation {
  if (!raw) return {};
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Saved validation could not be read.');
  const result: OwnerValidation = {};
  for (const check of ownerChecks) {
    const entry = (value as Record<string, unknown>)[check.id];
    if (entry === undefined) continue;
    if (!entry || typeof entry !== 'object')
      throw Error('Invalid validation entry.');
    const v = entry as { status: unknown; updatedAt: unknown };
    if (
      !['pending', 'passed', 'needs_work'].includes(v.status as string) ||
      typeof v.updatedAt !== 'string' ||
      !Number.isFinite(Date.parse(v.updatedAt))
    )
      throw Error('Invalid validation entry.');
    result[check.id] = {
      status: v.status as OwnerCheckStatus,
      updatedAt: v.updatedAt,
    };
  }
  return result;
}
export const ownerValidation = {
  async load(ownerId: string) {
    return parseOwnerValidation(await devicePreferences.get(ownerId, key));
  },
  async save(ownerId: string, value: OwnerValidation) {
    await devicePreferences.set(ownerId, key, JSON.stringify(value));
  },
};
