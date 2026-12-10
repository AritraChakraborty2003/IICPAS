'use client';
/**
 * Shared eligibility state. The sidebar button and the top-bar button both
 * call this hook; only ONE request is made per course (module-level cache).
 * After a topic is marked complete, fire:
 *    window.dispatchEvent(new CustomEvent('iicpa:progress-updated', { detail: { courseId } }))
 * and the buttons re-check (so the button appears right after the last topic).
 */
import { useEffect, useState } from 'react';
import { getEligibility } from './api';

const cache = new Map(); // courseId -> { promise, data, at }
const TTL_MS = 60 * 1000;

function load(courseId, force) {
  const hit = cache.get(courseId);
  if (!force && hit && Date.now() - hit.at < TTL_MS) return hit.promise;
  const promise = getEligibility(courseId);
  cache.set(courseId, { promise, at: Date.now() });
  return promise;
}

export function useEligibility(courseId) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  useEffect(() => {
    if (!courseId) return undefined;
    let alive = true;
    const run = (force) =>
      load(courseId, force)
        .then((data) => {
          if (alive) setState({ loading: false, data, error: null });
        })
        .catch((error) => {
          console.error('Final assessment eligibility request failed:', error);
          if (alive) setState({ loading: false, data: null, error });
        });
    run(false);
    const onProgress = (e) => {
      if (!e.detail || !e.detail.courseId || e.detail.courseId === courseId) run(true);
    };
    window.addEventListener('iicpa:progress-updated', onProgress);
    return () => {
      alive = false;
      window.removeEventListener('iicpa:progress-updated', onProgress);
    };
  }, [courseId]);
  return state;
}

export function invalidateEligibility(courseId) {
  cache.delete(courseId);
}
