import { Platform } from 'react-native';
import { calendarDates, calendarFile } from '@project-car-garage/domain';
import type { CalendarDevice } from './calendar';

export const calendarDevice: CalendarDevice = {
  async save(source, existingId) {
    const dates = calendarDates(source);
    if (!dates.ok) throw Error(dates.error.message);
    if (Platform.OS === 'web') {
      const result = calendarFile(source, new Date().toISOString());
      if (!result.ok) throw Error(result.error.message);
      const url = URL.createObjectURL(
        new Blob([result.data], { type: 'text/calendar;charset=utf-8' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = `garage-${source.kind}-${source.id}.ics`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return { status: 'opened' };
    }
    const api = await import('expo-calendar');
    let permission = await api.getCalendarPermissions();
    if (!permission.granted && permission.canAskAgain)
      permission = await api.requestCalendarPermissions();
    if (!permission.granted)
      throw Object.assign(new Error('Calendar permission denied'), {
        code: 'DENIED',
      });
    const details = {
      title: source.title,
      startDate: new Date(dates.data.start + 'T00:00:00'),
      endDate: new Date(dates.data.end + 'T00:00:00'),
      allDay: true,
      location: source.venue ?? '',
      notes: [
        source.notes,
        source.url,
        'project-car-garage://' +
          (source.kind === 'event' ? 'events/' : 'work-plans/') +
          source.id,
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
    if (existingId) {
      let event;
      try {
        event = await api.ExpoCalendarEvent.get(existingId);
      } catch {
        throw Object.assign(new Error('Calendar entry unavailable'), {
          code: 'NOT_FOUND',
        });
      }
      await event.update({ ...details, url: source.url ?? '' });
      return { status: 'updated', id: existingId };
    }
    const calendars = await api.getCalendars(api.EntityTypes.EVENT);
    const writable = calendars.filter(
      (calendar) => calendar.allowsModifications,
    );
    const calendar =
      Platform.OS === 'ios'
        ? api.getDefaultCalendarSync()
        : (writable.find((calendar) => calendar.isPrimary) ?? writable[0]);
    if (!calendar) throw Error('No writable calendar');
    const result = await calendar.addEventWithForm(details);
    if (result.action === 'canceled' || result.action === 'deleted')
      return { status: 'canceled' };
    return result.action === 'saved' && result.id
      ? { status: 'saved', id: result.id }
      : { status: 'opened' };
  },
};
