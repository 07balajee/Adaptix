import { useCallback, useRef } from "react";

// Mouse-tracked 3D tilt + glare. Sets CSS custom properties the stylesheet
// reads (--rx/--ry rotation, --mx/--my glare position) — no re-render per
// mouse move, just direct style writes for smoothness.
export function useTilt(maxTilt = 10) {
  const ref = useRef(null);

  const onMouseMove = useCallback((e) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    el.style.setProperty("--rx", `${(0.5 - y) * maxTilt * 2}deg`);
    el.style.setProperty("--ry", `${(x - 0.5) * maxTilt * 2}deg`);
    el.style.setProperty("--mx", `${x * 100}%`);
    el.style.setProperty("--my", `${y * 100}%`);
  }, [maxTilt]);

  const onMouseLeave = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  }, []);

  return { ref, onMouseMove, onMouseLeave };
}
