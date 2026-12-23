/**
 * HEALTH CARE Diagnostic Centre — Billing & Receipt Portal
 * Developed by Asmamul (@asmamul.07) | g.dev/asmamul
 */

const LOCAL_STORAGE_KEY = "hcdc_receipts_cache_v3";
const STAFF_STORAGE_KEY = "hcdc_last_billed_by";
const UPI_SETTINGS_KEY = "hcdc_upi_settings_v1";

const state = {
  isLiveDb: false,
  receipts: [],
  nextSeq: 1,
  lastQrText: "",
  upiId: "",
  upiName: "HEALTH CARE DIAGNOSTIC CENTRE"
};

const $ = (id) => document.getElementById(id);

function todayISO() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function currentTime12h() {
  return new Date().toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  }).toUpperCase();
}

function formatDateDisplay(iso) {
  if (!iso) return "—";
  const parts = String(iso).split("-");
  if (parts.length !== 3) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  return `${parts[2]} ${months[mIdx]} ${parts[0]}`;
}

function formatMoney(n) {
  const num = Number(n);
  return (Number.isFinite(num) ? num : 0).toFixed(2);
}

function formatINR(n) {
  const num = Number(n) || 0;
  return `₹${num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function showToast(msg) {
  const toast = $("toast");
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function numberToIndianWords(amount) {
  const num = Math.round(Number(amount) || 0);
  if (num <= 0) return "Rupees Zero only";

  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  const twoDigits = (n) => (n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : ""));
  const threeDigits = (n) => (n < 100 ? twoDigits(n) : ones[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " + twoDigits(n % 100) : ""));

  let n = num;
  const parts = [];
  const crore = Math.floor(n / 10000000); n %= 10000000;
  const lakh = Math.floor(n / 100000); n %= 100000;
  const thousand = Math.floor(n / 1000); n %= 1000;

  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n) parts.push(threeDigits(n));

  return `Rupees ${parts.join(" ")} only`;
}

// =========================================
// UPI PAYMENT ENGINE (SETTINGS + DYNAMIC QR)
// =========================================
function buildUpiUri(amount, billNo, patientName) {
  if (!state.upiId) return "";
  const amt = Math.max(0, Number(amount) || 0).toFixed(2);
  const note = `Bill ${billNo || ""}${patientName && patientName !== "—" ? " - " + patientName.slice(0, 24) : ""}`.trim();
  const params = new URLSearchParams({
    pa: state.upiId,
    pn: state.upiName || "HEALTH CARE DIAGNOSTIC CENTRE",
    cu: "INR",
    tn: note
  });
  if (Number(amt) > 0) params.set("am", amt);
  return `upi://pay?${params.toString()}`;
}

function updateUpiDot() {
  const dot = $("upiConfigDot");
  if (!dot) return;
  dot.classList.toggle("configured", Boolean(state.upiId));
}

function loadLocalUpiSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(UPI_SETTINGS_KEY) || "{}");
    if (saved.upi_id) state.upiId = String(saved.upi_id).trim();
    if (saved.upi_name) state.upiName = String(saved.upi_name).trim();
  } catch (_) {}
  updateUpiDot();
}

function saveLocalUpiSettings() {
  localStorage.setItem(UPI_SETTINGS_KEY, JSON.stringify({
    upi_id: state.upiId,
    upi_name: state.upiName
  }));
  updateUpiDot();
}

async function syncUpiSettingsFromServer() {
  loadLocalUpiSettings();
  if (!state.isLiveDb) return;
  try {
    const res = await fetch("/api/settings", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.settings) {
      if (data.settings.upi_id !== undefined) state.upiId = String(data.settings.upi_id).trim();
      if (data.settings.upi_name) state.upiName = String(data.settings.upi_name).trim();
      saveLocalUpiSettings();
      updateLivePreview();
    }
  } catch (_) {}
}

async function persistUpiSettings(upiId, upiName) {
  state.upiId = String(upiId || "").trim();
  state.upiName = String(upiName || "").trim() || "HEALTH CARE DIAGNOSTIC CENTRE";
  saveLocalUpiSettings();

  if (state.isLiveDb) {
    try {
      await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ upi_id: state.upiId, upi_name: state.upiName })
      });
    } catch (_) {}
  }

  state.lastQrText = "";
  updateLivePreview();
}

function openUpiSettingsModal() {
  $("upiIdInput").value = state.upiId || "";
  $("upiNameInput").value = state.upiName || "HEALTH CARE DIAGNOSTIC CENTRE";
  $("upiSettingsModal").classList.add("open");
  $("upiSettingsModal").setAttribute("aria-hidden", "false");
  setTimeout(() => $("upiIdInput").focus(), 100);
}

