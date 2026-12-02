// Tiny event emitter. Every event is also dispatched on the container as 'globe:<name>'.
export function createEmitter(container) {
  const handlers = new Map();
  return {
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(fn);
      return () => handlers.get(name).delete(fn);
    },
    emit(name, detail) {
      const set = handlers.get(name);
      if (set) set.forEach((fn) => fn(detail));
      container.dispatchEvent(new CustomEvent('globe:' + name, { detail }));
    },
    clear() { handlers.clear(); }
  };
}
