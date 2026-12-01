// Sigma Radar — site de porcentagem de captura + doações Pix (Mercado Pago)
// Variáveis de ambiente (configure no Render, nunca no código):
//   MP_ACCESS_TOKEN       Access Token de PRODUÇÃO do Mercado Pago (APP_USR-...)
//   MP_WEBHOOK_SECRET     "Assinatura secreta" do webhook (painel MP > Webhooks)
//   PUBLIC_URL            Endereço público do site, ex.: https://sigma-radar.onrender.com
//   DONOR_FALLBACK_EMAIL  E-mail usado como pagador quando o doador não informa um
//   DONATIONS_SINCE       Data (AAAA-MM-DD) a partir da qual as doações contam no ranking
//   BOT_KEY               Chave secreta que o programa de vendas de diamantes (PC) usa para falar com o site
import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { readCaptures, buildStats } from "./stats.js";
import { createBanners } from "./banners.js";
import { createAnalytics } from "./analytics.js";
import { createHunts } from "./hunts.js";
import { createRefs } from "./refs.js";
import { registerPages } from "./pages.js";
import { createDiamantes } from "./diamantes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const {
  MP_ACCESS_TOKEN,
  MP_WEBHOOK_SECRET,
  PUBLIC_URL = "",
  DONOR_FALLBACK_EMAIL = "",
  DONATIONS_SINCE = "2026-11-08",
  PORT = 3000,
} = process.env;

// DONATIONS_SINCE aceita uma data (AAAA-MM-DD, meia-noite de Brasília) ou data e hora ISO
// (ex.: 2026-11-08T04:54:00Z). Doações aprovadas antes disso não entram no ranking (use para esconder testes).
const SINCE_MS = /^\d{4}-\d{2}-\d{2}$/.test(DONATIONS_SINCE)
  ? Date.parse(DONATIONS_SINCE + "T00:00:00-03:00")
  : Date.parse(DONATIONS_SINCE);
if (!Number.isFinite(SINCE_MS)) throw new Error(`DONATIONS_SINCE inválido: "${DONATIONS_SINCE}"`);

const APP_TAG = "sigma-radar";            // marca as doações deste site no Mercado Pago
const MIN_AMOUNT = 1, MAX_AMOUNT = 1000;  // limites de valor por doação (R$)
const PIX_MINUTES = 30;                   // validade do QR Code

if (!MP_ACCESS_TOKEN) console.warn("[aviso] MP_ACCESS_TOKEN não configurado: doações desativadas.");
if (!MP_WEBHOOK_SECRET) console.warn("[aviso] MP_WEBHOOK_SECRET não configurado: webhook vai recusar notificações.");

