import StatCard from "../StatCard.jsx";
import { IconCustom } from "../icons.jsx";
import { useExtensionData, tableFromBindings, columnFromBinding } from "../../lib/useExtensionData.js";

// A ui_spec StatCard binds to one numeric column (e.g. "volunteer_hours.hours")
// and optionally a "split_by" categorical column via props. MVP aggregation:
// sum the numeric binding, optionally filtered to props.split_by's first
// distinct value group isn't attempted here — full multi-series breakdown is
// a Chart's job; StatCard stays a single aggregate number, matching how it's
// used everywhere else in this app.
export default function SpecStatCard({ bindings, props }) {
  const table = tableFromBindings(bindings);
  const numericBinding = bindings?.find((b) => columnFromBinding(b) !== props?.split_by) || bindings?.[0];
  const column = columnFromBinding(numericBinding);
  const { rows, loading } = useExtensionData(table);

  const total = rows.reduce((sum, r) => sum + (Number(r[column]) || 0), 0);

  return (
    <StatCard
      tone="indigo"
      icon={IconCustom}
      label={props?.title || column}
      value={loading ? 0 : Math.round(total)}
    />
  );
}
