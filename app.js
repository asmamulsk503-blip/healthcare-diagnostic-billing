/**
 * HEALTH CARE Diagnostic Centre — Full-Stack Billing & Direct Print App (v2.0)
 * Backend: Cloudflare Pages Functions + Cloudflare D1 (with automatic LocalStorage fallback)
 * Developed by Asmamul (@asmamul.07)
 */

const LOCAL_KEY = "hcdc_receipts_local_v2";
const THEME_KEY = "hcdc_theme_v2";

const state = {
  mode: "checking", // "cloud" | "local"
  receipts: [],
  nextSeq: 1,
  manualTotalEdited: false,
  manualStatusEdited: false
};

const el = (id) => document.getElementById(id);

const formFields = [
  "receipt_no",
  "receipt_date",
  "patient_name",
  "gender",
  "age",
  "mobile_number",
  "patient_address",
  "exam_name",
  "exam_date",
  "doctor_name",
  "referring_doctor",
  "examination_fee",
  "total_amount",
  "paid_amount",
  "due_amount",
  "payment_status"
];

function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDisplayDate(iso) {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatMoney(num) {
  const n = Number(num) || 0;
  return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function generateReceiptNo(seq) {
  const yr = new Date().getFullYear();
  return `HCDC-${yr}-${String(seq).padStart(4, "0")}`;
}

function showToast(msg, isError = false) {
  const toast = el("toast");
  toast.textContent = msg;
  toast.style.background = isError ? "#991b1b" : "#0f172a";
  toast.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.hidden = true;
  }, 3200);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* ================= THEME TOGGLE ================= */
function initTheme() {
  const saved = localStorage.getItem(THEME_KEY) || "light";
  applyTheme(saved);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  el("themeIcon").textContent = theme === "dark" ? "☀️" : "🌙";
  localStorage.setItem(THEME_KEY, theme);
}

/* ================= LIVE PREVIEW & CALCULATIONS ================= */
function recalculateAmounts() {
  const fee = Math.max(0, Number(el("examination_fee").value) || 0);
  if (!state.manualTotalEdited) {
    el("total_amount").value = fee ? fee : "";
  }
  const total = Math.max(0, Number(el("total_amount").value) || 0);
  const paid = Math.max(0, Number(el("paid_amount").value) || 0);
  const due = Math.max(0, Math.round((total - paid) * 100) / 100);
  el("due_amount").value = due;

  if (!state.manualStatusEdited) {
    el("payment_status").value = due <= 0 && total > 0 ? "PAID" : "PENDING";
  }
  syncPreview();
}

function syncPreview() {
  el("pv_receipt_no").textContent = el("receipt_no").value.trim() || "";
  el("pv_receipt_date").textContent = formatDisplayDate(el("receipt_date").value);
  el("pv_patient_name").textContent = el("patient_name").value.trim();
  el("pv_gender").textContent = el("gender").value;
  el("pv_age").textContent = el("age").value.trim();
  el("pv_mobile_number").textContent = el("mobile_number").value.trim();
  el("pv_patient_address").textContent = el("patient_address").value.trim();

  el("pv_exam_name").textContent = el("exam_name").value.trim();
  el("pv_exam_date").textContent = formatDisplayDate(el("exam_date").value);
  el("pv_doctor_name").textContent = el("doctor_name").value.trim();
  el("pv_referring_doctor").textContent = el("referring_doctor").value.trim();

  const fee = Number(el("examination_fee").value) || 0;
  const total = Number(el("total_amount").value) || 0;
  const paid = Number(el("paid_amount").value) || 0;
  const due = Math.max(0, Math.round((total - paid) * 100) / 100);

  el("pv_examination_fee").textContent = formatMoney(fee);
  el("pv_total_amount").textContent = formatMoney(total);
  el("pv_paid_amount").textContent = formatMoney(paid);
  el("pv_due_amount").textContent = formatMoney(due);

  const status = el("payment_status").value || "PENDING";
  const statusPill = el("pv_payment_status");
  statusPill.textContent = status;
  statusPill.classList.toggle("is-paid", status === "PAID");
  statusPill.classList.toggle("is-pending", status !== "PAID");
}

function collectFormData() {
  return {
    receipt_no: el("receipt_no").value.trim(),
    receipt_date: el("receipt_date").value || todayISO(),
    patient_name: el("patient_name").value.trim(),
    gender: el("gender").value,
    age: el("age").value.trim(),
    mobile_number: el("mobile_number").value.trim(),
    patient_address: el("patient_address").value.trim(),
    exam_name: el("exam_name").value.trim(),
    exam_date: el("exam_date").value || el("receipt_date").value || todayISO(),
    doctor_name: el("doctor_name").value.trim(),
    referring_doctor: el("referring_doctor").value.trim(),
    examination_fee: Number(el("examination_fee").value) || 0,
    total_amount: Number(el("total_amount").value) || 0,
    paid_amount: Number(el("paid_amount").value) || 0,
    due_amount: Number(el("due_amount").value) || 0,
    payment_status: el("payment_status").value
  };
}

function resetForm(keepReceiptSeq = true) {
  el("receiptForm").reset();
  el("editingId").value = "";
  el("formHeading").textContent = "Create New Bill Receipt";
  el("saveAndPrintBtn").textContent = "🖨️ Save & Print Bill";
  el("saveOnlyBtn").textContent = "💾 Save Only";
  state.manualTotalEdited = false;
  state.manualStatusEdited = false;

  const today = todayISO();
  el("receipt_date").value = today;
  el("exam_date").value = today;
  el("due_amount").value = "0";
  el("payment_status").value = "PENDING";
  if (keepReceiptSeq) {
    el("receipt_no").value = generateReceiptNo(state.nextSeq);
  }
  syncPreview();
}

function loadReceiptIntoForm(rec, isEditing = true) {
  el("editingId").value = isEditing ? String(rec.id) : "";
  el("formHeading").textContent = isEditing ? `Editing Receipt: ${rec.receipt_no}` : "Create New Bill Receipt";
  el("saveAndPrintBtn").textContent = isEditing ? "🖨️ Update & Print Bill" : "🖨️ Save & Print Bill";
  el("saveOnlyBtn").textContent = isEditing ? "💾 Update Only" : "💾 Save Only";

  state.manualTotalEdited = true;
  state.manualStatusEdited = true;

  el("receipt_no").value = rec.receipt_no || "";
  el("receipt_date").value = rec.receipt_date || todayISO();
  el("patient_name").value = rec.patient_name || "";
  el("gender").value = rec.gender || "";
  el("age").value = rec.age || "";
  el("mobile_number").value = rec.mobile_number || "";
  el("patient_address").value = rec.patient_address || "";
  el("exam_name").value = rec.exam_name || "";
  el("exam_date").value = rec.exam_date || rec.receipt_date || todayISO();
  el("doctor_name").value = rec.doctor_name || "";
  el("referring_doctor").value = rec.referring_doctor || "";
  el("examination_fee").value = rec.examination_fee ?? 0;
  el("total_amount").value = rec.total_amount ?? 0;
  el("paid_amount").value = rec.paid_amount ?? 0;
  el("due_amount").value = rec.due_amount ?? 0;
  el("payment_status").value = rec.payment_status || "PENDING";

  syncPreview();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ================= WHATSAPP SHARE ================= */
function shareReceiptOnWhatsApp(rec) {
  const data = rec || collectFormData();
  if (!data.patient_name) {
    showToast("Enter Patient Name first to share receipt.", true);
    return;
  }
  const phoneDigits = String(data.mobile_number || "").replace(/\D/g, "");
  const waPhone = phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits;

  const lines = [
    "*HEALTH CARE Diagnostic Centre*",
    "Rejinagar, Murshidabad (Near Traffic More)",
    "------------------------------",
    `*Receipt No.:* ${data.receipt_no}`,
    `*Date:* ${formatDisplayDate(data.receipt_date)}`,
    `*Patient:* ${data.patient_name}${data.age ? ` (${data.age})` : ""}`,
    `*Examination:* ${data.exam_name}`,
    data.doctor_name ? `*Doctor:* ${data.doctor_name}` : "",
    "------------------------------",
    `*Total Amount:* ₹${formatMoney(data.total_amount)}`,
    `*Paid Amount:* ₹${formatMoney(data.paid_amount)}`,
    `*Due Amount:* ₹${formatMoney(data.due_amount)}`,
    `*Payment Status:* ${data.payment_status}`,
    "------------------------------",
    "Thank you for choosing HEALTH CARE Diagnostic Centre.",
    "Contact: +91 82509 28825 / +91 75479 70749"
  ].filter(Boolean);

  const encoded = encodeURIComponent(lines.join("\n"));
  const url = waPhone ? `https://wa.me/${waPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
  window.open(url, "_blank", "noopener,noreferrer");
}

/* ================= STORAGE LAYER (CLOUDFLARE D1 + LOCAL FALLBACK) ================= */
function setDbBadge(mode) {
  const badge = el("dbStatusBadge");
  const text = el("dbStatusText");
  badge.classList.remove("status-checking", "status-online", "status-local");
  if (mode === "cloud") {
    badge.classList.add("status-online");
    text.textContent = "Cloudflare D1 Live";
  } else {
    badge.classList.add("status-local");
    text.textContent = "Local Offline Mode";
  }
}

async function detectBackend() {
  if (window.location.protocol === "file:") {
    state.mode = "local";
    setDbBadge("local");
    return;
  }
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (data.ok && data.database === "connected") {
        state.mode = "cloud";
        setDbBadge("cloud");
        return;
      }
    }
  } catch (_) {
    // Fallback to local storage
  }
  state.mode = "local";
  setDbBadge("local");
}

function getLocalReceipts() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveLocalReceipts(list) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
}

async function fetchReceipts() {
  const search = el("searchInput").value.trim();
  const status = el("statusFilter").value;
  const date = el("dateFilter").value;
  const today = todayISO();

  if (state.mode === "cloud") {
    const params = new URLSearchParams();
    params.set("today", today);
    if (search) params.set("search", search);
    if (status && status !== "ALL") params.set("status", status);
    if (date) params.set("date", date);

    const res = await fetch(`/api/receipts?${params.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to load receipts");

    state.receipts = data.receipts || [];
    state.nextSeq = data.next_receipt_seq || (state.receipts.length + 1);
    updateStats(data.stats);
    renderTable(state.receipts);
  } else {
    const all = getLocalReceipts();
    const maxId = all.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
    state.nextSeq = maxId + 1;

    const filtered = all.filter((r) => {
      if (status !== "ALL" && r.payment_status !== status) return false;
      if (date && r.receipt_date !== date) return false;
      if (search) {
        const q = search.toLowerCase();
        const hay = `${r.receipt_no} ${r.patient_name} ${r.mobile_number} ${r.exam_name} ${r.doctor_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    state.receipts = filtered;
    const stats = all.reduce((acc, r) => {
      acc.total_count += 1;
      acc.total_billed += Number(r.total_amount) || 0;
      acc.total_paid += Number(r.paid_amount) || 0;
      acc.total_due += Number(r.due_amount) || 0;
      if (r.payment_status === "PAID") acc.paid_count += 1;
      else acc.pending_count += 1;
      if (r.receipt_date === today) {
        acc.today_count += 1;
        acc.today_paid += Number(r.paid_amount) || 0;
      }
      return acc;
    }, {
      total_count: 0, total_billed: 0, total_paid: 0, total_due: 0,
      paid_count: 0, pending_count: 0, today_count: 0, today_paid: 0
    });

    updateStats(stats);
    renderTable(filtered);
  }

  if (!el("editingId").value && !el("patient_name").value.trim()) {
    el("receipt_no").value = generateReceiptNo(state.nextSeq);
    syncPreview();
  }
}

async function saveReceiptRecord(payload, editingId) {
  if (state.mode === "cloud") {
    const url = editingId ? `/api/receipts/${editingId}` : "/api/receipts";
    const method = editingId ? "PUT" : "POST";
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to save receipt");
    return data.receipt;
  } else {
    const all = getLocalReceipts();
    if (editingId) {
      const idx = all.findIndex((r) => String(r.id) === String(editingId));
      if (idx === -1) throw new Error("Receipt not found");
      all[idx] = { ...all[idx], ...payload, id: all[idx].id };
      saveLocalReceipts(all);
      return all[idx];
    } else {
      if (all.some((r) => r.receipt_no === payload.receipt_no)) {
        throw new Error("Receipt No. already exists!");
      }
      const nextId = all.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
      const rec = { ...payload, id: nextId, created_at: new Date().toISOString() };
      all.unshift(rec);
      saveLocalReceipts(all);
      return rec;
    }
  }
}

async function deleteReceiptRecord(id) {
  if (state.mode === "cloud") {
    const res = await fetch(`/api/receipts/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Delete failed");
  } else {
    const all = getLocalReceipts().filter((r) => String(r.id) !== String(id));
    saveLocalReceipts(all);
  }
}

/* ================= RENDER STATS & TABLE ================= */
function updateStats(stats) {
  el("statTodayPaid").textContent = `₹${formatMoney(stats.today_paid)}`;
  el("statTodayCount").textContent = `${stats.today_count ?? 0} bills today`;
  el("statTotalCount").textContent = stats.total_count ?? 0;
  el("statPaidPending").textContent = `${stats.paid_count ?? 0} Paid • ${stats.pending_count ?? 0} Pending`;
  el("statTotalPaid").textContent = `₹${formatMoney(stats.total_paid)}`;
  el("statTotalBilledSub").textContent = `Total Billed: ₹${formatMoney(stats.total_billed)}`;
  el("statTotalDue").textContent = `₹${formatMoney(stats.total_due)}`;
}

function renderTable(list) {
  const tbody = el("recordsTableBody");
  if (!list || list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="empty-cell">No receipts found. Create your first bill above!</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map((r) => {
    const isPaid = r.payment_status === "PAID";
    return `
      <tr>
        <td><strong>${escapeHtml(r.receipt_no)}</strong></td>
        <td>${escapeHtml(formatDisplayDate(r.receipt_date))}</td>
        <td>
          <strong>${escapeHtml(r.patient_name)}</strong>
          <span class="sub-text">${escapeHtml([r.gender, r.age, r.mobile_number].filter(Boolean).join(" • "))}</span>
        </td>
        <td>
          <strong>${escapeHtml(r.exam_name)}</strong>
          <span class="sub-text">${escapeHtml(r.doctor_name ? `Dr: ${r.doctor_name}` : "")}</span>
        </td>
        <td>₹${formatMoney(r.total_amount)}</td>
        <td>₹${formatMoney(r.paid_amount)}</td>
        <td>${Number(r.due_amount) > 0 ? `<strong style="color:#d97706">₹${formatMoney(r.due_amount)}</strong>` : "₹0.00"}</td>
        <td><span class="badge ${isPaid ? "badge-paid" : "badge-pending"}">${escapeHtml(r.payment_status)}</span></td>
        <td>
          <div class="action-group">
            <button type="button" class="btn btn-outline btn-sm" data-action="print" data-id="${r.id}" title="Load & Print">🖨️</button>
            <button type="button" class="btn btn-outline btn-sm" data-action="whatsapp" data-id="${r.id}" title="Send on WhatsApp">💬</button>
            <button type="button" class="btn btn-outline btn-sm" data-action="edit" data-id="${r.id}" title="Edit">✏️</button>
            ${!isPaid ? `<button type="button" class="btn btn-soft-green btn-sm" data-action="clear-due" data-id="${r.id}" title="Mark Fully Paid">✓ Paid</button>` : ""}
            <button type="button" class="btn btn-danger-sm btn-sm" data-action="delete" data-id="${r.id}" title="Delete">🗑️</button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

/* ================= CSV EXPORT ================= */
function exportToCSV() {
  if (!state.receipts.length) {
    showToast("No receipts to export.", true);
    return;
  }
  const headers = [
    "Receipt No", "Date", "Patient Name", "Gender", "Age", "Mobile",
    "Address", "Exam Name", "Exam Date", "Doctor", "Referring Doctor",
    "Exam Fee", "Total Amount", "Paid Amount", "Due Amount", "Status"
  ];
  const rows = state.receipts.map((r) => [
    r.receipt_no, r.receipt_date, r.patient_name, r.gender, r.age, r.mobile_number,
    r.patient_address, r.exam_name, r.exam_date, r.doctor_name, r.referring_doctor,
    r.examination_fee, r.total_amount, r.paid_amount, r.due_amount, r.payment_status
  ].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","));

  const csv = [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `HEALTH_CARE_Bills_${todayISO()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("Billing report exported as Excel CSV!");
}

/* ================= EVENT LISTENERS ================= */
async function handleSave(andPrint) {
  const form = el("receiptForm");
  if (!form.reportValidity()) return;

  const payload = collectFormData();
  const editingId = el("editingId").value;

  try {
    const saved = await saveReceiptRecord(payload, editingId);
    showToast(editingId ? "Receipt updated successfully!" : "Receipt saved to database!");
    await fetchReceipts();

    if (andPrint) {
      loadReceiptIntoForm(saved, true);
      setTimeout(() => {
        window.print();
      }, 150);
    } else if (!editingId) {
      resetForm(true);
    }
  } catch (err) {
    showToast(err.message || "Error saving receipt", true);
  }
}

function setupEvents() {
  // Theme Switch
  el("themeToggleBtn").addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "dark" ? "light" : "dark");
  });

  // Form Inputs Live Binding
  formFields.forEach((id) => {
    const node = el(id);
    if (!node) return;
    node.addEventListener("input", () => {
      if (id === "total_amount") state.manualTotalEdited = true;
      if (id === "payment_status") state.manualStatusEdited = true;
      if (id === "examination_fee" || id === "total_amount" || id === "paid_amount") {
        recalculateAmounts();
      } else {
        syncPreview();
      }
    });
    node.addEventListener("change", () => {
      if (id === "payment_status") state.manualStatusEdited = true;
      syncPreview();
    });
  });

  // Quick Exam Chips
  el("examQuickChips").addEventListener("click", (e) => {
    if (e.target.id === "clearExamBtn") {
      el("exam_name").value = "";
      el("examination_fee").value = "";
      state.manualTotalEdited = false;
      recalculateAmounts();
      return;
    }
    const chip = e.target.closest(".chip[data-exam]");
    if (!chip) return;
    const exam = chip.dataset.exam;
    const fee = Number(chip.dataset.fee) || 0;
    const currentExam = el("exam_name").value.trim();
    if (!currentExam) {
      el("exam_name").value = exam;
      el("examination_fee").value = fee;
    } else if (!currentExam.includes(exam)) {
      el("exam_name").value = `${currentExam}, ${exam}`;
      el("examination_fee").value = (Number(el("examination_fee").value) || 0) + fee;
    }
    state.manualTotalEdited = false;
    recalculateAmounts();
  });

  // Quick Payment Buttons
  el("markFullPaidBtn").addEventListener("click", () => {
    const total = Number(el("total_amount").value) || Number(el("examination_fee").value) || 0;
    el("total_amount").value = total;
    el("paid_amount").value = total;
    state.manualStatusEdited = false;
    recalculateAmounts();
  });

  el("markUnpaidBtn").addEventListener("click", () => {
    el("paid_amount").value = 0;
    state.manualStatusEdited = false;
    recalculateAmounts();
  });

  // Form Actions
  el("receiptForm").addEventListener("submit", (e) => {
    e.preventDefault();
    handleSave(true);
  });

  el("saveOnlyBtn").addEventListener("click", () => handleSave(false));
  el("printOnlyBtn").addEventListener("click", () => window.print());
  el("whatsappShareBtn").addEventListener("click", () => shareReceiptOnWhatsApp());
  el("newBillBtn").addEventListener("click", () => resetForm(true));

  // Print Paper Size Selector
  el("paperSizeSelect").addEventListener("change", (e) => {
    const paper = el("printableReceipt");
    paper.classList.remove("size-a5", "size-a4");
    paper.classList.add(`size-${e.target.value}`);
  });

  // Search & Filter
  let searchTimer;
  el("searchInput").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => fetchReceipts().catch((e) => showToast(e.message, true)), 220);
  });
  el("statusFilter").addEventListener("change", () => fetchReceipts().catch((e) => showToast(e.message, true)));
  el("dateFilter").addEventListener("change", () => fetchReceipts().catch((e) => showToast(e.message, true)));
  el("todayFilterBtn").addEventListener("click", () => {
    el("dateFilter").value = todayISO();
    fetchReceipts().catch((e) => showToast(e.message, true));
  });
  el("clearFiltersBtn").addEventListener("click", () => {
    el("searchInput").value = "";
    el("statusFilter").value = "ALL";
    el("dateFilter").value = "";
    fetchReceipts().catch((e) => showToast(e.message, true));
  });
  el("exportCsvBtn").addEventListener("click", exportToCSV);

  // Table Row Actions
  el("recordsTableBody").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const rec = state.receipts.find((r) => String(r.id) === String(id));
    if (!rec) return;

    if (action === "edit") {
      loadReceiptIntoForm(rec, true);
      showToast(`Loaded ${rec.receipt_no} for editing.`);
    } else if (action === "print") {
      loadReceiptIntoForm(rec, true);
      setTimeout(() => window.print(), 150);
    } else if (action === "whatsapp") {
      shareReceiptOnWhatsApp(rec);
    } else if (action === "clear-due") {
      if (!confirm(`Mark receipt ${rec.receipt_no} as FULLY PAID (₹${formatMoney(rec.total_amount)})?`)) return;
      try {
        await saveReceiptRecord({
          ...rec,
          paid_amount: rec.total_amount,
          due_amount: 0,
          payment_status: "PAID"
        }, rec.id);
        showToast(`${rec.receipt_no} marked as PAID!`);
        await fetchReceipts();
      } catch (err) {
        showToast(err.message, true);
      }
    } else if (action === "delete") {
      if (!confirm(`Delete receipt ${rec.receipt_no} for ${rec.patient_name}?`)) return;
      try {
        await deleteReceiptRecord(rec.id);
        if (el("editingId").value === String(rec.id)) {
          resetForm(true);
        }
        showToast(`Deleted ${rec.receipt_no}.`);
        await fetchReceipts();
      } catch (err) {
        showToast(err.message, true);
      }
    }
  });

  // Developer Support Modal
  const modal = el("supportModal");
  el("openSupportBtn").addEventListener("click", () => { modal.hidden = false; });
  el("closeSupportBtn").addEventListener("click", () => { modal.hidden = true; });
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.hidden = true;
  });
  el("copyHandleBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText("@asmamul.07");
      showToast("Copied @asmamul.07 to clipboard!");
    } catch {
      showToast("Instagram handle: @asmamul.07");
    }
  });
}

/* ================= INIT ================= */
(async function init() {
  initTheme();
  setupEvents();
  resetForm(false);
  await detectBackend();
  try {
    await fetchReceipts();
  } catch (err) {
    showToast(err.message || "Could not fetch receipts", true);
  }
})();