function closeUpiSettingsModal() {
  $("upiSettingsModal").classList.remove("open");
  $("upiSettingsModal").setAttribute("aria-hidden", "true");
}

function openUpiPayModal() {
  if (!state.upiId) {
    showToast("Add the clinic's UPI ID first to generate payment QR");
    openUpiSettingsModal();
    return;
  }

  const net = Number($("netAmount").value) || 0;
  const due = Number($("dueAmount").value) || 0;
  const payable = due > 0 ? due : net;

  if (payable <= 0) {
    showToast("Add tests with a fee first to generate UPI QR");
    return;
  }

  const billNo = $("receiptNo").value.trim() || "HCDC-2026-0001";
  const patientName = $("patientName").value.trim() || "Walk-in Patient";
  const upiUri = buildUpiUri(payable, billNo, patientName);

  $("upiPayModalTitle").textContent = state.upiName || "HEALTH CARE DIAGNOSTIC CENTRE";
  $("upiPayMeta").textContent = `Invoice ${billNo} • ${patientName}`;
  $("upiPayAmountLabel").textContent = due > 0 && due < net ? "BALANCE DUE TO PAY" : "TOTAL AMOUNT TO PAY";
  $("upiPayAmountValue").textContent = formatINR(payable);
  $("upiPayIdDisplay").textContent = `UPI ID: ${state.upiId}`;

  const qrContainer = $("upiModalQrBox");
  qrContainer.innerHTML = "";
  if (typeof window.QRCode === "function") {
    new window.QRCode(qrContainer, {
      text: upiUri,
      width: 210,
      height: 210,
      colorDark: "#0b2545",
      colorLight: "#ffffff",
      correctLevel: window.QRCode.CorrectLevel.M
    });
  } else {
    qrContainer.innerHTML = `<span style="color:#0f172a;font-size:12px;">QR library loading...</span>`;
  }

  $("upiPayModal").classList.add("open");
  $("upiPayModal").setAttribute("aria-hidden", "false");
}

function closeUpiPayModal() {
  $("upiPayModal").classList.remove("open");
  $("upiPayModal").setAttribute("aria-hidden", "true");
}

// =========================================
// DYNAMIC TEST ROWS
// =========================================
function addTestRow(name = "", reportOn = "", charge = "", category = "DIAGNOSTIC") {
  const container = $("testRowsContainer");
  const row = document.createElement("div");
  row.className = "test-row";
  row.dataset.category = category || "DIAGNOSTIC";
  const defaultReportDate = reportOn || $("receiptDate").value || todayISO();

  row.innerHTML = `
    <span class="test-idx">1</span>
    <input type="text" class="row-name" placeholder="Test / Investigation Name" value="${escapeAttr(name)}" />
    <input type="date" class="row-date" value="${escapeAttr(defaultReportDate)}" title="Report Delivery Date" />
    <input type="number" class="row-charge mono-input" min="0" step="0.01" placeholder="Fee" value="${charge !== "" ? escapeAttr(charge) : ""}" />
    <button type="button" class="remove-row-btn" title="Remove row">×</button>
  `;

  row.querySelector(".remove-row-btn").addEventListener("click", () => {
    if (container.children.length <= 1) {
      row.querySelector(".row-name").value = "";
      row.querySelector(".row-charge").value = "";
    } else {
      row.remove();
    }
    renumberTestRows();
    recalculateTotals();
  });

  row.querySelectorAll("input").forEach((inp) => {
    inp.addEventListener("input", () => recalculateTotals());
  });

  container.appendChild(row);
  renumberTestRows();
  recalculateTotals();
}

function renumberTestRows() {
  const rows = $("testRowsContainer").querySelectorAll(".test-row");
  rows.forEach((row, idx) => {
    row.querySelector(".test-idx").textContent = `${idx + 1}.`;
  });
}

function getTestItemsFromForm() {
  const rows = $("testRowsContainer").querySelectorAll(".test-row");
  const items = [];
  rows.forEach((row) => {
    const name = row.querySelector(".row-name").value.trim();
    const report_on = row.querySelector(".row-date").value || $("receiptDate").value || todayISO();
    const charge = Math.max(0, Number(row.querySelector(".row-charge").value) || 0);
    const category = row.dataset.category || "DIAGNOSTIC";
    if (name || charge > 0) {
      items.push({ name: name || "Diagnostic Test", category, report_on, charge: Math.round(charge * 100) / 100 });
    }
  });
  return items;
}

function setTestItemsInForm(items) {
  const container = $("testRowsContainer");
  container.innerHTML = "";
  if (!items || items.length === 0) {
    addTestRow("", $("receiptDate").value || todayISO(), "");
    return;
  }
  items.forEach((it) => {
    addTestRow(it.name || "", it.report_on || $("receiptDate").value || todayISO(), it.charge ?? "", it.category || "DIAGNOSTIC");
  });
}

