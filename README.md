# Sudarshan Solar — Official Website, ERP & Customer Portal

Complete production-ready web repository for **Sudarshan Solar** (Rajkot, Gujarat — 360490), including:
- Public Solar EPC landing page (Residential, Commercial, Industrial, PM Surya Ghar Estimator, Verified Hardware Brands, EN/ગુજરાતી/हिंदी switcher, Light/Dark Mode, Marketing Privacy Policy at `/#privacy-policy`).
- Integrated **Admin / Office ERP Panel** (RBAC login, 11 KPIs, Create Project, unique customer tokens, Document Verification & Name Consistency Matrix, 5-Stage Progress Tracker, WhatsApp 7-template notifications, Excel CSV & PDF export, Audit Trail).
- Integrated **Customer Document Upload & Tracking Portal** (8 required documents, PDF/JPG/PNG preview, live 5-stage tracker).
- Production **Supabase PostgreSQL backend** (`supabase/schema.sql` and `supabase/edge-functions/customer-portal/index.ts`).

## Quick Deploy to GitHub & Vercel
1. Create a new GitHub repository (e.g., `sudarshan-solar`).
2. Extract this zip and upload all files (`index.html`, `vercel.json`, `.gitignore`, `README.md`, `supabase/`) to the repository root.
3. Connect the GitHub repository to **Vercel** (Framework Preset: `Other`, Build Command: leave empty, Output Directory: `.`) or enable **GitHub Pages** (`Settings -> Pages -> Deploy from main / root`).
4. Optional Production Cloud Sync: Run `supabase/schema.sql` in your Supabase SQL Editor and deploy `supabase/edge-functions/customer-portal/index.ts`.
