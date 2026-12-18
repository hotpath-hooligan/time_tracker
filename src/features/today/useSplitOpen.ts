import { useSyncExternalStore } from 'react';

// FR-9.1: whether Today's day split is open. A choice for this device, the same for every day, so
// it stays as it is while swiping between days.
const KEY = 'day-split-open';
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const isOpen = () => localStorage.getItem(KEY) === '1';

export function useSplitOpen(): [open: boolean, toggle: () => void] {
  const open = useSyncExternalStore(subscribe, isOpen);
  const toggle = () => {
    localStorage.setItem(KEY, open ? '0' : '1');
    listeners.forEach((l) => l());
  };
  return [open, toggle];
}