function recalculateTotals(autoSyncPaid = false) {
  const items = getTestItemsFromForm();
  const gross = items.reduce((sum, it) => sum + (Number(it.charge) || 0), 0);
  const discount = Math.min(Math.max(0, Number($("discountAmount").value) || 0), gross);
  const net = Math.max(0, Math.round((gross - discount) * 100) / 100);

  $("grossAmount").value = formatMoney(gross);
  $("netAmount").value = formatMoney(net);

  if (autoSyncPaid) {
    $("paidAmount").value = formatMoney(net);
  }

  const paid = Math.max(0, Number($("paidAmount").value) || 0);
  const due = Math.max(0, Math.round((net - paid) * 100) / 100);
  $("dueAmount").value = formatMoney(due);

  if (net > 0 && due <= 0) {
    $("paymentStatus").value = "PAID";
  } else if (due > 0) {
    $("paymentStatus").value = "PENDING";
  }

  updateLivePreview();
}

// =========================================
// LIVE RECEIPT PREVIEW + SMART QR
// =========================================
function updateLivePreview() {
  const billNo = $("receiptNo").value.trim() || "HCDC-2026-0001";
  const dateVal = $("receiptDate").value || todayISO();
  const timeVal = $("billTime").value.trim() || currentTime12h();
  const patientName = $("patientName").value.trim() || "—";
  const age = $("age").value.trim();
  const gender = $("gender").value.trim();
  const ageGender = age && gender ? `${age} Yrs / ${gender}` : (age ? `${age} Yrs` : (gender || "—"));
  const mobile = $("mobileNumber").value.trim() || "—";
  const referredBy = $("referringDoctor").value.trim() || "Self";
  const address = $("patientAddress").value.trim() || "—";
  const billedBy = $("billedBy").value.trim() || "Reception Desk";
  const payMode = $("paymentMode").value || "CASH";

  const items = getTestItemsFromForm();
  const gross = Number($("grossAmount").value) || 0;
  const discount = Number($("discountAmount").value) || 0;
  const net = Number($("netAmount").value) || 0;
  const paid = Number($("paidAmount").value) || 0;
  const due = Number($("dueAmount").value) || 0;
  const status = $("paymentStatus").value || "PENDING";

  $("pBillNo").textContent = billNo;
  $("pDateTime").textContent = `${formatDateDisplay(dateVal)} • ${timeVal}`;
  $("pPatientName").textContent = patientName.toUpperCase();
  $("pAgeGender").textContent = ageGender;
  $("pMobile").textContent = mobile;
  $("pReferredBy").textContent = referredBy;
  $("pAddress").textContent = address;
  $("pBilledBy").textContent = billedBy;
  $("pPayMode").textContent = payMode;

  const tbody = $("pItemsBody");
  if (items.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="inv-empty">Add tests on the left to preview the official receipt</td></tr>`;
  } else {
    tbody.innerHTML = items.map((it, i) => `
      <tr>
        <td class="t-sl">${String(i + 1).padStart(2, "0")}</td>
        <td>
          <strong>${escapeHtml(it.name)}</strong>
          ${it.category ? `<span class="test-cat-tag">${escapeHtml(it.category)}</span>` : ""}
        </td>
        <td class="t-rep">${escapeHtml(formatDateDisplay(it.report_on))}</td>
        <td class="t-amt mono">₹${formatMoney(it.charge)}</td>
      </tr>
    `).join("");
  }

  $("pTotalAmt").textContent = formatINR(gross);
  if (discount > 0) {
    $("pDiscountRow").style.display = "";
    $("pDiscountAmt").textContent = `-${formatINR(discount)}`;
  } else {
    $("pDiscountRow").style.display = "none";
  }

  $("pNetAmt").textContent = formatINR(net);
  $("pPaidAmt").textContent = formatINR(paid);
  $("pDueAmt").textContent = formatINR(due);
  $("pAmountWords").textContent = numberToIndianWords(net);

  const stamp = $("pStatusStamp");
  if (status === "PAID" && due <= 0) {
    stamp.textContent = "PAID";
    stamp.className = "inv-stamp stamp-paid";
  } else {
    stamp.textContent = due > 0 ? "BALANCE DUE" : "PENDING";
    stamp.className = "inv-stamp stamp-due";
  }

  const sheet = $("receiptPrintArea");
  sheet.classList.toggle("size-a5", $("printSize").value === "a5");
  sheet.classList.toggle("size-a4", $("printSize").value === "a4");

  // Smart QR: If UPI ID is configured and Balance Due > 0, print a scannable Pay Due UPI QR!
  let qrPayload = "";
  if (state.upiId && due > 0) {
    qrPayload = buildUpiUri(due, billNo, patientName);
    $("pQrTitle").textContent = `SCAN TO PAY DUE (${formatINR(due)})`;
    $("pQrDesc").textContent = `Pay via PhonePe / GPay / Paytm • UPI: ${state.upiId}`;
  } else {
    qrPayload = `HEALTH CARE DIAGNOSTIC|${billNo}|${patientName}|Net:${formatMoney(net)}|Paid:${formatMoney(paid)}|Status:${status}`;
    $("pQrTitle").textContent = "RECEIPT VERIFICATION QR";
    $("pQrDesc").textContent = "Scan to verify Invoice No., Patient Name & Payment Status.";
  }
  renderQrCode(qrPayload);
}

function renderQrCode(text) {
  if (text === state.lastQrText) return;
  state.lastQrText = text;
  const box = $("pQrBox");
  box.innerHTML = "";
  if (typeof window.QRCode === "function") {
    try {
      new window.QRCode(box, {
        text,
        width: 60,
        height: 60,
        colorDark: "#0b2545",
        colorLight: "#ffffff",
        correctLevel: window.QRCode.CorrectLevel.L
      });
    } catch (_) {
      box.innerHTML = `<span style="font-size:9px;color:#64748b;">QR</span>`;
    }
  }
}

// =========================================
// LIVE SERVER SYNC & OFFLINE FALLBACK
// =========================================
function setDbBadge(mode) {
  const badge = $("dbStatusBadge");
  const text = $("dbStatusText");
  badge.className = "status-pill";
  if (mode === "live") {
    badge.classList.add("status-live");
    text.textContent = "Online";
  } else {
    badge.classList.add("status-offline");
    text.textContent = "Offline";
  }
}

async function checkDatabaseHealth() {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    if (!res.ok) throw new Error("Health failed");
    const data = await res.json();
    if (data && data.ok) {
      state.isLiveDb = true;
      setDbBadge("live");
      return true;
    }
  } catch (_) {}
  state.isLiveDb = false;
  setDbBadge("offline");
  return false;
}

function getLocalReceipts() {
  try { return JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]"); }
  catch (_) { return []; }
}

function saveLocalReceipts(list) {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
}

async function loadReceipts() {
  const search = $("searchInput").value.trim();
  const status = $("statusFilter").value;
  const date = $("dateFilter").value;
  const today = todayISO();

  if (state.isLiveDb) {
    try {
      const qs = new URLSearchParams({ search, status, date, today, limit: "300" });
      const res = await fetch(`/api/receipts?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Load failed");
      const data = await res.json();
      state.receipts = data.receipts || [];
      state.nextSeq = data.next_receipt_seq || (state.receipts.length + 1);
      renderKPIs(data.stats);
      renderHistoryTable(state.receipts);
      if (!$("editId").value && !$("patientName").value.trim()) {
        $("receiptNo").value = generateBillNo(state.nextSeq);
        updateLivePreview();
      }
      return;
    } catch (_) {
      showToast("Connection issue — showing saved local bills");
    }
  }

  let list = getLocalReceipts();
  const stats = computeLocalStats(list, today);
  state.nextSeq = (list.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0)) + 1;

  if (search) {
    const s = search.toLowerCase();
    list = list.filter((r) => `${r.receipt_no} ${r.patient_name} ${r.mobile_number} ${r.exam_name} ${r.referring_doctor}`.toLowerCase().includes(s));
  }
  if (status === "PAID" || status === "PENDING") list = list.filter((r) => r.payment_status === status);
  if (date) list = list.filter((r) => r.receipt_date === date);

  state.receipts = list;
  renderKPIs(stats);
  renderHistoryTable(list);
  if (!$("editId").value && !$("patientName").value.trim()) {
    $("receiptNo").value = generateBillNo(state.nextSeq);
    updateLivePreview();
  }
}

