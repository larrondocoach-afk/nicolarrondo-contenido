// Recibe las evaluaciones de la landing (/) y de la página corta /evaluacion (ManyChat "PLAN")
// y las guarda en el CRM propio de Nico. Nunca se manda a Pipedrive desde aquí:
// solo pasan a Pipedrive los leads que Nico califica desde /crm.
const { body } = require("../lib/http");
const { upsertLead } = require("../lib/leads");

// ManyChat a veces manda la variable sin reemplazar ({{ig_username}}): se ignora.
const limpio = (v) => {
  const s = String(v ?? "").trim();
  return !s || /^\{\{.*\}\}$/.test(s) ? "" : s;
};

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false });
  }

  const b = body(req);

  // Honeypot anti-spam: si viene lleno, respondemos ok y no guardamos nada.
  if (b.empresa) return res.status(200).json({ ok: true });

  if (!b.nombre || (!b.email && !b.whatsapp)) {
    return res.status(400).json({ ok: false, error: "faltan datos" });
  }

  const ig = limpio(b.ig).replace(/^@/, "");
  const esPlan = b.formulario === "plan";
  const datos = { ...b };
  delete datos.id; // el id lo decide el CRM (email / teléfono / Instagram)
  if (ig && !limpio(b.instagram)) datos.instagram = ig;

  const respuestas = Object.fromEntries(
    Object.entries({
      "Formulario": esPlan ? "Evaluación PLAN (ManyChat)" : "",
      "Resultado": b.resultado,
      "Motivo": b.motivo,
      "Completa": b.quien,
      "Inversión": b.inversion,
      "Consentimiento": b.acepta ? "Sí" : "",
      "Página": b.pagina,
    })
      .map(([k, v]) => [k, String(v ?? "").trim().slice(0, 300)])
      .filter(([, v]) => v)
  );

  try {
    const { lead, nuevo } = await upsertLead(datos, {
      fuente: "Web",
      respuestas,
      utm: {
        source: limpio(b.utm_source), medium: limpio(b.utm_medium),
        campaign: limpio(b.utm_campaign), content: limpio(b.utm_content),
      },
      nota: esPlan
        ? `Completó la evaluación PLAN (${b.resultado || "sin resultado"})`
        : `Completó la evaluación web (${b.resultado || "sin resultado"})`,
    });
    return res.status(200).json({ ok: true, nuevo, id: lead.id });
  } catch (err) {
    console.error("lead:", err);
    return res.status(500).json({ ok: false });
  }
};
