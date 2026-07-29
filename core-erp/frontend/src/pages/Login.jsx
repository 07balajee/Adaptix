import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";

// Matches erp-agent-prototype's tenant IDs — the same tenant_id selected in
// the agent pipeline's UI maps 1:1 to a tenant here.
const DEMO = {
  college_a: { student: "riya.kapoor@college-a.edu", faculty: "priya.rao@college-a.edu" },
  college_b: { student: "alice@core-erp.edu", faculty: "dr.sharma@core-erp.edu" },
  college_c: { student: "tanvi.shah@college-c.edu", faculty: "meera.nair@college-c.edu" },
  college_d: { student: "neha.bhatt@vantage-corp.edu", faculty: "sunita.rao@vantage-corp.edu" },
};

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [tenants, setTenants] = useState([]);
  const [tenantId, setTenantId] = useState("");
  const [role, setRole] = useState("student");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("password123");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api("/auth/tenants").then((rows) => {
      setTenants(rows);
      // Deep-link support: erp-agent-prototype's pipeline UI links here as
      // /login?tenant=<id> so "open this tenant's ERP" lands on the right one.
      const requested = new URLSearchParams(window.location.search).get("tenant");
      const initial = rows.find((t) => t.id === requested)?.id || rows[0]?.id;
      if (initial) {
        setTenantId(initial);
        setEmail(DEMO[initial]?.student || "");
      }
    });
  }, []);

  function pickTenant(id) {
    setTenantId(id);
    setEmail(DEMO[id]?.[role] || "");
    setError("");
  }

  function pickRole(r) {
    setRole(r);
    setEmail(DEMO[tenantId]?.[r] || "");
    setError("");
  }

  async function onSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await login(tenantId, email, password);
      navigate("/");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-screen">
      <div className="ambient"><span className="b1"></span><span className="b2"></span><span className="b3"></span></div>
      <div className="scene-3d">
        <div className="cube c1"><div className="face f1"></div><div className="face f2"></div><div className="face f3"></div><div className="face f4"></div></div>
        <div className="cube c2"><div className="face f1"></div><div className="face f2"></div><div className="face f3"></div><div className="face f4"></div></div>
        <div className="cube c3"><div className="face f1"></div><div className="face f2"></div><div className="face f3"></div><div className="face f4"></div></div>
        <div className="cube c4"><div className="face f1"></div><div className="face f2"></div><div className="face f3"></div><div className="face f4"></div></div>
      </div>
      <div className="login-card">
        <div className="login-brand">
          <div className="brand-mark brand-mark-flip">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 17V9l6-4 6 4v8" strokeLinejoin="round" /><path d="M10 17v-4h4v4" /></svg>
          </div>
          <div>
            <h1>Core ERP</h1>
            <p>Sign in to your institution</p>
          </div>
        </div>

        <label className="field-label" htmlFor="tenant" style={{ marginTop: 0 }}>Institution / Tenant</label>
        <select id="tenant" value={tenantId} onChange={(e) => pickTenant(e.target.value)}>
          {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>

        <div className="role-toggle" style={{ marginTop: 16 }}>
          <button type="button" className={role === "student" ? "active" : ""} onClick={() => pickRole("student")}>Student</button>
          <button type="button" className={role === "faculty" ? "active" : ""} onClick={() => pickRole("faculty")}>Faculty</button>
        </div>

        <form onSubmit={onSubmit}>
          <label className="field-label" htmlFor="email">Email</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />

          <label className="field-label" htmlFor="password">Password</label>
          <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />

          {error && <div className="error-msg">{error}</div>}

          <button className="btn-primary" type="submit" disabled={loading}>
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <div className="demo-hint">
          Each tenant is fully isolated — its own users, data, and customizations.<br />
          Demo accounts use password <strong>password123</strong>.
        </div>
      </div>
    </div>
  );
}