function computeLocalStats(list, today) {
  return list.reduce((acc, r) => {
    acc.total_count++;
    acc.total_billed += Number(r.total_amount) || 0;
    acc.total_paid += Number(r.paid_amount) || 0;
    acc.total_due += Number(r.due_amount) || 0;
    if (r.payment_status === "PAID") acc.paid_count++;
    else acc.pending_count++;
    if (r.receipt_date === today) {
      acc.today_count++;
      acc.today_paid += Number(r.paid_amount) || 0;
    }
    return acc;
  }, { total_count: 0, total_billed: 0, total_paid: 0, total_due: 0, paid_count: 0, pending_count: 0, today_count: 0, today_paid: 0 });
}

function renderKPIs(stats = {}) {
  const billed = Number(stats.total_billed) || 0;
  const paid = Number(stats.total_paid) || 0;
  const rate = billed > 0 ? Math.min(100, Math.round((paid / billed) * 100)) : 100;

  $("kpiTodayCash").textContent = formatINR(stats.today_paid || 0);
  $("kpiTodayCount").textContent = `${stats.today_count || 0} bills issued today`;
  $("kpiTotalReceipts").textContent = stats.total_count || 0;
  $("kpiPaidPending").textContent = `${stats.paid_count || 0} Paid • ${stats.pending_count || 0} Pending`;
  $("kpiTotalCollected").textContent = formatINR(paid);
  $("kpiTotalBilled").textContent = `Billed: ${formatINR(billed)}`;
  $("kpiRecoveryRate").textContent = `${rate}%`;
  $("kpiBarFill").style.width = `${rate}%`;
  $("kpiTotalDue").textContent = formatINR(stats.total_due || 0);
}

