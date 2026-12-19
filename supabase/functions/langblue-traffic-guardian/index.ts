import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
import { createRemoteJWKSet, jwtVerify } from "https://esm.sh/jose@5.9.6";

const BUCKET = "community-media";
const GRACE_HOURS = 24;
const MAX_OBJECTS_PER_RUN = 1000;
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}

const githubJwks = createRemoteJWKSet(new URL("https://token.actions.githubusercontent.com/.well-known/jwks"));
async function verifyGuardianToken(token: string): Promise<boolean> {
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, githubJwks, {
      issuer: "https://token.actions.githubusercontent.com",
      audience: "langblue-guardian",
    });
    return payload.repository === "LNGBL/LNGBL.github.io" &&
      String(payload.repository_id) === "1377027656" &&
      payload.ref === "refs/heads/main" &&
      payload.workflow_ref === "LNGBL/LNGBL.github.io/.github/workflows/langblue-traffic-guardian.yml@refs/heads/main" &&
      ["schedule", "workflow_dispatch"].includes(String(payload.event_name));
  } catch { return false; }
}

async function checkSupabase(url: string, key: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url + "/rest/v1/", {
        method: "GET",
        headers: { apikey: key, Authorization: "Bearer " + key },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return true;
    } catch { /* Retry one transient failure. */ }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  return false;
}

async function listBucketObjects(client: any, prefix = ""): Promise<string[]> {
  const found: string[] = [];
  for (let offset = 0; offset < 10000 && found.length < MAX_OBJECTS_PER_RUN; offset += 100) {
    const { data, error } = await client.storage.from(BUCKET).list(prefix, {
      limit: 100, offset, sortBy: { column: "name", order: "asc" },
    });
    if (error) throw new Error("Storage list failed: " + error.message);
    const rows = data || [];
    for (const item of rows) {
      const path = prefix ? prefix + "/" + item.name : item.name;
      if (!item.id && !item.metadata) {
        found.push(...await listBucketObjects(client, path));
      } else {
        found.push(path);
      }
      if (found.length >= MAX_OBJECTS_PER_RUN) break;
    }
    if (rows.length < 100) break;
  }
  return found.slice(0, MAX_OBJECTS_PER_RUN);
}

