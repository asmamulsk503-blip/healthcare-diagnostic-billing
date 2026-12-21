/**
 * HEALTH CARE Diagnostic Centre — Universal Cloudflare Workers + D1 Backend
 * Supports BOTH (/api/health, /api/receipts/:id) AND (/api/receipts?action=health, /api/receipts?id=:id)
 * Upload to GitHub root folder as: worker.js
 * Developed by Asmamul (@asmamul.07)
 */

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS
    }
  });
}

let schemaReady = false;

async function ensureSchema(db) {
  if (schemaReady) return;
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      receipt_date TEXT NOT NULL,
      patient_name TEXT NOT NULL,
      gender TEXT DEFAULT '',
      age TEXT DEFAULT '',
      mobile_number TEXT DEFAULT '',
      patient_address TEXT DEFAULT '',
      exam_name TEXT NOT NULL,
      exam_date TEXT DEFAULT '',
      doctor_name TEXT DEFAULT '',
      referring_doctor TEXT DEFAULT '',
      examination_fee REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      due_amount REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `).run();
  schemaReady = true;
}

function sanitizeAmount(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

function computePaymentFields(body) {
  const examination_fee = sanitizeAmount(body.examination_fee);
  const total_amount = body.total_amount !== undefined && body.total_amount !== ""
    ? sanitizeAmount(body.total_amount)
    : examination_fee;
  const paid_amount = sanitizeAmount(body.paid_amount);
  const due_amount = Math.max(0, Math.round((total_amount - paid_amount) * 100) / 100);

  let payment_status = String(body.payment_status || "").toUpperCase().trim();
  if (payment_status !== "PAID" && payment_status !== "PENDING") {
    payment_status = due_amount <= 0 && total_amount > 0 ? "PAID" : "PENDING";
  }

  return { examination_fee, total_amount, paid_amount, due_amount, payment_status };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "");
    const action = (url.searchParams.get("action") || "").trim().toLowerCase();

    // 1. Health check: supports BOTH /api/health AND /api/receipts?action=health
    if (request.method === "GET" && (pathname === "/api/health" || (pathname === "/api/receipts" && action === "health"))) {
      if (!env || !env.DB) {
        return jsonResponse({
          ok: false,
          database: "unbound",
          message: "Cloudflare D1 binding 'DB' is not configured yet."
        }, 200);
      }
      try {
        await ensureSchema(env.DB);
        const countRow = await env.DB.prepare("SELECT COUNT(*) as total FROM receipts").first();
        return jsonResponse({
          ok: true,
          database: "connected",
          total_receipts: countRow ? countRow.total : 0
        }, 200);
      } catch (err) {
        return jsonResponse({ ok: false, database: "error", message: err.message }, 500);
      }
    }

    // Check if request is for /api/receipts or /api/receipts/:id
    const idMatch = pathname.match(/^\/api\/receipts\/(\d+)$/);
    const isReceiptsRoot = pathname === "/api/receipts";

    if (!isReceiptsRoot && !idMatch) {
      return new Response("Not Found", { status: 404 });
    }

    if (!env || !env.DB) {
      return jsonResponse({ error: "Cloudflare D1 database binding 'DB' is missing." }, 503);
    }

    try {
      await ensureSchema(env.DB);

      const pathId = idMatch ? Number(idMatch[1]) : null;
      const queryId = url.searchParams.get("id") ? Number(url.searchParams.get("id")) : null;
      const targetId = pathId || queryId;

      // GET /api/receipts/:id OR GET /api/receipts?id=123
      if (request.method === "GET" && targetId) {
        if (!Number.isInteger(targetId) || targetId <= 0) {
          return jsonResponse({ error: "Invalid receipt ID." }, 400);
        }
        const row = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?").bind(targetId).first();
        if (!row) return jsonResponse({ error: "Receipt not found." }, 404);
        return jsonResponse({ receipt: row });
      }

      // GET /api/receipts (list + stats)
      if (request.method === "GET" && isReceiptsRoot) {
        const search = (url.searchParams.get("search") || "").trim();
        const status = (url.searchParams.get("status") || "ALL").toUpperCase().trim();
        const date = (url.searchParams.get("date") || "").trim();
        const today = (url.searchParams.get("today") || new Date().toISOString().slice(0, 10)).trim();
        const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "250", 10), 1), 1000);

        const conditions = [];
        const params = [];

        if (search) {
          conditions.push("(receipt_no LIKE ? OR patient_name LIKE ? OR mobile_number LIKE ? OR exam_name LIKE ? OR doctor_name LIKE ?)");
          const like = `%${search}%`;
          params.push(like, like, like, like, like);
        }
        if (status === "PAID" || status === "PENDING") {
          conditions.push("payment_status = ?");
          params.push(status);
        }
        if (date) {
          conditions.push("receipt_date = ?");
          params.push(date);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
        const query = `SELECT * FROM receipts ${whereClause} ORDER BY id DESC LIMIT ?`;
        params.push(limit);

        const { results } = await env.DB.prepare(query).bind(...params).all();
        const stats = await env.DB.prepare(`
          SELECT
            COUNT(*) AS total_count,
            COALESCE(SUM(total_amount), 0) AS total_billed,
            COALESCE(SUM(paid_amount), 0) AS total_paid,
            COALESCE(SUM(due_amount), 0) AS total_due,
            SUM(CASE WHEN payment_status = 'PAID' THEN 1 ELSE 0 END) AS paid_count,
            SUM(CASE WHEN payment_status = 'PENDING' THEN 1 ELSE 0 END) AS pending_count,
            SUM(CASE WHEN receipt_date = ? THEN 1 ELSE 0 END) AS today_count,
            COALESCE(SUM(CASE WHEN receipt_date = ? THEN paid_amount ELSE 0 END), 0) AS today_paid
          FROM receipts
        `).bind(today, today).first();

        const lastRow = await env.DB.prepare("SELECT id FROM receipts ORDER BY id DESC LIMIT 1").first();
        const nextNumber = (lastRow ? Number(lastRow.id) : 0) + 1;

        return jsonResponse({
          receipts: results || [],
          stats: stats || {
            total_count: 0, total_billed: 0, total_paid: 0, total_due: 0,
            paid_count: 0, pending_count: 0, today_count: 0, today_paid: 0
          },
          next_receipt_seq: nextNumber
        });
      }

      // POST /api/receipts
      if (request.method === "POST" && isReceiptsRoot) {
        const body = await request.json();
        const patient_name = String(body.patient_name || "").trim();
        const exam_name = String(body.exam_name || "").trim();
        const receipt_date = String(body.receipt_date || "").trim() || new Date().toISOString().slice(0, 10);

        if (!patient_name) return jsonResponse({ error: "Patient Name is required." }, 400);
        if (!exam_name) return jsonResponse({ error: "Exam Name is required." }, 400);

        let receipt_no = String(body.receipt_no || "").trim();
        if (!receipt_no) {
          const lastRow = await env.DB.prepare("SELECT id FROM receipts ORDER BY id DESC LIMIT 1").first();
          const nextSeq = (lastRow ? Number(lastRow.id) : 0) + 1;
          receipt_no = `HCDC-${new Date().getFullYear()}-${String(nextSeq).padStart(4, "0")}`;
        }

        const { examination_fee, total_amount, paid_amount, due_amount, payment_status } = computePaymentFields(body);

        const insertResult = await env.DB.prepare(`
          INSERT INTO receipts (
            receipt_no, receipt_date, patient_name, gender, age,
            mobile_number, patient_address, exam_name, exam_date,
            doctor_name, referring_doctor, examination_fee, total_amount,
            paid_amount, due_amount, payment_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          receipt_no, receipt_date, patient_name,
          String(body.gender || "").trim(), String(body.age || "").trim(),
          String(body.mobile_number || "").trim(), String(body.patient_address || "").trim(),
          exam_name, String(body.exam_date || receipt_date).trim(),
          String(body.doctor_name || "").trim(), String(body.referring_doctor || "").trim(),
          examination_fee, total_amount, paid_amount, due_amount, payment_status
        ).run();

        const insertedId = insertResult.meta?.last_row_id;
        const saved = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?").bind(insertedId).first();
        return jsonResponse({ message: "Receipt saved successfully.", receipt: saved }, 201);
      }

      // PUT /api/receipts/:id OR PUT /api/receipts?id=123
      if (request.method === "PUT") {
        const body = await request.json();
        const id = targetId || Number(body.id);
        if (!Number.isInteger(id) || id <= 0) return jsonResponse({ error: "Invalid receipt ID." }, 400);

        const existing = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?").bind(id).first();
        if (!existing) return jsonResponse({ error: "Receipt not found." }, 404);

        const merged = { ...existing, ...body };
        const { examination_fee, total_amount, paid_amount, due_amount, payment_status } = computePaymentFields(merged);

        await env.DB.prepare(`
          UPDATE receipts SET
            receipt_no = ?, receipt_date = ?, patient_name = ?, gender = ?, age = ?,
            mobile_number = ?, patient_address = ?, exam_name = ?, exam_date = ?,
            doctor_name = ?, referring_doctor = ?, examination_fee = ?, total_amount = ?,
            paid_amount = ?, due_amount = ?, payment_status = ?, updated_at = datetime('now')
          WHERE id = ?
        `).bind(
          String(merged.receipt_no || existing.receipt_no).trim(),
          String(merged.receipt_date || existing.receipt_date).trim(),
          String(merged.patient_name || existing.patient_name).trim(),
          String(merged.gender ?? "").trim(), String(merged.age ?? "").trim(),
          String(merged.mobile_number ?? "").trim(), String(merged.patient_address ?? "").trim(),
          String(merged.exam_name || existing.exam_name).trim(), String(merged.exam_date ?? "").trim(),
          String(merged.doctor_name ?? "").trim(), String(merged.referring_doctor ?? "").trim(),
          examination_fee, total_amount, paid_amount, due_amount, payment_status, id
        ).run();

        const updated = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?").bind(id).first();
        return jsonResponse({ message: "Receipt updated successfully.", receipt: updated });
      }

      // DELETE /api/receipts/:id OR DELETE /api/receipts?id=123
      if (request.method === "DELETE") {
        if (!Number.isInteger(targetId) || targetId <= 0) return jsonResponse({ error: "Invalid receipt ID." }, 400);
        const res = await env.DB.prepare("DELETE FROM receipts WHERE id = ?").bind(targetId).run();
        if (!res.meta || res.meta.changes === 0) return jsonResponse({ error: "Receipt not found." }, 404);
        return jsonResponse({ message: "Receipt deleted successfully.", id: targetId });
      }

      return jsonResponse({ error: "Method not allowed." }, 405);
    } catch (err) {
      if (String(err.message || "").includes("UNIQUE")) {
        return jsonResponse({ error: "This Receipt No. already exists." }, 409);
      }
      return jsonResponse({ error: err.message || "Server error." }, 500);
    }
  }
};
