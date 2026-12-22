import {
  calendarDates,
  serviceFailure,
  serviceSuccess,
  type CalendarSource,
  type CalendarSaveResult,
} from '@project-car-garage/domain';
export interface CalendarDevice {
  save(
    source: CalendarSource,
    existingId: string | null,
  ): Promise<CalendarSaveResult>;
}
export interface CalendarLinkStore {
  get(owner: string, key: string): Promise<string | null>;
  set(owner: string, key: string, value: string): Promise<void>;
  remove(owner: string, key: string): Promise<void>;
}
export class DeviceCalendarService {
  private readonly device: CalendarDevice;
  private readonly links: CalendarLinkStore;
  constructor(device: CalendarDevice, links: CalendarLinkStore) {
    this.device = device;
    this.links = links;
  }
  link(owner: string, source: CalendarSource) {
    return this.links.get(owner, `calendar:${source.kind}:${source.id}`);
  }
  forget(owner: string, source: CalendarSource) {
    return this.links.remove(owner, `calendar:${source.kind}:${source.id}`);
  }
  async save(owner: string, source: CalendarSource) {
    const dates = calendarDates(source);
    if (!dates.ok) return dates;
    let written = false;
    try {
      const result = await this.device.save(
        source,
        await this.link(owner, source),
      );
      written = result.status === 'saved' || result.status === 'updated';
      if (result.id)
        await this.links.set(
          owner,
          `calendar:${source.kind}:${source.id}`,
          result.id,
        );
      return serviceSuccess(result);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === 'DENIED')
        return serviceFailure(
          'FORBIDDEN',
          'Calendar permission was not granted. Your garage record is unchanged.',
        );
      if (code === 'NOT_FOUND')
        return serviceFailure(
          'NOT_FOUND',
          'The linked calendar entry is unavailable. Forget its link before adding another.',
        );
      return serviceFailure(
        'UNAVAILABLE',
        written
          ? 'Calendar may have saved. Check it before retrying.'
          : 'Calendar is unavailable here. On iPhone use a development build; the website can export a calendar file.',
      );
    }
  }
}
