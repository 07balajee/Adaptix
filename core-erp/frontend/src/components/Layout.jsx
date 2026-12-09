import { NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useUiSpec } from "../lib/useExtensionData.js";
import { titleCase } from "../lib/format.js";
import { IconHome, IconStudents, IconAcademics, IconAttendance, IconExams, IconFees, IconLibrary, IconLogout, IconCustom } from "./icons.jsx";

const NAV = [
  { to: "/", label: "Dashboard", icon: IconHome, tone: "gold" },
  { to: "/students", label: "Student Records", icon: IconStudents, tone: "indigo" },
  { to: "/academics", label: "Academics", icon: IconAcademics, tone: "sapphire" },
  { to: "/attendance", label: "Attendance", icon: IconAttendance, tone: "emerald" },
  { to: "/exams", label: "Examinations", icon: IconExams, tone: "gold" },
  { to: "/fees", label: "Fees & Finance", icon: IconFees, tone: "ruby" },
  { to: "/library", label: "Library", icon: IconLibrary, tone: "violet" },
];

// Every view the tenant's Adaptix agent has promoted into the live ui_spec
// gets its own sidebar entry (and its own page), right alongside the 6
// built-in modules — no shared "Custom Modules" umbrella.
const CUSTOM_TONES = ["sapphire", "indigo", "emerald", "gold", "ruby", "violet"];

const TONE_VARS = {
  indigo: { "--nav-glow": "var(--indigo-glow)", "--nav-color": "var(--indigo-bright)" },
  sapphire: { "--nav-glow": "var(--sapphire-glow)", "--nav-color": "var(--sapphire-bright)" },
  emerald: { "--nav-glow": "var(--emerald-glow)", "--nav-color": "var(--emerald-bright)" },
  gold: { "--nav-glow": "var(--gold-glow)", "--nav-color": "var(--gold-bright)" },
  ruby: { "--nav-glow": "var(--ruby-glow)", "--nav-color": "var(--ruby-bright)" },
  violet: { "--nav-glow": "var(--violet-glow)", "--nav-color": "var(--violet-bright)" },
};

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { spec } = useUiSpec();

  const customNav = (spec?.views || []).map((v, i) => ({
    to: `/custom/${v.name}`,
    label: titleCase(v.name),
    icon: IconCustom,
    tone: CUSTOM_TONES[i % CUSTOM_TONES.length],
  }));
  const allNav = [...NAV, ...customNav];

  const activeLabel = allNav.find((n) => n.to === location.pathname)?.label || "Dashboard";
  const initials = (user?.fullName || "?").split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="app-shell">
      <div className="ambient"><span className="b1"></span><span className="b2"></span><span className="b3"></span></div>
      <aside className="sidebar">
        <div className="sidebar-glow" />
        <div className="sidebar-brand">
          <div className="brand-mark brand-mark-flip">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 17V9l6-4 6 4v8" strokeLinejoin="round" /><path d="M10 17v-4h4v4" /></svg>
          </div>
          <div>
            <h1 style={{ fontSize: 15, margin: 0, fontWeight: 800, color: "#fff" }}>Core ERP</h1>
            <p style={{ fontSize: 11, color: "rgba(255,255,255,0.45)", margin: 0 }}>Adaptix base platform</p>
          </div>
        </div>

        <nav className="sidebar-nav">
          {allNav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === "/"}
              className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}
              style={TONE_VARS[n.tone]}
            >
              <span className="nav-icon"><n.icon /></span>
              {n.label}
            </NavLink>
          ))}
        </nav>

        <div className="nav-spacer" />
        <div className="nav-link nav-logout" onClick={() => { logout(); navigate("/login"); }}>
          <span className="nav-icon"><IconLogout /></span>
          Log out
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <h2>{activeLabel}</h2>
          <div className="topbar-user">
            <div className="who">
              <div className="name">{user?.fullName}</div>
              <div className="role">{user?.role}</div>
            </div>
            <div className="avatar">{initials}</div>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