async function cleanupMedia(client: any) {
  const now = new Date();
  const nowIso = now.toISOString();
  let expiredDeleted = 0;
  let orphanDeleted = 0;
  let orphanMarked = 0;
  let missingReferenced = 0;

  const { data: expired, error: expiredError } = await client
    .from("community_post_media")
    .select("id,storage_path")
    .lte("expires_at", nowIso)
    .limit(200);
  if (expiredError) throw new Error("Expired media query failed: " + expiredError.message);

  const expiredRows = (expired || []) as Array<{ id: string; storage_path: string }>;
  if (expiredRows.length) {
    const { error: storageError } = await client.storage.from(BUCKET)
      .remove(expiredRows.map((row: { id: string; storage_path: string }) => row.storage_path));
    if (storageError) throw new Error("Expired media removal failed: " + storageError.message);
    const { error: metadataError } = await client.from("community_post_media")
      .delete().in("id", expiredRows.map((row: { id: string; storage_path: string }) => row.id));
    if (metadataError) throw new Error("Expired media metadata cleanup failed: " + metadataError.message);
    expiredDeleted = expiredRows.length;
  }

  const [postMedia, profileMedia, profiles] = await Promise.all([
    client.from("community_post_media").select("storage_path").gt("expires_at", nowIso).limit(5000),
    client.from("community_profile_media").select("storage_path").limit(5000),
    client.from("community_profiles").select("avatar_path").not("avatar_path", "is", null).limit(5000),
  ]);
  for (const result of [postMedia, profileMedia, profiles]) {
    if (result.error) throw new Error("Media reference query failed: " + result.error.message);
  }

  const referenced = new Set<string>();
  for (const row of postMedia.data || []) referenced.add(row.storage_path);
  for (const row of profileMedia.data || []) referenced.add(row.storage_path);
  for (const row of profiles.data || []) if (row.avatar_path) referenced.add(row.avatar_path);

  const objects = await listBucketObjects(client);
  const objectSet = new Set(objects);
  const scanComplete = objects.length < MAX_OBJECTS_PER_RUN;
  const missingPaths = scanComplete ? [...referenced].filter((path) => !objectSet.has(path)) : [];
  missingReferenced = missingPaths.length;

  const unreferenced = objects.filter((path) => !referenced.has(path));
  const { data: known, error: knownError } = await client.from("community_media_orphan_candidates")
    .select("storage_path,first_seen_at,status").eq("bucket_id", BUCKET)
    .in("storage_path", unreferenced.length ? unreferenced : ["__none__"]);
  if (knownError) throw new Error("Orphan candidate lookup failed: " + knownError.message);
  const knownRows = (known || []) as Array<{ storage_path: string; first_seen_at: string; status: string }>;
  const knownMap = new Map(knownRows.map((row: { storage_path: string; first_seen_at: string; status: string }) => [row.storage_path, row]));

  const newCandidates = unreferenced.filter((path) => !knownMap.has(path)).map((storage_path) => ({
    bucket_id: BUCKET, storage_path, first_seen_at: nowIso, last_seen_at: nowIso,
    eligible_after: new Date(now.getTime() + GRACE_HOURS * 3600000).toISOString(), status: "pending",
  }));
  if (newCandidates.length) {
    const { error } = await client.from("community_media_orphan_candidates").upsert(newCandidates, {
      onConflict: "bucket_id,storage_path", ignoreDuplicates: true,
    });
    if (error) throw new Error("Could not mark orphan media: " + error.message);
    orphanMarked = newCandidates.length;
  }

  const existingPaths = unreferenced.filter((path) => knownMap.has(path));
  if (existingPaths.length) {
    const { error } = await client.from("community_media_orphan_candidates")
      .update({ last_seen_at: nowIso }).eq("bucket_id", BUCKET)
      .in("storage_path", existingPaths).eq("status", "pending");
    if (error) throw new Error("Could not refresh orphan candidates: " + error.message);
  }

  const eligible = knownRows.filter((row: { storage_path: string; first_seen_at: string; status: string }) =>
    row.status === "pending" && new Date(row.first_seen_at).getTime() <= now.getTime() - GRACE_HOURS * 3600000 &&
    objectSet.has(row.storage_path) && !referenced.has(row.storage_path)
  );
  for (let i = 0; i < eligible.length; i += 100) {
    const batch = eligible.slice(i, i + 100);
    const { error: removeError } = await client.storage.from(BUCKET).remove(batch.map((row: { storage_path: string }) => row.storage_path));
    if (removeError) {
      await client.from("community_media_orphan_candidates")
        .update({ status: "failed", last_error: removeError.message })
        .eq("bucket_id", BUCKET).in("storage_path", batch.map((row) => row.storage_path));
      continue;
    }
    const { error: updateError } = await client.from("community_media_orphan_candidates")
      .update({ status: "deleted", deleted_at: nowIso, last_error: null })
      .eq("bucket_id", BUCKET).in("storage_path", batch.map((row) => row.storage_path));
    if (updateError) throw new Error("Deleted orphan files but could not update audit rows: " + updateError.message);
    orphanDeleted += batch.length;
  }

  return { expiredDeleted, orphanMarked, orphanDeleted, missingReferenced, scannedObjects: objects.length, scanComplete };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);
  const supplied = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!await verifyGuardianToken(supplied)) return response({ error: "Unauthorized" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return response({ error: "Server configuration is incomplete" }, 500);

  let payload: { phase?: string; github_pages_ok?: boolean; github_status_ok?: boolean };
  try { payload = await req.json(); } catch { return response({ error: "Invalid JSON" }, 400); }
  const phase = payload.phase;
  if (!["start", "finish", "emergency_recheck"].includes(phase || "")) {
    return response({ error: "Invalid guardian phase" }, 400);
  }

  const client: any = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const startedAt = new Date();
  const startedIso = startedAt.toISOString();

  try {
    if (phase === "start") {
      const { error } = await client.from("platform_maintenance_state").update({
        mode: "scheduled", starts_at: startedIso,
        ends_at: new Date(startedAt.getTime() + 16 * 60000).toISOString(),
        reason_fa: "نگهداری شبانه و بررسی سلامت LangBlue در حال انجام است.",
        reason_en: "LangBlue is performing its nightly maintenance and health checks.",
        updated_at: startedIso,
      }).eq("singleton", true);
      if (error) throw new Error("Could not enable maintenance mode: " + error.message);
    }

    const [supabaseHealthy, metricsResult, mediaResult] = await Promise.all([
      checkSupabase(url, serviceKey),
      client.rpc("platform_guardian_db_metrics"),
      phase === "start"
        ? cleanupMedia(client).then((value) => ({ value, error: null })).catch((error) => ({ value: null, error: error instanceof Error ? error.message : String(error) }))
        : Promise.resolve({ value: null, error: null }),
    ]);
    const media = mediaResult.value;
    const dbMetrics = metricsResult.data || null;
    const activeConnections = Number(dbMetrics?.active_connections);
    const maxConnections = Number(dbMetrics?.max_connections);
    const dbPressure = !metricsResult.error && Number.isFinite(activeConnections) &&
      Number.isFinite(maxConnections) && maxConnections > 0 && activeConnections >= maxConnections * 0.9;
    const githubHealthy = payload.github_pages_ok === true && payload.github_status_ok === true;
    // A single failure in auxiliary telemetry or media cleanup is degraded, not proof
    // that the public service is unsafe. Core reachability and measured DB pressure
    // decide whether the site must be placed in emergency mode.
    const healthy = supabaseHealthy && githubHealthy && !dbPressure;

    let mode = "open";
    let endsAt: string | null = null;
    let reasonFa = "سرویس‌های LangBlue سالم هستند. می‌توانید دوباره از سایت استفاده کنید.";
    let reasonEn = "LangBlue services are healthy. The site is available again.";
    if (phase === "start" && healthy) {
      mode = "scheduled";
      endsAt = new Date(startedAt.getTime() + 16 * 60000).toISOString();
      reasonFa = "نگهداری برنامه‌ریزی‌شده در حال انجام است؛ زمان بازگشت در شمارش‌گر نمایش داده می‌شود.";
      reasonEn = "Scheduled maintenance is in progress. The countdown shows the expected return time.";
    } else if (!healthy) {
      mode = "emergency";
      endsAt = new Date(startedAt.getTime() + 60 * 60000).toISOString();
      reasonFa = "برای رفع اختلال و حفاظت از داده‌ها، دسترسی موقتاً محدود شده است.";
      reasonEn = "Access is temporarily restricted while the guardian investigates a service issue.";
    }

    const issues = [
      !supabaseHealthy ? "Supabase health check failed" : null,
      !payload.github_pages_ok ? "GitHub Pages health check failed" : null,
      !payload.github_status_ok ? "GitHub status reports an incident" : null,
      metricsResult.error ? "Supabase database metrics query failed" : null,
      dbPressure ? "Supabase database connection pressure is at least 90%" : null,
      mediaResult.error ? "Media cleanup failed: " + mediaResult.error : null,
      media?.missingReferenced ? "Referenced media objects are missing from Storage" : null,
    ].filter(Boolean);
    const lastError = issues.length ? issues.join("; ") : null;

    const { error: stateError } = await client.from("platform_maintenance_state").update({
      mode, ends_at: endsAt, reason_fa: reasonFa, reason_en: reasonEn,
      last_check_at: new Date().toISOString(), last_error: lastError, updated_at: new Date().toISOString(),
    }).eq("singleton", true);
    if (stateError) throw new Error("Could not update maintenance state: " + stateError.message);

    const summary = { phase, supabaseHealthy, githubPagesHealthy: payload.github_pages_ok === true,
      githubStatusHealthy: payload.github_status_ok === true, dbMetrics, dbPressure, media };
    const { error: logError } = await client.from("platform_guardian_runs").insert({
      phase, status: healthy ? (lastError ? "degraded" : (phase === "start" ? "maintenance" : "healthy")) : "degraded",
      started_at: startedIso, completed_at: new Date().toISOString(), summary, error: lastError,
    });
    if (logError) throw new Error("Guardian ran but audit logging failed: " + logError.message);

    return response({ ok: true, phase, mode, ends_at: endsAt, healthy, summary, last_error: lastError });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown guardian error";
    await client.from("platform_maintenance_state").update({
      mode: "emergency", ends_at: new Date(Date.now() + 60 * 60000).toISOString(),
      reason_fa: "ربات نگهبان هنگام بررسی با خطا روبه‌رو شد؛ دسترسی موقتاً محدود شده است.",
      reason_en: "The guardian encountered an error. Access is temporarily restricted while it is investigated.",
      last_check_at: new Date().toISOString(), last_error: message, updated_at: new Date().toISOString(),
    }).eq("singleton", true);
    await client.from("platform_guardian_runs").insert({
      phase, status: "failed", started_at: startedIso, completed_at: new Date().toISOString(), error: message,
    });
    return response({ ok: false, phase, mode: "emergency", error: message }, 500);
  }
});
