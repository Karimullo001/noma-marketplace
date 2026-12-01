/**
 * Verifies audit_logs prev_hash -> row_hash chain integrity.
 * Usage: node scripts/verify-audit.mjs
 */
import crypto from "node:crypto";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.log("SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set — skipping live DB check.");
  process.exit(0);
}

async function verify() {
  const res = await fetch(`${url}/rest/v1/audit_logs?select=*&order=created_at.asc,id.asc&limit=1000`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  const rows = await res.json();
  if (!Array.isArray(rows)) {
    console.error("Unexpected response:", rows);
    process.exit(1);
  }

  let prevHash = "GENESIS";
  let broken = 0;
  for (const row of rows) {
    if (row.prev_hash && row.prev_hash !== prevHash) {
      console.error(`Chain break at audit_logs.id=${row.id}`);
      broken++;
    }
    if (row.row_hash) {
      prevHash = row.row_hash;
    }
  }
  console.log(`Checked ${rows.length} audit_logs rows. Broken links: ${broken}`);
  if (broken > 0) process.exit(1);
}

verify();