function parseReceiptItems(r) {
  if (r.items_json) {
    try {
      const arr = JSON.parse(r.items_json);
      if (Array.isArray(arr) && arr.length > 0) return arr;
    } catch (_) {}
  }
  return [{
    name: r.exam_name || "Diagnostic Test",
    category: "DIAGNOSTIC",
    report_on: r.exam_date || r.receipt_date,
    charge: Number(r.examination_fee || r.total_amount || 0)
  }];
}

function renderHistoryTable(list) {
  const tbody = $("historyTableBody");
  if (!list || list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No saved bills yet. Create your first bill above.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map((r) => {
    const items = parseReceiptItems(r);
    const testsPreview = items.length > 1
      ? `${escapeHtml(items[0].name)} <small>(+${items.length - 1} more)</small>`
      : escapeHtml(items[0]?.name || r.exam_name || "—");
    const badgeClass = r.payment_status === "PAID" ? "badge-paid" : "badge-pending";

    return `
      <tr>
        <td><strong class="mono">${escapeHtml(r.receipt_no)}</strong><br><small>${escapeHtml(formatDateDisplay(r.receipt_date))} ${escapeHtml(r.bill_time || "")}</small></td>
        <td><strong>${escapeHtml(r.patient_name)}</strong><br><small>${escapeHtml(r.mobile_number || "No mobile")} &bull; ${escapeHtml(r.payment_mode || "CASH")}</small></td>
        <td>${testsPreview}</td>
        <td class="mono">
          <strong>${formatINR(r.total_amount)}</strong><br>
          <small>Paid: ${formatINR(r.paid_amount)} • Due: ${formatINR(r.due_amount)}</small>
        </td>
        <td><span class="badge ${badgeClass}">${escapeHtml(r.payment_status)}</span></td>
        <td>
          <div class="action-group">
            <button type="button" class="tbl-btn" onclick="loadBillIntoForm(${r.id}, false)">Edit</button>
            <button type="button" class="tbl-btn" onclick="loadBillIntoForm(${r.id}, true)">Print</button>
            ${r.payment_status !== "PAID" ? `<button type="button" class="tbl-btn" onclick="markBillPaid(${r.id})">Mark Paid</button>` : ""}
            <button type="button" class="tbl-btn del" onclick="deleteBill(${r.id})">Delete</button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

function generateBillNo(seq) {
  return `HCDC-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`;
}

function collectPayload() {
  const items = getTestItemsFromForm();
  return {
    receipt_no: $("receiptNo").value.trim(),
    receipt_date: $("receiptDate").value || todayISO(),
    bill_time: $("billTime").value.trim() || currentTime12h(),
    patient_name: $("patientName").value.trim(),
    age: $("age").value.trim(),
    gender: $("gender").value.trim(),
    mobile_number: $("mobileNumber").value.trim(),
    referring_doctor: $("referringDoctor").value.trim(),
    patient_address: $("patientAddress").value.trim(),
    billed_by: $("billedBy").value.trim() || "Reception Desk",
    payment_mode: $("paymentMode").value || "CASH",
    items,
    exam_name: items.map((i) => i.name).join(", "),
    exam_date: items[0]?.report_on || $("receiptDate").value || todayISO(),
    examination_fee: Number($("grossAmount").value) || 0,
    discount: Number($("discountAmount").value) || 0,
    total_amount: Number($("netAmount").value) || 0,
    paid_amount: Number($("paidAmount").value) || 0,
    due_amount: Number($("dueAmount").value) || 0,
    payment_status: $("paymentStatus").value
  };
}

async function saveBill(printAfter = false) {
  const payload = collectPayload();
  if (!payload.patient_name) {
    showToast("Please enter Patient Full Name");
    $("patientName").focus();
    return false;
  }
  if (!payload.items || payload.items.length === 0) {
    showToast("Please add at least one test");
    return false;
  }

  localStorage.setItem(STAFF_STORAGE_KEY, payload.billed_by);
  const editId = $("editId").value;

  if (state.isLiveDb) {
    try {
      const url = editId ? `/api/receipts/${editId}` : "/api/receipts";
      const method = editId ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Could not save bill");
        return false;
      }
      showToast(editId ? "Bill updated successfully" : "Bill saved successfully");
      await loadReceipts();
      if (printAfter) setTimeout(() => window.print(), 240);
      if (!editId && !printAfter) resetForm();
      return true;
    } catch (_) {
      showToast("Network error while saving");
      return false;
    }
  }

  const list = getLocalReceipts();
  if (editId) {
    const idx = list.findIndex((r) => String(r.id) === String(editId));
    if (idx !== -1) list[idx] = { ...list[idx], ...payload, items_json: JSON.stringify(payload.items) };
  } else {
    const newId = (list.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0)) + 1;
    list.unshift({ id: newId, ...payload, items_json: JSON.stringify(payload.items) });
  }
  saveLocalReceipts(list);
  showToast("Bill saved locally (Offline)");
  await loadReceipts();
  if (printAfter) setTimeout(() => window.print(), 240);
  if (!editId && !printAfter) resetForm();
  return true;
}

window.loadBillIntoForm = function(id, printNow = false) {
  const r = state.receipts.find((item) => String(item.id) === String(id));
  if (!r) return;

  $("editId").value = r.id;
  $("formModeTitle").textContent = `Editing Bill: ${r.receipt_no}`;
  $("saveBtn").textContent = "Update Bill";

  $("receiptNo").value = r.receipt_no || "";
  $("receiptDate").value = r.receipt_date || todayISO();
  $("billTime").value = r.bill_time || currentTime12h();
  $("patientName").value = r.patient_name || "";
  $("age").value = r.age || "";
  $("gender").value = r.gender || "";
  $("mobileNumber").value = r.mobile_number || "";
  $("referringDoctor").value = r.referring_doctor || "";
  $("patientAddress").value = r.patient_address || "";
  $("billedBy").value = r.billed_by || localStorage.getItem(STAFF_STORAGE_KEY) || "Reception Desk";
  $("paymentMode").value = r.payment_mode || "CASH";
  $("discountAmount").value = r.discount || 0;
  $("paidAmount").value = r.paid_amount || 0;
  $("paymentStatus").value = r.payment_status || "PENDING";

  setTestItemsInForm(parseReceiptItems(r));
  recalculateTotals(false);
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (printNow) setTimeout(() => window.print(), 300);
};

window.markBillPaid = async function(id) {
  const r = state.receipts.find((item) => String(item.id) === String(id));
  if (!r) return;
  if (state.isLiveDb) {
    const res = await fetch(`/api/receipts/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paid_amount: r.total_amount, payment_status: "PAID" })
    });
    if (res.ok) {
      showToast(`Marked ${r.receipt_no} as PAID`);
      loadReceipts();
    }
  } else {
    const list = getLocalReceipts();
    const idx = list.findIndex((x) => String(x.id) === String(id));
    if (idx !== -1) {
      list[idx].paid_amount = list[idx].total_amount;
      list[idx].due_amount = 0;
      list[idx].payment_status = "PAID";
      saveLocalReceipts(list);
      loadReceipts();
    }
  }
};

