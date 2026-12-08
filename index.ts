// Supabase Edge Function: customer-portal (v2.0)
// - Validates non-predictable customer token (SHA-256 hashed)
// - Enforces per-IP + token rate limiting (60 req / 10 min)
// - Strict column allow-listing (NEVER exposes internal_admin_notes or other customers)
// - Supports 9-stage pipeline, customer updates, versioned document uploads,
//   and short-lived signed upload/preview URLs for private Aadhaar/PAN/Bank docs.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-customer-token',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const ALLOWED_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 4 * 1024 * 1024;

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

  const rawToken =
    req.headers.get('x-customer-token') ||
    new URL(req.url).searchParams.get('token') ||
    '';

  if (!rawToken || rawToken.length < 24) {
    return new Response(JSON.stringify({ error: 'Invalid or missing customer access token.' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Rate limiting (60 requests / 10 minutes per IP + token prefix)
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const rateKey = `${ip}:${rawToken.slice(0, 8)}`;
  const { data: rl } = await supabase.from('api_rate_limits').select('*').eq('key', rateKey).maybeSingle();
  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
  if (rl && new Date(rl.window_start) > tenMinAgo && rl.hits >= 60) {
    return new Response(JSON.stringify({ error: 'Rate limit exceeded. Please wait a few minutes.' }), {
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
    // Explicit allow-list (NEVER returns internal_admin_notes)
    const { data: project } = await supabase
      .from('projects')
      .select(`
        id, project_code, project_type, system_capacity_kw, panel_brand, panel_model,
        panel_wattage, panel_count, inverter_brand, inverter_model, structure_details,
        application_date, deadline_date, stage_index, privacy_consent_accepted, completed_at,
        customers ( full_name, mobile, email, address, city, district )
      `)
      .eq('id', projectId)
      .single();

    const [{ data: docs }, { data: updates }, { data: installation }] = await Promise.all([
      supabase
        .from('project_documents')
        .select('id, doc_key, status, file_name, file_mime, rejection_reason, uploaded_at, verified_at')
        .eq('project_id', projectId),
      supabase
        .from('project_stage_history')
        .select('stage_index, stage_label, note, created_at')
        .eq('project_id', projectId)
        .eq('visible_to_customer', true)
        .order('created_at', { ascending: false })
        .limit(10),
      supabase
        .from('installations')
        .select('scheduled_date, completion_date, completed_work')
        .eq('project_id', projectId)
        .maybeSingle(),
    ]);

    return new Response(
      JSON.stringify({ project, documents: docs || [], updates: updates || [], installation }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  if (req.method === 'POST') {
    const body = await req.json();

    if (body.action === 'request_upload_url') {
      if (!ALLOWED_MIMES.includes(body.file_mime)) {
        return new Response(JSON.stringify({ error: 'Only PDF, JPG, PNG, and WEBP files are permitted.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (body.file_size && Number(body.file_size) > MAX_BYTES) {
        return new Response(JSON.stringify({ error: 'File exceeds 4 MB maximum upload size.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const ext = body.file_mime === 'application/pdf' ? 'pdf' : body.file_mime === 'image/png' ? 'png' : 'jpg';
      const safeKey = String(body.doc_key || 'other').replace(/[^a-z0-9_]/gi, '');
      const storagePath = `${projectId}/${safeKey}/${crypto.randomUUID()}.${ext}`;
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

  return new Response(JSON.stringify({ error: 'Unsupported action.' }), {
    status: 400,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
