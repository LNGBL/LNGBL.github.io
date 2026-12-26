import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
const SUPABASE_URL = "https://ocxeyponzzcvlrvwndji.supabase.co";
const SUPABASE_KEY = "sb_publishable_Ciwi3i81I-1_h-rtFF5Djw_ZPthKnRg";
const API_BASE = String(window.LANGBLUE_INTERNATIONAL_API_BASE || "").replace(/\/$/, "");
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
const $ = (id) => document.getElementById(id);
let session = null;
function notice(message, kind = "") { $("notice").textContent = message; $("notice").className = kind; }
async function refreshSession() {
  const { data } = await supabase.auth.getSession();
  session = data.session;
  $("account").textContent = session?.user?.email || (session ? "Signed in" : "Sign in to LangBlue first");
}
$("checkout").addEventListener("click", async () => {
  if (!session) { notice("Please sign in to LangBlue first.", "error"); return; }
  if (!API_BASE) { notice("International checkout service URL has not been configured yet.", "error"); return; }
  $("checkout").disabled = true;
  try {
    const response = await fetch(API_BASE + "/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + session.access_token },
      body: JSON.stringify({ plan_id: $("plan").value })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || "Checkout could not be created.");
    notice("Your checkout is ready: " + data.amount_stars + " Telegram Stars. Opening the bot…", "ok");
    window.location.href = data.telegram_url;
  } catch (error) { notice(error.message || "Checkout failed.", "error"); }
  finally { $("checkout").disabled = false; }
});
$("activate").addEventListener("click", async () => {
  if (!session) { notice("Please sign in to the same LangBlue account used for checkout.", "error"); return; }
  const code = $("activationCode").value.trim();
  if (!code) { notice("Enter the activation code sent by Telegram.", "error"); return; }
  $("activate").disabled = true;
  try {
    const { data, error } = await supabase.functions.invoke("activate-code", { body: { code } });
    if (error) throw error;
    if (!data?.ok) throw new Error(data?.error || "Activation failed.");
    $("activationCode").value = "";
    notice("Subscription activated successfully. Plan: " + (data.plan?.label || data.plan?.id || "active"), "ok");
  } catch (error) { notice(error.message || "Activation failed.", "error"); }
  finally { $("activate").disabled = false; }
});
supabase.auth.onAuthStateChange((_event, next) => { session = next; refreshSession(); });
await refreshSession();
