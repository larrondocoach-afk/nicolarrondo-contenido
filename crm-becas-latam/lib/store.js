// Almacenamiento de leads en Upstash Redis (plan gratis), vía su API REST con fetch.
// Todos los leads viven en un solo hash "crm:leads" (campo = id, valor = JSON del lead):
// leer todo el CRM es 1 comando y guardar un lead es 1 comando.
const crypto = require("crypto");

const HASH = "crm:leads";

const clip = (s, n = 300) => String(s ?? "").trim().slice(0, n);
const digits = (s) => String(s ?? "").replace(/\D/g, "");
const normEmail = (s) => clip(s, 200).toLowerCase();

// El id sale del email (o del teléfono) para que la misma persona no se duplique.
function leadIdFor({ email, whatsapp, instagram }) {
  const ig = clip(instagram, 100).toLowerCase().replace(/^@/, "");
  const key =
    normEmail(email) ||
    (digits(whatsapp).length >= 8 ? "tel:" + digits(whatsapp) : "") ||
    (ig ? "ig:" + ig : "");
  const base = key || "rand:" + crypto.randomUUID();
  return crypto.createHash("sha1").update(base).digest("hex").slice(0, 16);
}

function conf() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error("Falta la base de datos (Upstash Redis) conectada al proyecto");
  return { url: url.replace(/\/$/, ""), token };
}

async function redis(...cmd) {
  const { url, token } = conf();
  const r = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error("Redis: " + (j.error || r.status));
  return j.result;
}

// Lee todos los leads con un solo comando (HGETALL). Dentro de una misma ejecución se reutiliza.
let cache = null;
async function todos() {
  if (cache) return cache;
  const flat = (await redis("HGETALL", HASH)) || [];
  const m = new Map();
  for (let i = 0; i < flat.length; i += 2) {
    try { m.set(flat[i], JSON.parse(flat[i + 1])); } catch {}
  }
  cache = m;
  setTimeout(() => { cache = null; }, 2000).unref?.();
  return m;
}

async function getLead(id) {
  if (!/^[a-f0-9]{16}$/.test(id)) return null;
  const m = await todos();
  const l = m.get(id);
  return l ? JSON.parse(JSON.stringify(l)) : null;
}

async function saveLead(lead) {
  lead.actualizado = new Date().toISOString();
  await redis("HSET", HASH, lead.id, JSON.stringify(lead));
  if (cache) cache.set(lead.id, JSON.parse(JSON.stringify(lead)));
  return lead;
}

// Guarda varios leads tal cual (para restaurar un respaldo). Un solo comando.
async function saveMany(leads) {
  const args = [];
  for (const l of leads) if (l && /^[a-f0-9]{16}$/.test(l.id)) args.push(l.id, JSON.stringify(l));
  if (!args.length) return 0;
  await redis("HSET", HASH, ...args);
  cache = null;
  return args.length / 2;
}

async function listLeads() {
  const m = await todos();
  return [...m.values()].map((l) => JSON.parse(JSON.stringify(l)));
}

async function deleteLead(id) {
  if (!/^[a-f0-9]{16}$/.test(id)) return;
  await redis("HDEL", HASH, id);
  if (cache) cache.delete(id);
}

module.exports = { leadIdFor, getLead, saveLead, saveMany, listLeads, deleteLead, clip, digits, normEmail };
