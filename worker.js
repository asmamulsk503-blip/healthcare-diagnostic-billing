/**
 * HEALTH CARE Diagnostic Centre — Billing & Direct Print Backend
 * Cloudflare Workers + D1 Database (Auto-Migrating Schema + Settings Sync)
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
      bill_time TEXT DEFAULT '',
      patient_name TEXT NOT NULL,
      gender TEXT DEFAULT '',
      age TEXT DEFAULT '',
      mobile_number TEXT DEFAULT '',
      patient_address TEXT DEFAULT '',
      exam_name TEXT NOT NULL,
      exam_date TEXT DEFAULT '',
      doctor_name TEXT DEFAULT '',
      referring_doctor TEXT DEFAULT '',
      billed_by TEXT DEFAULT '',
      payment_mode TEXT DEFAULT 'CASH',
      items_json TEXT DEFAULT '[]',
      examination_fee REAL NOT NULL DEFAULT 0,
      discount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      due_amount REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `).run();

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `).run();

  const migrations = [
    "ALTER TABLE receipts ADD COLUMN bill_time TEXT DEFAULT ''",
    "ALTER TABLE receipts ADD COLUMN billed_by TEXT DEFAULT ''",
    "ALTER TABLE receipts ADD COLUMN payment_mode TEXT DEFAULT 'CASH'",
    "ALTER TABLE receipts ADD COLUMN items_json TEXT DEFAULT '[]'",
    "ALTER TABLE receipts ADD COLUMN discount REAL NOT NULL DEFAULT 0"
  ];
  for (const sql of migrations) {
    try {
      await db.prepare(sql).run();
    } catch (_) {
      // Column already exists
    }
  }
  schemaReady = true;
}

function sanitizeAmount(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

function normalizeItems(rawItems, fallbackName, fallbackDate, fallbackFee) {
  let items = [];
  if (Array.isArray(rawItems)) {
    items = rawItems;
  } else if (typeof rawItems === "string" && rawItems.trim()) {
    try {
      const parsed = JSON.parse(rawItems);
      if (Array.isArray(parsed)) items = parsed;
    } catch (_) {}
  }

  items = items
    .map((it) => ({
      name: String(it.name || it.particulars || "").trim(),
      category: String(it.category || "PATHOLOGY").trim().toUpperCase(),
      report_on: String(it.report_on || it.reportOn || fallbackDate || "").trim(),
      charge: sanitizeAmount(it.charge ?? it.charges ?? it.fee ?? 0)
    }))
    .filter((it) => it.name.length > 0);

  if (items.length === 0 && fallbackName) {
    items = [{
      name: String(fallbackName).trim(),
      category: "DIAGNOSTIC",
      report_on: String(fallbackDate || "").trim(),
      charge: sanitizeAmount(fallbackFee)
    }];
  }
  return items;
}

function computePaymentFields(body, items) {
  const itemsSum = items.reduce((acc, it) => acc + sanitizeAmount(it.charge), 0);
  const examination_fee = items.length > 0
    ? Math.round(itemsSum * 100) / 100
    : sanitizeAmount(body.examination_fee);
  const discount = Math.min(sanitizeAmount(body.discount), examination_fee);
  const total_amount = Math.max(0, Math.round((examination_fee - discount) * 100) / 100);
  const paid_amount = sanitizeAmount(body.paid_amount);
  const due_amount = Math.max(0, Math.round((total_amount - paid_amount) * 100) / 100);

  let payment_status = String(body.payment_status || "").toUpperCase().trim();
  if (payment_status !== "PAID" && payment_status !== "PENDING") {
    payment_status = due_amount <= 0 && total_amount > 0 ? "PAID" : "PENDING";
  }

  const allowedModes = ["CASH", "UPI", "CARD", "MIXED"];
  let payment_mode = String(body.payment_mode || "CASH").toUpperCase().trim();
  if (!allowedModes.includes(payment_mode)) payment_mode = "CASH";

  return { examination_fee, discount, total_amount, paid_amount, due_amount, payment_status, payment_mode };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "");
    const action = (url.searchParams.get("action") || "").trim().toLowerCase();

    // 1. Health check
    if (request.method === "GET" && (pathname === "/api/health" || (pathname === "/api/receipts" && action === "health"))) {
      if (!env || !env.DB) return jsonResponse({ ok: false, database: "unbound" }, 200);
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

    // 2. App Settings (UPI ID & Payee Name synced across all devices)
    if (pathname === "/api/settings") {
      if (!env || !env.DB) return jsonResponse({ error: "Database unavailable." }, 503);
      try {
        await ensureSchema(env.DB);

        if (request.method === "GET") {
          const { results } = await env.DB.prepare("SELECT key, value FROM app_settings").all();
          const settings = {};
          for (const row of (results || [])) {
            settings[row.key] = row.value;
          }
          return jsonResponse({ settings });
        }

        if (request.method === "PUT" || request.method === "POST") {
          const body = await request.json();
          const upi_id = String(body.upi_id ?? "").trim();
          const upi_name = String(body.upi_name ?? "HEALTH CARE DIAGNOSTIC CENTRE").trim() || "HEALTH CARE DIAGNOSTIC CENTRE";

          await env.DB.prepare(`
            INSERT INTO app_settings (key, value, updated_at) VALUES ('upi_id', ?, datetime('now'))
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
          `).bind(upi_id).run();

          await env.DB.prepare(`
            INSERT INTO app_settings (key, value, updated_at) VALUES ('upi_name', ?, datetime('now'))
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
          `).bind(upi_name).run();

          return jsonResponse({ message: "Settings saved.", settings: { upi_id, upi_name } });
        }

        return jsonResponse({ error: "Method not allowed." }, 405);
      } catch (err) {
        return jsonResponse({ error: err.message || "Settings error." }, 500);
      }
    }

    // 3. Receipts CRUD
    const idMatch = pathname.match(/^\/api\/receipts\/(\d+)$/);
    const isReceiptsRoot = pathname === "/api/receipts";
    if (!isReceiptsRoot && !idMatch) return new Response("Not Found", { status: 404 });
    if (!env || !env.DB) return jsonResponse({ error: "Database unavailable." }, 503);

    try {
      await ensureSchema(env.DB);
      const targetId = idMatch ? Number(idMatch[1]) : (url.searchParams.get("id") ? Number(url.searchParams.get("id")) : null);

      if (request.method === "GET" && targetId) {
        const row = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?").bind(targetId).first();
        return row ? jsonResponse({ receipt: row }) : jsonResponse({ error: "Receipt not found." }, 404);
      }

      if (request.method === "GET" && isReceiptsRoot) {
        const search = (url.searchParams.get("search") || "").trim();
        const status = (url.searchParams.get("status") || "ALL").toUpperCase().trim();
        const date = (url.searchParams.get("date") || "").trim();
        const today = (url.searchParams.get("today") || new Date().toISOString().slice(0, 10)).trim();
        const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "300", 10), 1), 1000);

        const conditions = [];
        const params = [];
        if (search) {
          conditions.push("(receipt_no LIKE ? OR patient_name LIKE ? OR mobile_number LIKE ? OR exam_name LIKE ? OR referring_doctor LIKE ?)");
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
        params.push(limit);
        const { results } = await env.DB.prepare(`SELECT * FROM receipts ${whereClause} ORDER BY id DESC LIMIT ?`).bind(...params).all();

        const stats = await env.DB.prepare(`
          SELECT COUNT(*) AS total_count,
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
        return jsonResponse({
          receipts: results || [],
          stats: stats || { total_count: 0, total_billed: 0, total_paid: 0, total_due: 0, paid_count: 0, pending_count: 0, today_count: 0, today_paid: 0 },
          next_receipt_seq: (lastRow ? Number(lastRow.id) : 0) + 1
        });
      }

      if (request.method === "POST" && isReceiptsRoot) {
        const body = await request.json();
        const patient_name = String(body.patient_name || "").trim();
        const receipt_date = String(body.receipt_date || "").trim() || new Date().toISOString().slice(0, 10);
        const items = normalizeItems(body.items || body.items_json, body.exam_name, body.exam_date || receipt_date, body.examination_fee);
        const exam_name = items.length > 0 ? items.map((i) => i.name).join(", ") : String(body.exam_name || "").trim();

        if (!patient_name) return jsonResponse({ error: "Patient Name is required." }, 400);
        if (!exam_name) return jsonResponse({ error: "Please add at least one Test / Investigation." }, 400);

        let receipt_no = String(body.receipt_no || "").trim();
        if (!receipt_no) {
          const lastRow = await env.DB.prepare("SELECT id FROM receipts ORDER BY id DESC LIMIT 1").first();
          receipt_no = `HCDC-${new Date().getFullYear()}-${String((lastRow ? Number(lastRow.id) : 0) + 1).padStart(4, "0")}`;
        }

        const { examination_fee, discount, total_amount, paid_amount, due_amount, payment_status, payment_mode } = computePaymentFields(body, items);

        const res = await env.DB.prepare(`
          INSERT INTO receipts (
            receipt_no, receipt_date, bill_time, patient_name, gender, age,
            mobile_number, patient_address, exam_name, exam_date,
            doctor_name, referring_doctor, billed_by, payment_mode, items_json,
            examination_fee, discount, total_amount, paid_amount, due_amount, payment_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          receipt_no,
          receipt_date,
          String(body.bill_time || "").trim(),
          patient_name,
          String(body.gender || "").trim(),
          String(body.age || "").trim(),
          String(body.mobile_number || "").trim(),
          String(body.patient_address || "").trim(),
          exam_name,
          String(body.exam_date || (items[0]?.report_on) || receipt_date).trim(),
          String(body.doctor_name || "").trim(),
          String(body.referring_doctor || "").trim(),
          String(body.billed_by || "").trim(),
          payment_mode,
          JSON.stringify(items),
          examination_fee,
          discount,
          total_amount,
          paid_amount,
          due_amount,
          payment_status
        ).run();

        const saved = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?").bind(res.meta?.last_row_id).first();
        return jsonResponse({ message: "Receipt saved successfully.", receipt: saved }, 201);
      }

      if (request.method === "PUT") {
        const body = await request.json();
        const id = targetId || Number(body.id);
        const existing = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?").bind(id).first();
        if (!existing) return jsonResponse({ error: "Receipt not found." }, 404);

        const merged = { ...existing, ...body };
        const items = normalizeItems(
          body.items !== undefined ? body.items : (body.items_json !== undefined ? body.items_json : existing.items_json),
          merged.exam_name,
          merged.exam_date || merged.receipt_date,
          merged.examination_fee
        );
        const exam_name = items.length > 0 ? items.map((i) => i.name).join(", ") : String(merged.exam_name || existing.exam_name).trim();
        const { examination_fee, discount, total_amount, paid_amount, due_amount, payment_status, payment_mode } = computePaymentFields(merged, items);

        await env.DB.prepare(`
          UPDATE receipts SET
            receipt_no=?, receipt_date=?, bill_time=?, patient_name=?, gender=?, age=?,
            mobile_number=?, patient_address=?, exam_name=?, exam_date=?,
            doctor_name=?, referring_doctor=?, billed_by=?, payment_mode=?, items_json=?,
            examination_fee=?, discount=?, total_amount=?, paid_amount=?, due_amount=?,
            payment_status=?, updated_at=datetime('now')
          WHERE id=?
        `).bind(
          String(merged.receipt_no || existing.receipt_no).trim(),
          String(merged.receipt_date || existing.receipt_date).trim(),
          String(merged.bill_time ?? "").trim(),
          String(merged.patient_name || existing.patient_name).trim(),
          String(merged.gender ?? "").trim(),
          String(merged.age ?? "").trim(),
          String(merged.mobile_number ?? "").trim(),
          String(merged.patient_address ?? "").trim(),
          exam_name,
          String(merged.exam_date ?? "").trim(),
          String(merged.doctor_name ?? "").trim(),
          String(merged.referring_doctor ?? "").trim(),
          String(merged.billed_by ?? "").trim(),
          payment_mode,
          JSON.stringify(items),
          examination_fee,
          discount,
          total_amount,
          paid_amount,
          due_amount,
          payment_status,
          id
        ).run();

        const updated = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?").bind(id).first();
        return jsonResponse({ message: "Receipt updated successfully.", receipt: updated });
      }

      if (request.method === "DELETE") {
        const res = await env.DB.prepare("DELETE FROM receipts WHERE id = ?").bind(targetId).run();
        if (!res.meta || res.meta.changes === 0) return jsonResponse({ error: "Receipt not found." }, 404);
        return jsonResponse({ message: "Receipt deleted successfully.", id: targetId });
      }

      return jsonResponse({ error: "Method not allowed." }, 405);
    } catch (err) {
      if (String(err.message || "").includes("UNIQUE")) return jsonResponse({ error: "This Bill No. already exists." }, 409);
      return jsonResponse({ error: err.message || "Server error." }, 500);
    }
  }
};