window.deleteBill = async function(id) {
  if (!confirm("Delete this bill receipt permanently?")) return;
  if (state.isLiveDb) {
    const res = await fetch(`/api/receipts/${id}`, { method: "DELETE" });
    if (res.ok) {
      showToast("Bill deleted");
      if ($("editId").value === String(id)) resetForm();
      loadReceipts();
    }
  } else {
    const list = getLocalReceipts().filter((x) => String(x.id) !== String(id));
    saveLocalReceipts(list);
    showToast("Bill deleted");
    if ($("editId").value === String(id)) resetForm();
    loadReceipts();
  }
};

function resetForm() {
  $("editId").value = "";
  $("formModeTitle").textContent = "New Bill Receipt";
  $("saveBtn").textContent = "Save Bill";
  $("receiptNo").value = generateBillNo(state.nextSeq);
  $("receiptDate").value = todayISO();
  $("billTime").value = currentTime12h();
  $("patientName").value = "";
  $("age").value = "";
  $("gender").value = "";
  $("mobileNumber").value = "";
  $("referringDoctor").value = "";
  $("patientAddress").value = "";
  $("billedBy").value = localStorage.getItem(STAFF_STORAGE_KEY) || "Reception Desk";
  $("paymentMode").value = "CASH";
  $("discountAmount").value = "0";
  $("paidAmount").value = "0";
  $("paymentStatus").value = "PENDING";
  setTestItemsInForm([]);
  recalculateTotals(false);
}

