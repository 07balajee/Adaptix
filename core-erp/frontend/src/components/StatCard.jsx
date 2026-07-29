import { useTilt } from "../lib/useTilt.js";
import { useCountUp } from "../lib/useCountUp.js";

export default function StatCard({ tone = "indigo", icon: Icon, label, value, format }) {
  const { ref, onMouseMove, onMouseLeave } = useTilt(9);
  const animated = useCountUp(value);
  const display = format && typeof value === "number" ? format(animated) : animated;

  return (
    <div className="stat-card" ref={ref} onMouseMove={onMouseMove} onMouseLeave={onMouseLeave}>
      <div className={`icon-ring tone-${tone}`}>{Icon ? <Icon /> : null}</div>
      <div className="value">{display}</div>
      <div className="label">{label}</div>
    </div>
  );
}
