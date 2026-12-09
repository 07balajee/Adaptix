import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("password123");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await login(email, password);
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

        <form onSubmit={onSubmit}>
          <label className="field-label" htmlFor="email" style={{ marginTop: 0 }}>Email</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@your-institution.edu" required />

          <label className="field-label" htmlFor="password">Password</label>
          <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />

          {error && <div className="error-msg">{error}</div>}

          <button className="btn-primary" type="submit" disabled={loading}>
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <div className="demo-hint">
          Your institution is detected automatically from your email.<br />
          Demo accounts use password <strong>password123</strong>.
        </div>
      </div>
    </div>
  );
}
