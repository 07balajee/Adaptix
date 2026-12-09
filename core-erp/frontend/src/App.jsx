import { Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "./context/AuthContext.jsx";
import Layout from "./components/Layout.jsx";
import Login from "./pages/Login.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import StudentRecords from "./pages/StudentRecords.jsx";
import Academics from "./pages/Academics.jsx";
import Attendance from "./pages/Attendance.jsx";
import Examinations from "./pages/Examinations.jsx";
import Fees from "./pages/Fees.jsx";
import Library from "./pages/Library.jsx";
import CustomModuleView from "./pages/CustomModuleView.jsx";

function RequireAuth({ children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="students" element={<StudentRecords />} />
        <Route path="academics" element={<Academics />} />
        <Route path="attendance" element={<Attendance />} />
        <Route path="exams" element={<Examinations />} />
        <Route path="fees" element={<Fees />} />
        <Route path="library" element={<Library />} />
        <Route path="custom/:viewName" element={<CustomModuleView />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
