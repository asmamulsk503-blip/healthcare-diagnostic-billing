import { ensureSchema, jsonResponse, computePaymentFields, CORS_HEADERS } from "../_lib/db.js";

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.DB) {
    return jsonResponse({ error: "Cloudflare D1 database binding 'DB' is missing." }, 503);
  }

  try {
    await ensureSchema(env.DB);
    const url = new URL(request.url);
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
        total_count: 0,
        total_billed: 0,
        total_paid: 0,
        total_due: 0,
        paid_count: 0,
        pending_count: 0,
        today_count: 0,
        today_paid: 0
      },
      next_receipt_seq: nextNumber
    });
  } catch (err) {
    return jsonResponse({ error: err.message || "Failed to fetch receipts." }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env || !env.DB) {
    return jsonResponse({ error: "Cloudflare D1 database binding 'DB' is missing." }, 503);
  }

  try {
    await ensureSchema(env.DB);
    const body = await request.json();

    const patient_name = String(body.patient_name || "").trim();
    const exam_name = String(body.exam_name || "").trim();
    const receipt_date = String(body.receipt_date || "").trim() || new Date().toISOString().slice(0, 10);

    if (!patient_name) {
      return jsonResponse({ error: "Patient Name is required." }, 400);
    }
    if (!exam_name) {
      return jsonResponse({ error: "Exam Name is required." }, 400);
    }

    let receipt_no = String(body.receipt_no || "").trim();
    if (!receipt_no) {
      const lastRow = await env.DB.prepare("SELECT id FROM receipts ORDER BY id DESC LIMIT 1").first();
      const nextSeq = (lastRow ? Number(lastRow.id) : 0) + 1;
      const yr = new Date().getFullYear();
      receipt_no = `HCDC-${yr}-${String(nextSeq).padStart(4, "0")}`;
    }

    const {
      examination_fee,
      total_amount,
      paid_amount,
      due_amount,
      payment_status
    } = computePaymentFields(body);

    const insertResult = await env.DB.prepare(`
      INSERT INTO receipts (
        receipt_no, receipt_date, patient_name, gender, age,
        mobile_number, patient_address, exam_name, exam_date,
        doctor_name, referring_doctor, examination_fee, total_amount,
        paid_amount, due_amount, payment_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      receipt_no,
      receipt_date,
      patient_name,
      String(body.gender || "").trim(),
      String(body.age || "").trim(),
      String(body.mobile_number || "").trim(),
      String(body.patient_address || "").trim(),
      exam_name,
      String(body.exam_date || receipt_date).trim(),
      String(body.doctor_name || "").trim(),
      String(body.referring_doctor || "").trim(),
      examination_fee,
      total_amount,
      paid_amount,
      due_amount,
      payment_status
    ).run();

    const insertedId = insertResult.meta?.last_row_id;
    const saved = await env.DB.prepare("SELECT * FROM receipts WHERE id = ?").bind(insertedId).first();

    return jsonResponse({ message: "Receipt saved successfully.", receipt: saved }, 201);
  } catch (err) {
    if (String(err.message || "").includes("UNIQUE")) {
      return jsonResponse({ error: "This Receipt No. already exists. Please use a unique Receipt No." }, 409);
    }
    return jsonResponse({ error: err.message || "Failed to save receipt." }, 500);
  }
}