function exportBillsToCSV() {
  if (!state.receipts || state.receipts.length === 0) {
    showToast("No bills available to export");
    return;
  }
  const headers = ["Invoice No", "Date", "Time", "Patient Name", "Age", "Gender", "Mobile", "Referred By", "Tests", "Gross", "Discount", "Net", "Paid", "Due", "Mode", "Status", "Billed By"];
  const rows = state.receipts.map((r) => [
    r.receipt_no, r.receipt_date, r.bill_time || "", r.patient_name, r.age || "", r.gender || "",
    r.mobile_number || "", r.referring_doctor || "", r.exam_name || "",
    formatMoney(r.examination_fee), formatMoney(r.discount || 0), formatMoney(r.total_amount),
    formatMoney(r.paid_amount), formatMoney(r.due_amount), r.payment_mode || "CASH",
    r.payment_status, r.billed_by || ""
  ]);

  const csvContent = [headers, ...rows]
    .map((row) => row.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n");

  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `HEALTH-CARE-Bills-${todayISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast("CSV report downloaded");
}

function shareOnWhatsApp() {
  const p = collectPayload();
  if (!p.patient_name) {
    showToast("Enter Patient Name first to share");
    return;
  }
  const testsText = p.items.map((it, i) => `${i + 1}. ${it.name} — ₹${formatMoney(it.charge)} (Report: ${formatDateDisplay(it.report_on)})`).join("\n");
  const msg = [
    `*HEALTH CARE DIAGNOSTIC CENTRE*`,
    `Rejinagar, Murshidabad (Near Traffic More)`,
    `Ph: +91 82509 28825 / +91 75479 70749`,
    `------------------------------`,
    `*OFFICIAL BILL CUM MONEY RECEIPT*`,
    `Invoice No: *${p.receipt_no}*`,
    `Date: ${formatDateDisplay(p.receipt_date)} | ${p.bill_time}`,
    `Patient: *${p.patient_name}*`,
    p.referring_doctor ? `Referred By: ${p.referring_doctor}` : "",
    `------------------------------`,
    `*Tests:*`,
    testsText,
    `------------------------------`,
    `Net Payable: *₹${formatMoney(p.total_amount)}*`,
    `Amount Paid: ₹${formatMoney(p.paid_amount)} (${p.payment_mode})`,
    `Balance Due: ₹${formatMoney(p.due_amount)} [*${p.payment_status}*]`,
    state.upiId && p.due_amount > 0 ? `Pay Due via UPI ID: *${state.upiId}*` : "",
    `------------------------------`,
    `Please show this receipt when collecting your reports.`
  ].filter(Boolean).join("\n");

  const digits = p.mobile_number.replace(/\D/g, "");
  const phone = digits.length === 10 ? `91${digits}` : digits;
  window.open(phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
}

function startLiveClock() {
  const tick = () => {
    const el = $("liveClockPill");
    if (el) el.textContent = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }).toUpperCase();
  };
  tick();
  setInterval(tick, 10000);
}

function escapeHtml(str) {
  return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, "&#39;");
}

// =========================================
// INITIALIZATION
// =========================================
document.addEventListener("DOMContentLoaded", async () => {
  startLiveClock();
  loadLocalUpiSettings();

  const savedTheme = localStorage.getItem("hcdc_theme_v3");
  if (savedTheme === "light") {
    document.body.classList.remove("dark");
    $("themeToggleBtn").textContent = "🌙";
  } else {
    document.body.classList.add("dark");
    $("themeToggleBtn").textContent = "☀️";
  }

  $("themeToggleBtn").addEventListener("click", () => {
    const isDark = document.body.classList.toggle("dark");
    localStorage.setItem("hcdc_theme_v3", isDark ? "dark" : "light");
    $("themeToggleBtn").textContent = isDark ? "☀️" : "🌙";
  });

  $("modeColorBtn").addEventListener("click", () => {
    $("receiptPrintArea").classList.add("theme-color");
    $("receiptPrintArea").classList.remove("theme-bw");
    $("modeColorBtn").classList.add("active");
    $("modeBwBtn").classList.remove("active");
  });

  $("modeBwBtn").addEventListener("click", () => {
    $("receiptPrintArea").classList.add("theme-bw");
    $("receiptPrintArea").classList.remove("theme-color");
    $("modeBwBtn").classList.add("active");
    $("modeColorBtn").classList.remove("active");
  });

  // Developer Modal
  const openDevModal = () => { $("devModal")?.classList.add("open"); $("devModal")?.setAttribute("aria-hidden", "false"); };
  const closeDevModal = () => { $("devModal")?.classList.remove("open"); $("devModal")?.setAttribute("aria-hidden", "true"); };
  $("footerDevBtn")?.addEventListener("click", openDevModal);
  $("closeDevModalBtn")?.addEventListener("click", closeDevModal);
  $("devModal")?.addEventListener("click", (e) => { if (e.target === $("devModal")) closeDevModal(); });

  // UPI Settings Modal
  $("openUpiSettingsBtn")?.addEventListener("click", openUpiSettingsModal);
  $("closeUpiSettingsBtn")?.addEventListener("click", closeUpiSettingsModal);
  $("upiSettingsModal")?.addEventListener("click", (e) => { if (e.target === $("upiSettingsModal")) closeUpiSettingsModal(); });

  $("upiSettingsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const idVal = $("upiIdInput").value.trim();
    const nameVal = $("upiNameInput").value.trim() || "HEALTH CARE DIAGNOSTIC CENTRE";
    if (!idVal || !idVal.includes("@")) {
      showToast("Please enter a valid UPI ID (e.g. name@bank)");
      $("upiIdInput").focus();
      return;
    }
    await persistUpiSettings(idVal, nameVal);
    closeUpiSettingsModal();
    showToast("Clinic UPI ID saved!");
  });

  $("clearUpiBtn")?.addEventListener("click", async () => {
    await persistUpiSettings("", "HEALTH CARE DIAGNOSTIC CENTRE");
    closeUpiSettingsModal();
    showToast("UPI ID cleared");
  });

  // UPI Payment QR Modal
  $("showUpiQrBtn")?.addEventListener("click", openUpiPayModal);
  $("closeUpiPayModalBtn")?.addEventListener("click", closeUpiPayModal);
  $("upiPayModal")?.addEventListener("click", (e) => { if (e.target === $("upiPayModal")) closeUpiPayModal(); });

  $("editUpiFromPayBtn")?.addEventListener("click", () => {
    closeUpiPayModal();
    openUpiSettingsModal();
  });

  $("confirmUpiPaidBtn")?.addEventListener("click", () => {
    $("paymentMode").value = "UPI";
    $("paidAmount").value = $("netAmount").value;
    recalculateTotals(false);
    closeUpiPayModal();
    showToast("Marked as Paid via UPI — click Save Bill to record");
  });

  // Live Preview Bindings
  ["receiptNo", "receiptDate", "billTime", "patientName", "age", "gender",
   "mobileNumber", "referringDoctor", "patientAddress", "billedBy", "paymentMode", "paymentStatus", "printSize"
  ].forEach((id) => {
    $(id).addEventListener("input", updateLivePreview);
    $(id).addEventListener("change", updateLivePreview);
  });

  $("discountAmount").addEventListener("input", () => recalculateTotals(false));
  $("paidAmount").addEventListener("input", () => recalculateTotals(false));
  $("fullPaidBtn").addEventListener("click", () => {
    $("paidAmount").value = $("netAmount").value;
    recalculateTotals(false);
  });

  $("addTestRowBtn").addEventListener("click", () => addTestRow("", $("receiptDate").value || todayISO(), ""));

  document.querySelectorAll(".chip-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const container = $("testRowsContainer");
      const firstRow = container.querySelector(".test-row");
      const firstEmpty = container.children.length === 1 && !firstRow.querySelector(".row-name").value.trim();
      if (firstEmpty) {
        firstRow.dataset.category = btn.dataset.cat || "DIAGNOSTIC";
        firstRow.querySelector(".row-name").value = btn.dataset.test;
        firstRow.querySelector(".row-charge").value = btn.dataset.fee;
        recalculateTotals(false);
      } else {
        addTestRow(btn.dataset.test, $("receiptDate").value || todayISO(), btn.dataset.fee, btn.dataset.cat || "DIAGNOSTIC");
      }
    });
  });

  $("newBillBtn").addEventListener("click", resetForm);
  $("billingForm").addEventListener("submit", (e) => { e.preventDefault(); saveBill(false); });
  $("savePrintBtn").addEventListener("click", () => saveBill(true));
  $("printOnlyBtn").addEventListener("click", () => window.print());
  $("whatsappBtn").addEventListener("click", shareOnWhatsApp);
  $("exportCsvBtn").addEventListener("click", exportBillsToCSV);

  $("searchInput").addEventListener("input", () => loadReceipts());
  $("statusFilter").addEventListener("change", () => loadReceipts());
  $("dateFilter").addEventListener("change", () => loadReceipts());
  $("clearFilterBtn").addEventListener("click", () => {
    $("searchInput").value = "";
    $("statusFilter").value = "ALL";
    $("dateFilter").value = "";
    loadReceipts();
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveBill(false);
    }
    if (e.key === "Escape") {
      closeDevModal();
      closeUpiPayModal();
      closeUpiSettingsModal();
    }
  });

  resetForm();
  await checkDatabaseHealth();
  await syncUpiSettingsFromServer();
  await loadReceipts();
  updateLivePreview();
});
