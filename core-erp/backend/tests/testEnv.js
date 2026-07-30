// Must be imported before any src/* module in a test file — dotenv.config()
// (called inside src/db.js and src/server.js) never overrides an env var
// that's already set, so setting these first points the app at the
// dedicated core_erp_test database instead of the real dev/demo one.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://erp_app:erp_app_local_pw@127.0.0.1:5432/core_erp_test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "core-erp-test-secret";
