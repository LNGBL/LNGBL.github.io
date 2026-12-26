import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ORIGIN = "https://lngbl.github.io";
const cors = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value.trim()));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "METHOD_NOT_ALLOWED" }, 405);
  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return json({ ok: false, error: "AUTH_REQUIRED" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ ok: false, error: "SERVER_CONFIGURATION_ERROR" }, 500);

  const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
  const { data: { user }, error: authError } = await userClient.auth.getUser(authorization.slice(7));
  if (authError || !user) return json({ ok: false, error: "AUTH_REQUIRED" }, 401);

  const body = await req.json().catch(() => ({}));
  const code = String(body.code || "").trim();
  if (!code || code.length > 128) return json({ ok: false, error: "CODE_REQUIRED" }, 400);

  const admin = createClient(url, service, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await admin.rpc("langblue_redeem_international_order", {
    p_account_id: user.id,
    p_code_hash: await sha256(code),
  });
  if (error) {
    console.error("International activation failed:", error);
    return json({ ok: false, error: "ACTIVATION_FAILED" }, 500);
  }
  if (!data?.ok) return json({ ok: false, error: "INVALID_OR_USED_CODE" }, 400);
  return json(data);
});
