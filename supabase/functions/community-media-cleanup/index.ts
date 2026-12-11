import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: corsHeaders });

  const expected = Deno.env.get("COMMUNITY_MEDIA_CLEANUP_SECRET") ?? "";
  const supplied = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!expected || supplied.length !== expected.length || supplied !== expected) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    return new Response(JSON.stringify({ error: "Server configuration is incomplete" }), { status: 500, headers: corsHeaders });
  }

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const cutoff = new Date().toISOString();
  const { data: expired, error: selectError } = await supabase
    .from("community_post_media")
    .select("id,storage_path")
    .lte("expires_at", cutoff)
    .order("expires_at", { ascending: true })
    .limit(200);

  if (selectError) return new Response(JSON.stringify({ error: selectError.message }), { status: 500, headers: corsHeaders });
  if (!expired?.length) return new Response(JSON.stringify({ deleted: 0 }), { status: 200, headers: corsHeaders });

  const paths = expired.map((row) => row.storage_path);
  const { error: storageError } = await supabase.storage.from("community-media").remove(paths);
  if (storageError) return new Response(JSON.stringify({ error: "Storage cleanup failed", detail: storageError.message }), { status: 500, headers: corsHeaders });

  const ids = expired.map((row) => row.id);
  const { error: deleteError } = await supabase.from("community_post_media").delete().in("id", ids);
  if (deleteError) return new Response(JSON.stringify({ error: "Metadata cleanup failed", detail: deleteError.message }), { status: 500, headers: corsHeaders });

  return new Response(JSON.stringify({ deleted: ids.length, cutoff }), { status: 200, headers: corsHeaders });
});
