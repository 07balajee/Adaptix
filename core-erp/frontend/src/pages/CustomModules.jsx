import { useUiSpec } from "../lib/useExtensionData.js";
import RenderComponent from "../components/registry/RenderComponent.jsx";

// Renders whatever the tenant's live ui_spec (promoted by the agent
// pipeline into tenant_ui_spec_versions) currently contains — the actual
// proof that a customization request reaches a real screen, not just a
// sandboxed preview. The 6 built-in module pages stay hardcoded; this page
// is purely for tenant-added views.
export default function CustomModules() {
  const { spec, loading } = useUiSpec();

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Custom Modules</h1>
          <p>Views your college's Adaptix agent has added to your ERP.</p>
        </div>
      </div>

      {loading && <div className="spinner" />}
      {!loading && (!spec?.views || spec.views.length === 0) && (
        <div className="empty-state">No customizations have been promoted for your college yet.</div>
      )}
      {!loading &&
        spec?.views?.map((view) => (
          <section key={view.name} style={{ marginBottom: 28 }}>
            <h2 style={{ fontSize: 16, fontWeight: 800, margin: "0 0 12px" }}>
              {view.name.replace(/_/g, " ")}
            </h2>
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
          </section>
        ))}
    </div>
  );
}
