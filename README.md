# HEALTH CARE Diagnostic Centre — Full-Stack Billing & Direct Print Portal (v2.0)

**Developed by Asmamul** (`@asmamul.07`)

A 100% FREE, production-ready full-stack web application for **HEALTH CARE Diagnostic Centre, Rejinagar, Murshidabad (Near Traffic More)** powered by **Cloudflare Pages + Cloudflare Pages Functions + Cloudflare D1 (SQLite)**.

---

## Key Features (v2.0)
- **Exact Official Bill Payment Receipt Design**: Matches the printed receipt layout (Logo, Blue Wave Banner, Patient Information, Examination Details, Payment Details, 3-column Address/Contact/Support Footer, Thank You Ribbon, Authorized Signature).
- **Direct One-Click Printing (`A5` & `A4`)**: Prints only the clean official receipt; dashboard hides automatically.
- **Permanent Cloud Database (Cloudflare D1)**: Never loses data across restarts or computers. Automatically falls back to Offline Browser Storage if opened locally without internet.
- **Today's Collection & Live Dashboard**: Tracks Today's Cash Collection, Today's Bills, Total Collected, Paid/Pending counts, and Pending Due.
- **WhatsApp Bill Share**: Send formatted bill summaries directly to patients' WhatsApp numbers in 1 click.
- **Dark / Light Theme Toggle**: Comfortable dark mode for receptionists while keeping the printed receipt 100% pure white & official colors.
- **Excel CSV Export**: Export filtered or all billing records anytime.
- **Developer Branding & Support**: `Developed by Asmamul` in footer, `@asmamul.07` Instagram Developer Support popup, and subtle printed bill corner credit.

---

## How to Deploy FREE on GitHub + Cloudflare Pages + D1

### Step 1: Create Cloudflare D1 Database
1. Log in to **Cloudflare Dashboard** (`dash.cloudflare.com`).
2. Go to **Storage & Databases → D1 SQL Database → Create**.
3. Name it `healthcare-bills-db` and click **Create**.
4. Open the **Console** tab inside `healthcare-bills-db`, paste the SQL from `schema.sql`, and click **Execute** *(Note: the backend also auto-creates the table automatically!)*.

### Step 2: Upload to GitHub
1. Create a new repository on GitHub (e.g., `healthcare-diagnostic-billing`).
2. Extract this ZIP, open the folder `healthcare-diagnostic-billing-v2`, and upload all files (`public/`, `functions/`, `schema.sql`, `wrangler.toml`, `package.json`, `README.md`, `.gitignore`) to the root of your repository.

### Step 3: Deploy on Cloudflare Pages
1. In Cloudflare Dashboard, go to **Workers & Pages → Create → Pages → Connect to Git**.
2. Select your repository and configure:
   - **Framework preset:** `None`
   - **Build command:** *(Leave blank)*
   - **Build output directory:** `public`
3. Click **Save and Deploy**.

### Step 4: Bind D1 Database (`DB`)
1. Go to your Pages Project → **Settings → Bindings (or Functions)**.
2. Click **Add binding → D1 database**:
   - **Variable name:** `DB` *(exact uppercase)*
   - **D1 database:** `healthcare-bills-db`
3. Save, then go to **Deployments → Retry deployment** on the latest deploy.
4. Open your live `.pages.dev` website — the top-right status will show **🟢 Cloudflare D1 Live**!

---

## Printing Tip (Important!)
When the Chrome Print window opens, click **More settings** and check ✅ **Background graphics** so the blue headers, logo waves, and status pills print in full original color.
