const listeners = new Set<() => void>();
export function requestReminderRefresh() {
  for (const listener of listeners) listener();
}
export function onReminderRefresh(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
