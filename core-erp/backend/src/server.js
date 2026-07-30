import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { pathToFileURL } from "url";

import authRoutes from "./routes/auth.js";
import studentRoutes from "./routes/students.js";
import courseRoutes from "./routes/courses.js";
import attendanceRoutes from "./routes/attendance.js";
import examRoutes from "./routes/exams.js";
import feeRoutes from "./routes/fees.js";
import libraryRoutes from "./routes/library.js";
import dashboardRoutes from "./routes/dashboard.js";
import extRoutes from "./routes/ext.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => res.json({ ok: true }));

app.use("/api/auth", authRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/exams", examRoutes);
app.use("/api/fees", feeRoutes);
app.use("/api/library", libraryRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/ext", extRoutes);

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : "Internal server error" });
});

const port = process.env.PORT || 4000;
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  app.listen(port, () => console.log(`core-erp backend listening on http://127.0.0.1:${port}`));
}

export default app;
