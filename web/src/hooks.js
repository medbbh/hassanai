import { useCallback, useEffect, useRef } from 'react';

const removals = new Map();  // channel name -> the removal still running

/**
 * Opens a Realtime channel while the component is on screen.
 * `open(client)` creates, listens and subscribes. A channel with the same name is only
 * reopened after the old one is fully removed.
 */
export function useChannel(client, name, open, enabled = true) {
  const channelRef = useRef(null);
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let channel = null;
    const previous = removals.get(name) || Promise.resolve();
    previous.then(() => {
      if (cancelled) return;
      channel = openRef.current(client);
      channelRef.current = channel;
    });
    return () => {
      cancelled = true;
      channelRef.current = null;
      if (channel) removals.set(name, client.removeChannel(channel));
    };
  }, [client, name, enabled]);

  return channelRef;
}

/** Runs `load` one at a time. A call during a load runs it once more, so an old answer never wins. */
export function useReload(load) {
  const loadRef = useRef(load);
  loadRef.current = load;
  const busy = useRef(false);
  const again = useRef(false);

  return useCallback(async () => {
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      do {
        again.current = false;
        await loadRef.current();
      } while (again.current);
    } finally {
      busy.current = false;
    }
  }, []);
}

export function useInterval(action, milliseconds, enabled = true) {
  const actionRef = useRef(action);
  actionRef.current = action;

  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setInterval(() => actionRef.current(), milliseconds);
    return () => clearInterval(timer);
  }, [milliseconds, enabled]);
}

/** Several quick calls become one, a moment later. */
export function useSoon(action, milliseconds = 400) {
  const actionRef = useRef(action);
  actionRef.current = action;
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  return useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => actionRef.current(), milliseconds);
  }, [milliseconds]);
}
