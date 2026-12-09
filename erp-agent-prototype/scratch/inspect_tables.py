from agents.shared.db import get_sandbox_conn, get_db_conn

print("--- SANDBOX TABLES ---")
try:
    with get_sandbox_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT table_schema, table_name FROM information_schema.tables WHERE table_schema LIKE '%_ext';")
            for r in cur.fetchall():
                print(r)
except Exception as e:
    print("Sandbox error:", e)

print("--- LIVE DB TABLES ---")
try:
    with get_db_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT table_schema, table_name FROM information_schema.tables WHERE table_schema LIKE '%_ext';")
            for r in cur.fetchall():
                print(r)
            cur.execute("SELECT tenant_id, name, status, created_at FROM extension_registry ORDER BY created_at DESC LIMIT 5;")
            for r in cur.fetchall():
                print("Extension:", r)
except Exception as e:
    print("Live DB error:", e)
