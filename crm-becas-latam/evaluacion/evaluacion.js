/* =========================================================
   Página corta /evaluacion (tráfico desde ManyChat, palabra PLAN)
   Guarda cada respuesta en el CRM propio (/api/lead). Nunca en Pipedrive.
   ========================================================= */
const CONFIG = {
  calendlyUrl: "https://calendly.com/larrondocoach/30min",
  calendlyCampaign: "plan_landing",
  leadApi: "/api/lead",
  guideUrl: "https://drive.google.com/file/d/14XFs6co4HzlKO9IEveb70ph4LW3k-bVt/view",
  // Curso mínimo para ofrecer la llamada (3 = 2° medio)
  minLevelForCall: 3,
  // Califica si puede invertir O si juega a buen nivel
  investOk: ["Ya lo consideramos", "Depende qué incluya"],
  levelOk: ["Club competitivo", "Selección o pro"],
};

(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  const form = $("#lead-form");
  const steps = $$(".fstep", form);
  const btnNext = $("#btn-next");
  const btnBack = $("#btn-back");
  const btnSubmit = $("#btn-submit");
  const errorEl = $("#form-error");
  const fill = $("#progress-fill");
  const label = $("#progress-label");
  let current = 0;

  // UTM + usuario de Instagram que manda ManyChat (?ig=...)
  const params = new URLSearchParams(location.search);
  ["utm_source", "utm_medium", "utm_campaign", "utm_content", "ig"].forEach((k) => {
    const v = params.get(k);
    if (v && !/^\{\{.*\}\}$/.test(v.trim())) form.elements[k].value = (k === "ig" ? v.trim().replace(/^@/, "") : v.trim()).slice(0, 120);
  });
  if (!form.elements.utm_campaign.value) form.elements.utm_campaign.value = "plan";

  form.addEventListener("change", (e) => {
    e.target.classList.remove("is-invalid");
    e.target.closest(".seg, .tiles, .consent")?.classList.remove("group-invalid");
    errorEl.textContent = "";
  });
  form.addEventListener("input", (e) => e.target.classList.remove("is-invalid"));

  const showStep = (i) => {
    steps.forEach((s, idx) => s.classList.toggle("is-active", idx === i));
    current = i;
    fill.style.width = `${((i + 1) / steps.length) * 100}%`;
    label.textContent = `Paso ${i + 1} de ${steps.length}`;
    btnBack.hidden = i === 0;
    btnNext.hidden = i === steps.length - 1;
    btnSubmit.hidden = i !== steps.length - 1;
    errorEl.textContent = "";
  };

  const validateStep = (i) => {
    const step = steps[i];
    let firstBad = null;
    let msg = "";

    [...new Set($$('input[type="radio"]', step).map((r) => r.name))].forEach((name) => {
      if (!$(`input[name="${name}"]:checked`, step)) {
        const group = $(`input[name="${name}"]`, step).closest(".seg, .tiles");
        group.classList.add("group-invalid");
        firstBad = firstBad || group;
      }
    });

    $$("select[required], input[required]:not([type=radio]):not([type=checkbox])", step).forEach((el) => {
      let ok = el.value.trim() !== "";
      if (ok && el.type === "email") ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(el.value.trim());
      if (ok && el.type === "tel") ok = el.value.replace(/\D/g, "").length >= 8;
      if (!ok) {
        el.classList.add("is-invalid");
        firstBad = firstBad || el;
        if (el.type === "email" && el.value) msg = "Revisa que el email esté bien escrito.";
        if (el.type === "tel" && el.value) msg = "Revisa el número de WhatsApp (con código de país).";
      }
    });

    const consent = $('input[type="checkbox"][required]', step);
    if (consent && !consent.checked) {
      consent.closest(".consent").classList.add("group-invalid");
      firstBad = firstBad || consent;
    }

    if (firstBad) {
      errorEl.textContent = msg || "Completa los campos marcados para seguir.";
      (firstBad.querySelector?.("input") || firstBad).focus?.({ preventScroll: true });
      return false;
    }
    return true;
  };

  btnNext.addEventListener("click", () => { if (validateStep(current)) showStep(current + 1); });
  btnBack.addEventListener("click", () => showStep(current - 1));
  form.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName !== "BUTTON" && current < steps.length - 1) {
      e.preventDefault();
      btnNext.click();
    }
  });

  // Regla de calificación (la misma del bot de ManyChat y de las tareas de seguimiento)
  const classify = (data, level) => {
    if (level < CONFIG.minLevelForCall) return { qualifies: false, motivo: "temprano" };
    if (CONFIG.investOk.includes(data.inversion) || CONFIG.levelOk.includes(data.nivel)) return { qualifies: true };
    return { qualifies: false, motivo: "inversion" };
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!validateStep(current)) return;

    const data = Object.fromEntries(new FormData(form).entries());
    delete data.empresa;
    const level = Number(form.elements.curso.selectedOptions[0]?.dataset.level ?? 0);
    const r = classify(data, level);
    data.resultado = r.qualifies ? "Llamada de diagnóstico" : r.motivo === "temprano" ? "Guía (muy temprano)" : "Guía (inversión)";
    form.elements.resultado.value = data.resultado;

    btnSubmit.disabled = true;
    btnSubmit.textContent = "Enviando…";

    if (form.elements.empresa.value) { showResult(r, data); return; }

    const payload = { ...data, formulario: "plan", motivo: r.motivo || "", pagina: location.origin + location.pathname };
    const sendLead = () =>
      fetch(CONFIG.leadApi, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
      }).then((res) => { if (!res.ok && res.status >= 500) throw new Error(res.status); return res; });

    await sendLead().catch(() => new Promise((ok) => setTimeout(ok, 1200)).then(sendLead)).catch(() => {});

    try { window.fbq?.("track", "Lead", { content_name: data.resultado }); } catch (_) {}
    try { window.ttq?.track?.("SubmitForm"); } catch (_) {}
    try { window.gtag?.("event", "generate_lead", { resultado: data.resultado }); } catch (_) {}

    showResult(r, data);
  });

  function showResult(r, data) {
    form.hidden = true;
    if (r.qualifies) {
      const url = new URL(CONFIG.calendlyUrl);
      url.searchParams.set("utm_campaign", CONFIG.calendlyCampaign);
      if (data.utm_source) url.searchParams.set("utm_source", data.utm_source);
      if (data.utm_medium) url.searchParams.set("utm_medium", data.utm_medium);
      url.searchParams.set("name", data.nombre || "");
      url.searchParams.set("email", data.email || "");
      url.searchParams.set(
        "a1",
        [
          `WhatsApp: ${data.whatsapp || "-"}`,
          `Completa: ${data.quien || "-"}`,
          `Deporte: ${data.deporte || "-"}`,
          `Curso: ${data.curso || "-"}`,
          `País: ${data.pais || "-"}`,
          `Nivel: ${data.nivel || "-"}`,
          `Inversión: ${data.inversion || "-"}`,
          data.ig ? `IG: @${data.ig}` : "",
        ].filter(Boolean).join(" | ")
      );
      $("#calendly-link").href = url.toString();
      $("#result-call").hidden = false;
      $("#result-call").focus({ preventScroll: true });
    } else {
      if (r.motivo === "inversion") {
        $("#guide-title").textContent = "Te dejo la guía para dar el primer paso";
        $("#guide-text").textContent =
          "Lo que más ayuda a conseguir una mejor beca, y por lo tanto a pagar menos, es subir de nivel deportivo y llegar preparado. En esta guía está qué miran las universidades y qué pueden ir avanzando desde ya.";
      }
      $("#guide-link").href = CONFIG.guideUrl;
      $("#result-guide").hidden = false;
      $("#result-guide").focus({ preventScroll: true });
    }
    $("#formcard").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  showStep(0);
  $("#year").textContent = new Date().getFullYear();
})();
