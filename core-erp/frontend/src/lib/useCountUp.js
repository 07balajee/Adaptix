import { useEffect, useRef, useState } from "react";

// Animates a numeric value from 0 to `target` with an ease-out curve.
// Non-numeric targets (e.g. "—") pass through unchanged.
export function useCountUp(target, duration = 750) {
  const [display, setDisplay] = useState(typeof target === "number" ? 0 : target);
  const raf = useRef();

  useEffect(() => {
    if (typeof target !== "number") {
      setDisplay(target);
      return;
    }
    const start = performance.now();
    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(target * eased));
      if (t < 1) raf.current = requestAnimationFrame(tick);
    }
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target, duration]);

  return display;
}
