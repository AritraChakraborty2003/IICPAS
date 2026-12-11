'use client';
/**
 * Exam-time browser guards. NOTE: a browser can never fully stop a determined
 * cheater; these guards deter casual copying and LOG behaviour on the server
 * (proctorEvents on the attempt) so the institute can review it.
 *  - blocks right-click, copy/cut/paste, text selection, print / save / view-source / devtools shortcuts
 *  - counts tab switches (visibilitychange) and reports them to the server
 *  - reports leaving full screen
 *  - warns before closing / reloading the tab
 */
import { useEffect, useRef } from 'react';

export default function useExamGuards({ enabled, policy = {}, onEvent, onTabSwitch, onFullscreenExit }) {
  const cb = useRef({ onEvent, onTabSwitch, onFullscreenExit });
  cb.current = { onEvent, onTabSwitch, onFullscreenExit };

  useEffect(() => {
    if (!enabled) return undefined;
    const block = policy.blockCopyAndRightClick !== false;
    const report = (type, meta) => cb.current.onEvent && cb.current.onEvent(type, meta);

    const onContext = (e) => {
      if (!block) return;
      e.preventDefault();
      report('right_click');
    };
    const onCopy = (e) => {
      if (!block) return;
      e.preventDefault();
      report('copy_attempt', { kind: e.type });
    };
    const onSelect = (e) => {
      if (block) e.preventDefault();
    };
    const onKey = (e) => {
      const k = (e.key || '').toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      const bad = (ctrl && ['c', 'x', 'v', 'a', 'p', 's', 'u'].includes(k)) || k === 'f12' || (ctrl && e.shiftKey && ['i', 'j', 'c'].includes(k)) || k === 'printscreen';
      if (bad && block) {
        e.preventDefault();
        report(k === 'f12' || e.shiftKey || k === 'u' ? 'devtools_key' : 'copy_attempt', { key: k });
      }
    };
    let lastHidden = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && policy.warnOnTabSwitch !== false) {
        const now = Date.now();
        if (now - lastHidden < 1000) return; // de-bounce double events
        lastHidden = now;
        if (cb.current.onTabSwitch) cb.current.onTabSwitch();
      }
    };
    const onFs = () => {
      if (!document.fullscreenElement) {
        report('fullscreen_exit');
        if (cb.current.onFullscreenExit) cb.current.onFullscreenExit();
      }
    };
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = 'Your exam is running. Leaving will NOT stop the timer.';
      return e.returnValue;
    };

    document.addEventListener('contextmenu', onContext);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCopy);
    document.addEventListener('paste', onCopy);
    document.addEventListener('selectstart', onSelect);
    document.addEventListener('dragstart', onSelect);
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('contextmenu', onContext);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCopy);
      document.removeEventListener('paste', onCopy);
      document.removeEventListener('selectstart', onSelect);
      document.removeEventListener('dragstart', onSelect);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [enabled, policy.blockCopyAndRightClick, policy.warnOnTabSwitch]);
}

export async function enterFullscreen() {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    return true;
  } catch (e) {
    return false; // iOS Safari etc. do not support it; the exam still works
  }
}

export async function exitFullscreen() {
  try {
    if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
  } catch (e) {
    /* ignore */
  }
}
