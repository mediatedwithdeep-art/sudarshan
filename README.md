# Sudarshan Solar — Enterprise ERP v2.0, Public Website & Customer Portal

Upgraded production repository for **Sudarshan Solar** (Rajkot, Gujarat — 360490), preserving the complete public Solar EPC website while transforming the Admin ERP and Customer Portal into a 13-module SaaS Solar EPC Management System.

## What Was Upgraded
- **Security & Zero Hardcoded Credentials**: Removed all hardcoded admin credentials (`admin@sudarshansolar.com` / `Sudarshan@2026`). Replaced with a First-Time Super Admin Setup Wizard, salted SHA-256 password hashing, 5-attempt login rate-limiting, custom confirmation dialogs before destructive actions, and Supabase Auth/RLS support.
- **Non-Destructive Data Migration**: Existing `sudarshan_solar_erp_v1` browser records automatically migrate to `sudarshan_solar_erp_v2` on load without deleting customers or breaking existing `#/customer/<token>` links.
- **13 Enterprise ERP Modules**: Overview Dashboard (10 live KPIs + 3 Chart.js charts + Tasks + Deadlines), Customers & CRM (duplicate phone/consumer protection + 360° profile), Projects Management (9-stage visual pipeline + Table view), Document Verification (zoomable preview, version history, manual-review-only Name Consistency Matrix), Installation Management (crew, site visit, photos, handover checklist), Sales & Quotations (PDF generator + revisions), Payments & Finance (collected vs contracted separation + receipts), Inventory & Materials (low-stock alerts + project allocation), Reports & Analytics (8 reports + CSV/PDF), Notifications Centre, Employees & 6-Role Granular RBAC, Activity & Audit Logs, and Settings & Validated Backup.
- **Upgraded Mobile-First Customer Portal**: Isolated per-project access via revocable token, 9-stage progress timeline, project updates feed, clear rejection reasons, versioned file re-uploads, and 1-tap WhatsApp support.

## Deployment (GitHub Pages / Vercel + Supabase)
1. Push `index.html`, `vercel.json`, `README.md`, and `supabase/` to your GitHub repository (`mediatedwithdeep-art/lushora`).
2. Deploy to GitHub Pages (`Settings → Pages → main / root`) or Vercel (Framework: `Other`, Output Directory: `.`).
3. **Production Shared Database (Supabase)**:
   - Run `supabase/schema.sql` in your Supabase SQL Editor to create all tables, RLS policies, and the private `customer-documents` storage bucket.
   - Deploy `supabase/edge-functions/customer-portal/index.ts` via Supabase CLI (`supabase functions deploy customer-portal`).
   - In the ERP under **Settings & Backup**, enter your Supabase Project URL and Public Anon Key (**never** paste the `service_role` key into frontend code).
   - Rotate any previously exposed credentials immediately.
