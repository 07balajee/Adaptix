import { BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { useExtensionData, tableFromBindings, columnFromBinding } from "../../lib/useExtensionData.js";

const COLORS = ["#4338ca", "#0c5a94", "#036c52", "#a4650a", "#9f1246", "#6425b8"];

// A ui_spec Chart binds to a categorical column and a numeric column and
// aggregates by summing the numeric column per distinct category value —
// props.chart_type picks bar | line | pie.
export default function Chart({ bindings, props }) {
  const table = tableFromBindings(bindings);
  const columns = (bindings || []).map(columnFromBinding);
  const categoryCol = props?.split_by || columns.find((c) => c !== columns[0]) || columns[0];
  const valueCol = columns.find((c) => c !== categoryCol) || columns[0];
  const { rows, loading, error } = useExtensionData(table);

  if (error) return <div className="empty-state">Couldn't load {table}: {error}</div>;
  if (loading) return <div className="empty-state">Loading…</div>;

  const grouped = {};
  for (const row of rows) {
    const key = String(row[categoryCol] ?? "—");
    grouped[key] = (grouped[key] || 0) + (Number(row[valueCol]) || 0);
  }
  const data = Object.entries(grouped).map(([name, value]) => ({ name, value }));
  const chartType = props?.chart_type || "bar";

  return (
    <div className="panel">
      {props?.title && <h3>{props.title}</h3>}
      <ResponsiveContainer width="100%" height={260}>
        {chartType === "pie" ? (
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" outerRadius={90} label>
              {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
            </Pie>
            <Tooltip />
          </PieChart>
        ) : chartType === "line" ? (
          <LineChart data={data}>
            <XAxis dataKey="name" /><YAxis /><Tooltip />
            <Line type="monotone" dataKey="value" stroke={COLORS[0]} strokeWidth={2} />
          </LineChart>
        ) : (
          <BarChart data={data}>
            <XAxis dataKey="name" /><YAxis /><Tooltip />
            <Bar dataKey="value" fill={COLORS[0]} radius={[6, 6, 0, 0]} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
