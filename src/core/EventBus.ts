export class EventBus<T> {
  private listeners = new Set<(value: T) => void>()
  on(fn: (value: T) => void) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  emit(value: T) {
    for (const fn of this.listeners) fn(value)
  }
}
