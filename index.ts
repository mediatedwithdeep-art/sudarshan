// Supabase Edge Function: customer-portal
// Validates non-predictable customer token (SHA-256 hashed), enforces rate limiting,
// strips internal_admin_notes, and issues short-lived signed upload/preview URLs
// for private Aadhaar, PAN, Banking, and Property Tax documents.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-customer-token',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const rawToken = req.headers.get('x-customer-token') || new URL(req.url).searchParams.get('token') || '';
  if (!rawToken || rawToken.length < 24) {
    return new Response(JSON.stringify({ error: 'Invalid or missing access token' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Basic rate-limit check per IP + token prefix (max 60 requests / 10 min)
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const rateKey = `${ip}:${rawToken.slice(0, 8)}`;
  const { data: rl } = await supabase.from('api_rate_limits').select('*').eq('key', rateKey).maybeSingle();
  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
  if (rl && new Date(rl.window_start) > tenMinAgo && rl.hits >= 60) {
    return new Response(JSON.stringify({ error: 'Too many requests. Please wait a few minutes.' }), {
      status: 429,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  await supabase.from('api_rate_limits').upsert({
    key: rateKey,
    hits: rl && new Date(rl.window_start) > tenMinAgo ? rl.hits + 1 : 1,
    window_start: rl && new Date(rl.window_start) > tenMinAgo ? rl.window_start : new Date().toISOString(),
  });

  // Validate active, non-expired token hash
  const tokenHash = await sha256Hex(rawToken);
  const { data: tokenRow } = await supabase
    .from('customer_tokens')
    .select('project_id, is_active, expires_at')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (!tokenRow || !tokenRow.is_active || (tokenRow.expires_at && new Date(tokenRow.expires_at) < new Date())) {
    return new Response(JSON.stringify({ error: 'This customer link is disabled or expired. Contact Sudarshan Solar.' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const projectId = tokenRow.project_id;

  if (req.method === 'GET') {
    // Explicit column allow-list (NEVER exposes internal_admin_notes or other customers)
    const { data: project } = await supabase
      .from('projects')
      .select(`
        id, project_code, customer_name, mobile, email, address, project_type,
        system_capacity_kw, panel_brand, panel_wattage, panel_count, inverter_brand,
        application_date, stage_1_docs_submitted, stage_1_date,
        stage_2_payment_received, stage_2_date, stage_3_material_dispatched, stage_3_date,
        stage_4_installation_completed, stage_4_date, stage_5_subsidy_collected, stage_5_date,
        completed_at, privacy_consent_accepted
      `)
      .eq('id', projectId)
      .single();

    const [{ data: docs }, { data: payment }, { data: dispatch }, { data: installation }, { data: subsidy }] =
      await Promise.all([
        supabase.from('project_documents').select('doc_key, file_name, file_mime, text_value, status, rejection_remarks, uploaded_at, verified_at').eq('project_id', projectId),
        supabase.from('project_payments').select('total_amount, advance_amount, remaining_amount, payment_date, payment_method, transaction_ref').eq('project_id', projectId).maybeSingle(),
        supabase.from('project_dispatch').select('dispatch_date, solar_panel_details, panel_quantity, inverter_details, material_description, dispatch_remarks').eq('project_id', projectId).maybeSingle(),
        supabase.from('project_installation').select('start_date, completion_date, installed_capacity_kw, remarks').eq('project_id', projectId).maybeSingle(),
        supabase.from('project_subsidy').select('application_status, application_date, subsidy_amount, received_date, reference_number').eq('project_id', projectId).maybeSingle(),
      ]);

    return new Response(
      JSON.stringify({ project, documents: docs || [], payment, dispatch, installation, subsidy }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  if (req.method === 'POST') {
    const body = await req.json();
    if (body.action === 'request_upload_url') {
      const allowedMimes = ['application/pdf', 'image/jpeg', 'image/png'];
      if (!allowedMimes.includes(body.file_mime)) {
        return new Response(JSON.stringify({ error: 'Only PDF, JPG, and PNG files are allowed.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const ext = body.file_mime === 'application/pdf' ? 'pdf' : body.file_mime === 'image/png' ? 'png' : 'jpg';
      const storagePath = `${projectId}/${body.doc_key}/${crypto.randomUUID()}.${ext}`;
      const { data: signed, error } = await supabase.storage
        .from('customer-documents')
        .createSignedUploadUrl(storagePath);
      if (error) {
        return new Response(JSON.stringify({ error: error.message }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ signed_url: signed.signedUrl, storage_path: storagePath }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  }

  return new Response(JSON.stringify({ error: 'Unsupported action' }), {
    status: 400,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
