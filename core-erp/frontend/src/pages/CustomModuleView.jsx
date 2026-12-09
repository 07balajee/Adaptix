import { useParams } from "react-router-dom";
import { useUiSpec } from "../lib/useExtensionData.js";
import { titleCase } from "../lib/format.js";
import RenderComponent from "../components/registry/RenderComponent.jsx";

// Renders a single view from the tenant's live ui_spec (promoted by the
// agent pipeline into tenant_ui_spec_versions) as its own module page,
// sitting in the sidebar next to the 6 built-in modules rather than
// grouped under one shared "Custom Modules" umbrella.
export default function CustomModuleView() {
  const { viewName } = useParams();
  const { spec, loading } = useUiSpec();
  const view = spec?.views?.find((v) => v.name === viewName);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{titleCase(viewName)}</h1>
          <p>Added to your ERP by your college's Adaptix agent.</p>
        </div>
      </div>

      {loading && <div className="spinner" />}
      {!loading && !view && (
        <div className="empty-state">This module is no longer available.</div>
      )}
      {!loading && view && (
        <>
          {view.name === "student_dashboard" ? (
            <div className="stat-grid">
              {view.components
                .filter((c) => c.component_type === "StatCard")
                .map((c, i) => <RenderComponent key={i} component={c} />)}
            </div>
          ) : null}
          {view.components
            .filter((c) => !(view.name === "student_dashboard" && c.component_type === "StatCard"))
            .map((c, i) => <RenderComponent key={i} component={c} />)}
        </>
      )}
    </div>
  );
}
