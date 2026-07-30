import SpecDataTable from "./SpecDataTable.jsx";
import SpecStatCard from "./SpecStatCard.jsx";
import Form from "./Form.jsx";
import ApprovalQueue from "./ApprovalQueue.jsx";
import KanbanView from "./KanbanView.jsx";
import Chart from "./Chart.jsx";
import ComputedField from "./ComputedField.jsx";

const REGISTRY = {
  DataTable: SpecDataTable,
  StatCard: SpecStatCard,
  Form,
  ApprovalQueue,
  KanbanView,
  Chart,
  ComputedField,
};

export default function RenderComponent({ component }) {
  const Component = REGISTRY[component.component_type];
  if (!Component) {
    return <div className="empty-state">Unknown component type: {component.component_type}</div>;
  }
  return <Component bindings={component.bindings} props={component.props} />;
}
