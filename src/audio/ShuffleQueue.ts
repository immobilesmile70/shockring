export class ShuffleQueue<T> {
  private queue: T[] = []
  private previous?: T

  constructor(private readonly items: readonly T[]) {}

  next(): T | undefined {
    if (!this.queue.length) {
      this.queue = [...this.items]
      for (let i = this.queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        const item = this.queue[i]
        this.queue[i] = this.queue[j]
        this.queue[j] = item
      }
      const last = this.queue.length - 1
      if (last > 0 && this.queue[last] === this.previous) {
        this.queue[last] = this.queue[0]
        this.queue[0] = this.previous!
      }
    }
    return this.previous = this.queue.pop()
  }
}