// ---------- Mercado Pago ----------
async function mp(pathname, { method = "GET", body, headers = {} } = {}) {
  const r = await fetch((process.env.MP_API_BASE || "https://api.mercadopago.com") + pathname, {
    method,
    headers: { Authorization: `Bearer ${MP_ACCESS_TOKEN}`, "Content-Type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(`MP ${method} ${pathname} -> ${r.status}: ${data.message || JSON.stringify(data).slice(0, 200)}`);
    err.status = r.status;
    throw err;
  }
  return data;
}

// ---------- Doações (memória, reconstruída a partir do Mercado Pago) ----------
// O Render gratuito apaga o disco a cada deploy, então a fonte da verdade é o próprio Mercado Pago:
// ao iniciar e a cada 10 min o servidor busca os pagamentos aprovados marcados com APP_TAG.
const donations = new Map(); /* paymentId -> { nick, amount, date } */ /* Doações feitas fora do site (Pix direto para o MisterAlface), somadas ao ranking: */ const MANUAL_DONATIONS = [{ id: "manual-thon-1", nick: "Thon", amount: 2.5, date: "2026-11-09T15:00:00.000Z" }]; function addManual() { for (const m of MANUAL_DONATIONS) donations.set(m.id, { nick: m.nick, amount: m.amount, date: m.date }); } addManual();

function isOurs(p) {
  return typeof p.external_reference === "string" && p.external_reference.startsWith(APP_TAG + ":");
}
function record(p) {
  if (!isOurs(p)) return;
  const when = Date.parse(p.date_approved || p.date_created);
  if (p.status === "approved" && when >= SINCE_MS) {
    const nick = cleanNick(p.metadata?.nick) || "Anônimo"; const phone = String(p.metadata?.phone || "").replace(/\D/g, "").slice(0, 15);
    donations.set(String(p.id), { nick, phone, amount: Number(p.transaction_amount) || 0, date: new Date(p.date_approved || p.date_created).toISOString() });
  } else {
    donations.delete(String(p.id)); // estornado, cancelado etc. sai do ranking
  }
}

let lastSync = null, syncing = false;
async function syncFromMP() {
  if (!MP_ACCESS_TOKEN || syncing) return;
  syncing = true;
  try {
    const begin = new Date(SINCE_MS - 24 * 3600 * 1000).toISOString(); // margem: criado antes, aprovado depois
    const end = new Date().toISOString();
    const seen = new Map();
    for (let offset = 0; offset < 5000; offset += 100) {
      const q = new URLSearchParams({ sort: "date_created", criteria: "desc", range: "date_created",
        begin_date: begin, end_date: end, limit: "100", offset: String(offset) });
      const page = await mp(`/v1/payments/search?${q}`);
      for (const p of page.results || []) if (isOurs(p)) seen.set(String(p.id), p);
      if (!page.results || page.results.length < 100) break;
    }
    donations.clear();
    for (const p of seen.values()) record(p); addManual();
    lastSync = new Date().toISOString();
    console.log(`[sync] ${donations.size} doações aprovadas`);
  } catch (e) {
    console.error("[sync] falhou:", e.message);
  } finally {
    syncing = false;
  }
}

function ranking() {
  const by = new Map();
  for (const d of donations.values()) {
    if (d.nick === "Anônimo") continue; // anônimos contam no total, mas não aparecem no ranking
    const k = d.nick.toLowerCase();
    const cur = by.get(k) || { nick: d.nick, total: 0, count: 0, last: d.date };
    cur.total += d.amount; cur.count += 1;
    if (d.date > cur.last) { cur.last = d.date; cur.nick = d.nick; }
    by.set(k, cur);
  }
  const top = [...by.values()].sort((a, b) => b.total - a.total || a.last.localeCompare(b.last)).slice(0, 50);
  const recent = [...donations.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10)
    .map(d => ({ nick: d.nick, amount: d.amount, date: d.date }));
  const total = [...donations.values()].reduce((s, d) => s + d.amount, 0);
  return { top, recent, total: Math.round(total * 100) / 100, donors: donations.size, updated: lastSync };
}

// ---------- Validação ----------
function cleanNick(s) {
  if (typeof s !== "string") return "";
  return s.normalize("NFKC").replace(/[\u0000-\u001f\u007f<>"'`]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
}
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

// limite simples por IP: 5 Pix gerados a cada 10 minutos
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now(), win = 10 * 60 * 1000;
  const arr = (hits.get(ip) || []).filter(t => now - t < win);
  arr.push(now); hits.set(ip, arr);
  return arr.length > 5;
}
setInterval(() => { const now = Date.now(); for (const [ip, a] of hits) if (!a.some(t => now - t < 600000)) hits.delete(ip); }, 600000).unref();

// ---------- App ----------
const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

app.use("/assets", express.static(path.join(__dirname, "assets"), { maxAge: "7d" }));
app.get("/healthz", (req, res) => res.json({ ok: true }));
// Favicon como arquivo real (o Google não lê ícone em data: URI)
const FAVICON_SVG = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='7' fill='#070B14'/><circle cx='16' cy='16' r='11.5' fill='none' stroke='#3FE0C5' stroke-width='2'/><circle cx='16' cy='16' r='6' fill='none' stroke='#3FE0C5' stroke-opacity='.55' stroke-width='1.6'/><path d='M16 16 L25.5 10.5' stroke='#3FE0C5' stroke-width='2.6' stroke-linecap='round'/><circle cx='21.5' cy='20.5' r='2.8' fill='#F5C451'/></svg>";
app.get("/favicon.svg", (req, res) => { res.set("Cache-Control", "public, max-age=604800"); res.type("image/svg+xml").send(FAVICON_SVG); });
app.get(["/favicon.png", "/favicon.ico"], (req, res) => { res.set("Cache-Control", "public, max-age=604800"); res.sendFile(path.join(__dirname, "assets", "favicon.png")); });
// SEO: robots.txt e sitemap.xml (antes caíam no redirect para "/")
const SITE_URL = "https://radarsigma.com.br"; /* endereço antigo -> domínio novo (menos /api, webhook e extensão continuam funcionando) */ app.use((req, res, next) => { if (req.hostname === "sigmaradar-shiny.onrender.com" && (req.method === "GET" || req.method === "HEAD") && !req.path.startsWith("/api/") && req.path !== "/healthz") return res.redirect(301, SITE_URL + req.originalUrl); next(); });
registerPages(app, { getStats: () => STATS, siteUrl: SITE_URL, getAdsense: () => ADSENSE }); /* páginas de conteúdo + sitemap completo */ app.get("/robots.txt", (req, res) => res.type("text/plain").send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`));
app.get("/sitemap.xml", (req, res) => { const d = (STATS?.meta?.until || new Date().toISOString()).slice(0, 10); res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${SITE_URL}/</loc><lastmod>${d}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>\n</urlset>\n`); });
 app.get("/google31cb8cc1d1cc1ef2.html", (req, res) => res.type("html").send("google-site-verification: google31cb8cc1d1cc1ef2.html"));

// Webhook: precisa do corpo bruto? Não — a assinatura usa data.id, request-id e ts, não o corpo.
app.post("/api/webhook", express.json({ limit: "64kb" }), (req, res) => {
  const signature = req.get("x-signature") || "";
  const requestId = req.get("x-request-id") || "";
  const parts = Object.fromEntries(signature.split(",").map(p => p.split("=").map(s => s.trim())));
  const { ts, v1 } = parts;
  const rawId = req.query["data.id"] ?? req.body?.data?.id;
  const dataId = rawId == null ? "" : String(rawId).toLowerCase();
  if (!MP_WEBHOOK_SECRET || !ts || !v1 || !dataId || !requestId) return res.status(400).end();

  const canonical = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const expected = crypto.createHmac("sha256", MP_WEBHOOK_SECRET).update(canonical).digest("hex");
  const ok = expected.length === v1.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
  if (!ok) return res.status(401).end();

  res.status(200).end(); // responde já; processa depois
  const type = req.query.type || req.body?.type;
  if (type !== "payment") return;
  queueMicrotask(async () => {
    try { const p = await mp(`/v1/payments/${encodeURIComponent(dataId)}`); record(p); diamantes.registrarPagamento(p); }
    catch (e) { console.error("[webhook]", e.message); }
  });
});

// Outdoor de parceiros (antes do parser de 8 KB, porque o painel envia imagens)
const banners = createBanners({ rootDir: __dirname });
app.get("/api/admin/raffle", banners.auth, (req, res) => { res.set("Cache-Control", "no-store"); const by = new Map(); let anonTotal = 0, anonCount = 0; for (const d of donations.values()) { if (d.nick === "Anônimo") { anonTotal += d.amount; anonCount++; continue; } const k = d.nick.toLowerCase(); const cur = by.get(k) || { nick: d.nick, total: 0, count: 0, last: d.date }; cur.total += d.amount; cur.count++; if (d.phone && (!cur.phone || d.date >= cur.last)) cur.phone = d.phone; if (d.date > cur.last) { cur.last = d.date; cur.nick = d.nick; } by.set(k, cur); } const participants = [...by.values()].map(x => ({ nick: x.nick, total: Math.round(x.total * 100) / 100, count: x.count, tickets: Math.floor(x.total + 1e-9), phone: x.phone || "" })).filter(x => x.tickets > 0).sort((a, b) => b.tickets - a.tickets || a.nick.localeCompare(b.nick)); res.json({ participants, tickets: participants.reduce((s, x) => s + x.tickets, 0), anonTotal: Math.round(anonTotal * 100) / 100, anonCount, updated: lastSync }); }); /* sorteio: R$ 1 = 1 ticket, anônimo não conta */ app.use(banners.router);
const visits = createAnalytics({ rootDir: __dirname, auth: banners.auth });
app.use(visits.router);
app.use(createHunts({ rootDir: __dirname }).router);
app.use(createRefs({ siteUrl: process.env.REFS_SITE_URL || SITE_URL, adminAuth: banners.auth }).router); /* aba Referências */
app.get("/marbles", (req, res) => { res.set("Cache-Control", "no-cache"); res.sendFile(path.join(__dirname, "marbles.html")); }); /* ranking do torneio de Marbles */
app.get("/admin", (req, res) => { res.set("Cache-Control", "no-store"); res.set("X-Robots-Tag", "noindex"); res.sendFile(path.join(__dirname, "admin.html")); });

/* Venda de diamantes pelo site (aba Diamantes) */
const diamantes = createDiamantes({ mp, publicUrl: PUBLIC_URL, botKey: (process.env.BOT_KEY || "").trim(), payerEmail: DONOR_FALLBACK_EMAIL,
  enabled: !!MP_ACCESS_TOKEN && !!(process.env.BOT_KEY || "").trim(), whatsapp: "5531990913654" });
app.use(diamantes.router);

app.use("/api", express.json({ limit: "8kb" }));

app.get("/api/donors", (req, res) => {
  res.set("Cache-Control", "public, max-age=15");
  res.json({ enabled: !!MP_ACCESS_TOKEN, ...ranking() });
});

app.post("/api/donate", async (req, res) => {
  if (!MP_ACCESS_TOKEN) return res.status(503).json({ error: "As doações ainda não foram ativadas." });
  if (rateLimited(req.ip)) return res.status(429).json({ error: "Muitos Pix gerados em pouco tempo. Tente de novo em alguns minutos." });

  const anonymous = req.body?.anonymous === true;
  const nick = anonymous ? "" : cleanNick(req.body?.nick);
  const amount = Math.round(Number(req.body?.amount) * 100) / 100;
  const email = typeof req.body?.email === "string" ? req.body.email.trim().slice(0, 254) : ""; const phone = anonymous ? "" : String(req.body?.phone || "").replace(/\D/g, "").slice(0, 15);

  if (!anonymous && nick.length < 2) return res.status(400).json({ error: "Escreva um nick com pelo menos 2 letras, ou marque “doar anônimo”." }); if (!anonymous && (phone.length < 10 || phone.length > 13)) return res.status(400).json({ error: "Informe seu WhatsApp com DDD (ex.: 11 91234-5678), ou marque “doar anônimo”." });
  if (!Number.isFinite(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT)
    return res.status(400).json({ error: `Escolha um valor entre R$ ${MIN_AMOUNT} e R$ ${MAX_AMOUNT}.` });
  if (email && !EMAIL_RE.test(email)) return res.status(400).json({ error: "Esse e-mail não parece válido. Pode deixar em branco." });
  const payerEmail = email || DONOR_FALLBACK_EMAIL;
  if (!payerEmail) return res.status(400).json({ error: "Informe um e-mail para gerar o Pix." });

  const ref = `${APP_TAG}:${crypto.randomUUID()}`;
  try {
    const p = await mp("/v1/payments", {
      method: "POST",
      headers: { "X-Idempotency-Key": ref },
      body: {
        transaction_amount: amount,
        description: "Doação - Porcentagem de captura de Pokemons",
        payment_method_id: "pix",
        payer: { email: payerEmail },
        external_reference: ref,
        metadata: { app: APP_TAG, nick: nick || "Anônimo", phone: phone || undefined },
        notification_url: PUBLIC_URL ? `${PUBLIC_URL.replace(/\/$/, "")}/api/webhook` : undefined,
        date_of_expiration: new Date(Date.now() + PIX_MINUTES * 60000).toISOString().replace("Z", "-00:00"),
      },
    });
    const td = p.point_of_interaction?.transaction_data || {};
    if (!td.qr_code) throw new Error("Pix sem QR Code na resposta");
    res.json({ id: String(p.id), qr_code: td.qr_code, qr_code_base64: td.qr_code_base64, expires: p.date_of_expiration, amount });
  } catch (e) {
    console.error("[donate]", e.message);
    res.status(502).json({ error: "Não conseguimos gerar o Pix agora. Tente de novo em instantes." });
  }
});

// Consulta de status para a tela de "obrigado" (só para pagamentos deste site)
app.get("/api/donate/:id", async (req, res) => {
  if (!MP_ACCESS_TOKEN || !/^\d{1,20}$/.test(req.params.id)) return res.status(400).json({ error: "Pedido inválido." });
  try {
    const p = await mp(`/v1/payments/${req.params.id}`);
    if (!isOurs(p)) return res.status(404).json({ error: "Doação não encontrada." });
    record(p);
    res.set("Cache-Control", "no-store");
    res.json({ status: p.status });
  } catch (e) {
    res.status(e.status === 404 ? 404 : 502).json({ error: "Não foi possível consultar agora." });
  }
});

// Estatísticas das capturas: calculadas uma vez ao iniciar, a partir de data/*.psv.
// A tarefa diária envia um arquivo novo para o GitHub, o Render publica de novo e os números se atualizam.
const DATA_DIR = path.join(__dirname, "data");
const dex = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "pokedex.json"), "utf8"));
const STATS = buildStats(readCaptures(DATA_DIR), dex);
const STATS_JSON = JSON.stringify(STATS).replace(/</g, "\\u003c");
const ADSENSE = /^pub-\d{10,20}$/.test((process.env.ADSENSE_PUB_ID || "").trim()) ? process.env.ADSENSE_PUB_ID.trim() : ""; /* anúncios: preencher ADSENSE_PUB_ID no Render (ex.: pub-1234567890123456) */ const PAGE = fs.readFileSync(path.join(__dirname, "index.html"), "utf8").replace("__DB__", () => STATS_JSON).replace("<title>", () => (ADSENSE ? `<meta name="google-adsense-account" content="ca-${ADSENSE}"><script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-${ADSENSE}" crossorigin="anonymous"></script>` : "") + "<title>"); app.get("/ads.txt", (req, res) => ADSENSE ? res.type("text/plain").send(`google.com, ${ADSENSE}, DIRECT, f08c47fec0942fa0
`) : res.status(404).type("text/plain").send("")); const PRIVACY_HTML = "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Política de Privacidade · Sigma Radar</title><style>:root{color-scheme:dark}body{margin:0;background:#070B14;color:#E8EEF8;font:16px/1.65 \"Segoe UI\",system-ui,sans-serif}main{max-width:760px;margin:0 auto;padding:40px 18px 64px}h1{font-size:30px;margin:0 0 6px}h2{font-size:19px;margin:30px 0 8px;color:#3FE0C5}p,li{color:#C9D3E6}a{color:#3FE0C5}.m{color:#8A97B0;font-size:14px}ul{padding-left:20px}</style></head><body><main><p><a href=\"/\">← Voltar para o Sigma Radar</a></p><h1>Política de Privacidade</h1><p class=\"m\">Última atualização: 11/11/2026</p><p>O Sigma Radar (radarsigma.com.br) é um site feito de player para player por MisterAlface, sem vínculo oficial com o Poke Sigma. Esta página explica quais dados o site usa e por quê, de acordo com a Lei Geral de Proteção de Dados (LGPD).</p><h2>Dados das capturas</h2><p>As estatísticas vêm das capturas de shiny anunciadas publicamente no canal #sigma-radar do Discord do Sigma Project: nick do jogador, Pokémon, raridade e quantidade de brokes.</p><h2>Contador de visitas</h2><p>Contamos visitas de forma anônima: quantas vezes a página abre, se o aparelho é celular ou computador e de qual site a pessoa veio. O endereço IP não é guardado.</p><h2>Doações</h2><p>Quem doa informa o nick do jogo e, para participar do sorteio, o WhatsApp. O e-mail é opcional. O pagamento é feito pelo Mercado Pago, que segue a própria política de privacidade. O nick e o valor podem aparecer no ranking de doadores; o WhatsApp e o e-mail nunca aparecem no site e só servem para avisar ganhadores do sorteio. Quem doa como anônimo não aparece no ranking.</p><h2>Cookies e anúncios</h2><ul><li>O site guarda no seu navegador o último nick usado em doações, só para facilitar a próxima.</li><li>Este site pode exibir anúncios do Google AdSense. O Google e seus parceiros usam cookies para mostrar anúncios com base nas suas visitas a este e a outros sites.</li><li>Você pode desativar os anúncios personalizados em <a href=\"https://adssettings.google.com\" rel=\"noopener\">Configurações de anúncios do Google</a>. Saiba mais em <a href=\"https://policies.google.com/technologies/ads\" rel=\"noopener\">Como o Google usa cookies em publicidade</a>.</li></ul><h2>Seus direitos</h2><p>Você pode pedir para ver, corrigir ou apagar seus dados (por exemplo, o WhatsApp informado numa doação). É só falar com MisterAlface pelo canal <a href=\"https://twitch.tv/misteralface\" rel=\"noopener\">twitch.tv/misteralface</a>.</p></main></body></html>"; app.get("/privacidade", (req, res) => { res.set("Cache-Control", "public, max-age=3600"); res.type("html").send(PRIVACY_HTML); });
const pageWithBanners = () => PAGE.replace("__BANNERS__", () => JSON.stringify(banners.publicList()).replace(/</g, "\\u003c"));
console.log(`[dados] ${STATS.meta.n} capturas, ${STATS.meta.species} espécies, até ${STATS.meta.until}`);

app.get("/api/stats", (req, res) => { res.set("Cache-Control", "public, max-age=300"); res.json(STATS); });
app.get(["/", "/index.html"], (req, res) => {
  res.set("Cache-Control", "no-cache");
  try { visits.track(req); } catch (e) { console.error("[visitas]", e.message); }
  res.type("html").send(pageWithBanners());
});
app.use((req, res) => res.redirect(302, "/"));

app.listen(PORT, () => {
  console.log(`Sigma Radar no ar na porta ${PORT}`);
  syncFromMP();
  setInterval(syncFromMP, 10 * 60 * 1000).unref();
  if (MP_ACCESS_TOKEN) { diamantes.sincronizar(); setInterval(diamantes.sincronizar, 10 * 60 * 1000).unref(); }
});
