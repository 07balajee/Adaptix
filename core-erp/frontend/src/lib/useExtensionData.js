import { useEffect, useState, useCallback } from "react";
import { api } from "./api.js";

// Bindings are "<table>.<column>" strings (e.g. "volunteer_hours.hours").
// Every registry component built from a ui_spec binds to exactly one
// extension table today — good enough for the customization shapes the
// pipeline currently generates (one new table -> one or two views on it).
export function tableFromBindings(bindings) {
  return (bindings?.[0] || "").split(".")[0];
}

export function columnFromBinding(binding) {
  return (binding || "").split(".")[1];
}

export function useExtensionTables() {
  const [tables, setTables] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api("/ext/tables")
      .then((data) => setTables(data.tables || []))
      .catch(() => setTables([]))
      .finally(() => setLoading(false));
  }, []);

  return { tables, loading };
}

export function useExtensionData(table) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!table) {
      setLoading(false);
      return;
    }
    setLoading(true);
    api(`/ext/${table}`)
      .then((data) => {
        setRows(Array.isArray(data) ? data : []);
        setError(null);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [table, version]);

  useEffect(() => {
    function onExtUpdated() {
      setVersion((v) => v + 1);
    }
    window.addEventListener("adaptix:ext_updated", onExtUpdated);
    return () => window.removeEventListener("adaptix:ext_updated", onExtUpdated);
  }, []);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  return { rows, loading, error, refresh };
}

export function useUiSpec() {
  const [spec, setSpec] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api("/ext/ui-spec/live")
      .then(setSpec)
      .catch(() => setSpec({ views: [] }))
      .finally(() => setLoading(false));
  }, []);

  return { spec, loading };
}
