function cloneData(data) {
  if (!data || typeof data !== 'object') {
    return data ?? {};
  }

  try {
    return JSON.parse(JSON.stringify(data));
  } catch {
    return { note: 'unserializable data' };
  }
}

export function createLogger({ maxEntries = 100, sink = null, clock = () => new Date() } = {}) {
  const entries = [];

  function write(level, event, data = {}) {
    const entry = {
      timestamp: clock().toISOString(),
      level,
      event,
      data: cloneData(data),
    };

    entries.push(entry);
    if (entries.length > maxEntries) {
      entries.splice(0, entries.length - maxEntries);
    }

    sink?.(entry);
    return entry;
  }

  return {
    entries,
    log(level, event, data) {
      return write(level, event, data);
    },
    info(event, data) {
      return write('info', event, data);
    },
    warn(event, data) {
      return write('warn', event, data);
    },
    error(event, data) {
      return write('error', event, data);
    },
  };
}
