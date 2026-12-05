// Venda de diamantes pelo site (Pix Mercado Pago) — Criado por MisterAlface
// O site gera o Pix e mostra o andamento ao vivo. A entrega no Mercado do jogo é feita
// pelo programa de vendas do MisterAlface, que roda no PC dele e conversa com o site por
// /api/bot/diamantes (protegido pela chave BOT_KEY, configurada no Render).
import crypto from "node:crypto";
import express from "express";

const TAG = "sigma-radar-dm";          // marca os pedidos de diamantes no Mercado Pago
const PIX_MIN = 30;                    // validade do Pix
const QTD_MAX = 20000;
const BOT_ONLINE_MS = 90 * 1000;       // o programa de entrega precisa ter dado sinal nesse intervalo
const HORA_ABRE = 7, HORA_FECHA = 24;  // 07:00 às 23:59 (Brasília)
const PADRAO = [{ min: 1000, preco: 0.33 }, { min: 500, preco: 0.34 }, { min: 100, preco: 0.35 }, { min: 1, preco: 0.37 }];

const round2 = (v) => Math.round(v * 100) / 100;
const cleanNick = (s) => typeof s !== "string" ? "" :
  s.normalize("NFKC").replace(/[\u0000-\u001f\u007f<>"'`]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
const horaBrasilia = () => +new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date());
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export function createDiamantes({ mp, publicUrl = "", botKey = "", payerEmail = "", enabled = true, whatsapp = "" }) {
  let faixas = PADRAO.map((f) => ({ ...f }));
  const bot = { vistoEm: 0, ativo: true, estoque: null }; // estoque: diamantes livres que o bot informa (null = sem limite)
  const maxAtual = () => (bot.estoque == null ? QTD_MAX : Math.min(QTD_MAX, bot.estoque));
  const pedidos = new Map();      // id -> pedido
  const porPagamento = new Map(); // paymentId -> id

  const unitario = (q) => faixas.find((f) => q >= f.min).preco;
  const preco = (q) => { const unit = unitario(q); return { unit, total: round2(q * unit) }; };
  function sugestao(q) {
    const prox = [...faixas].reverse().find((f) => f.min > q);
    if (!prox) return null;
    const t = preco(prox.min).total;
    return t <= preco(q).total ? { qtd: prox.min, total: t } : null;
  }
  function situacao() {
    if (!enabled) return { aberto: false, motivo: "As vendas pelo site ainda não foram ativadas." };
    const h = horaBrasilia();
    if (h < HORA_ABRE || h >= HORA_FECHA) return { aberto: false, motivo: "Vendas todos os dias das 7h às 23h59. Volte mais tarde!" };
    if (Date.now() - bot.vistoEm > BOT_ONLINE_MS || !bot.ativo) return { aberto: false, motivo: "As vendas pelo site estão pausadas agora. Tente de novo em alguns minutos." };
    if (bot.estoque === 0) return { aberto: false, motivo: "Estamos sem diamantes no momento. Volte mais tarde!" };
    return { aberto: true };
  }

  // ---------- andamento (checklist) ----------
  function evento(p, etapa, extra = {}) {
    p.entrega = { ...p.entrega, ...extra, etapa, em: new Date().toISOString() };
    p.eventos.push({ etapa, em: p.entrega.em, ...(extra.tentativa ? { tentativa: extra.tentativa } : {}) });
    if (p.eventos.length > 40) p.eventos.shift();
  }
  function publico(p) {
    return {
      id: p.id, nick: p.nick, qtd: p.qtd, unit: p.unit, total: p.total,
      status: p.status, etapa: p.entrega?.etapa || null, tentativa: p.entrega?.tentativa || 1,
      leilaoEm: p.entrega?.leilaoEm || null, eventos: p.eventos, criado: p.criado, expira: p.expira,
      qr_code: p.status === "aguardando" ? p.qr : undefined, qr_code_base64: p.status === "aguardando" ? p.qr64 : undefined,
    };
  }

  // ---------- Mercado Pago ----------
  function aplicarPagamento(p, pg) {
    const antes = p.status;
    if (pg.status === "approved") { if (p.status !== "pago") { p.status = "pago"; p.pagoEm = pg.date_approved || new Date().toISOString(); p.eventos.push({ etapa: "pago", em: p.pagoEm }); } }
    else if (["cancelled", "rejected", "refunded", "charged_back"].includes(pg.status)) p.status = Date.parse(p.expira) < Date.now() ? "expirado" : "cancelado";
    else if (Date.parse(p.expira) < Date.now() - 60000) p.status = "expirado";
    return antes !== p.status;
  }
  // pagamento que chegou pelo webhook ou pela busca (reconstrói o pedido se o servidor reiniciou)
  function registrarPagamento(pg) {
    if (typeof pg?.external_reference !== "string" || !pg.external_reference.startsWith(TAG + ":")) return false;
    const id = pg.external_reference.slice(TAG.length + 1);
    let p = pedidos.get(id);
    if (!p) {
      const m = pg.metadata || {};
      const td = pg.point_of_interaction?.transaction_data || {};
      p = { id, token: String(m.token || ""), nick: cleanNick(m.nick), qtd: +m.qtd || 0, unit: +m.unit || 0, total: +pg.transaction_amount || 0,
        whatsapp: String(m.whatsapp || ""), pagamento: String(pg.id), qr: td.qr_code, qr64: td.qr_code_base64,
        criado: pg.date_created, expira: pg.date_of_expiration || pg.date_created, status: "aguardando", entrega: null, eventos: [{ etapa: "pedido", em: pg.date_created }] };
      if (!p.nick || !p.qtd) return false;
      pedidos.set(id, p); porPagamento.set(p.pagamento, id);
    }
    aplicarPagamento(p, pg);
    return true;
  }
  const consultando = new Map();
  async function atualizarDoMP(p) {
    if (p.status !== "aguardando") return;
    const ult = consultando.get(p.id) || 0;
    if (Date.now() - ult < 4000) return;
    consultando.set(p.id, Date.now());
    try { aplicarPagamento(p, await mp(`/v1/payments/${p.pagamento}`)); } catch (e) { console.error("[diamantes] consulta", e.message); }
  }
  async function sincronizar() {
    try {
      const q = new URLSearchParams({ sort: "date_created", criteria: "desc", range: "date_created",
        begin_date: new Date(Date.now() - 3 * 86400000).toISOString(), end_date: new Date().toISOString(), limit: "100", offset: "0" });
      const page = await mp(`/v1/payments/search?${q}`);
      let n = 0; for (const pg of page.results || []) if (registrarPagamento(pg)) n++;
      if (n) console.log(`[diamantes] ${n} pedidos recentes conferidos no Mercado Pago`);
    } catch (e) { console.error("[diamantes] sync", e.message); }
  }
  // limpa pedidos velhos da memória
  setInterval(() => { const lim = Date.now() - 4 * 86400000; for (const [id, p] of pedidos) if (Date.parse(p.criado) < lim) { pedidos.delete(id); porPagamento.delete(p.pagamento); } }, 3600000).unref();

  // quem está com a aba Diamantes aberta agora (id aleatório do navegador, sem dados pessoais)
  const presenca = new Map();
  function visitantes() {
    const lim = Date.now() - 45000; let agora = 0, comPedido = 0;
    for (const [k, v] of presenca) { if (v.em < lim) { presenca.delete(k); continue; } agora++; if (v.pedido) comPedido++; }
    return { agora, comPedido };
  }

  // limite por IP: 5 pedidos a cada 10 min
  const hits = new Map();
  const limitado = (ip) => { const now = Date.now(); const a = (hits.get(ip) || []).filter((t) => now - t < 600000); a.push(now); hits.set(ip, a); return a.length > 5; };

  // ---------- rotas ----------
  const router = express.Router();
  const json = express.json({ limit: "16kb" });

  router.get("/api/diamantes/info", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ ...situacao(), faixas: faixas.slice().reverse(), max: maxAtual(), whatsapp });
  });

  router.post("/api/diamantes/presenca", json, (req, res) => {
    const sid = String(req.body?.sid || "");
    if (/^[\w-]{8,40}$/.test(sid) && (presenca.has(sid) || presenca.size < 5000)) presenca.set(sid, { em: Date.now(), pedido: req.body?.pedido === true });
    res.status(204).end();
  });

  router.get("/api/diamantes/preco", (req, res) => {
    const q = Math.floor(+req.query.qtd);
    if (!(q >= 1 && q <= QTD_MAX)) return res.status(400).json({ error: "Quantidade inválida." });
    res.json({ qtd: q, ...preco(q), sugestao: sugestao(q) });
  });

  router.post("/api/diamantes/pedido", json, async (req, res) => {
    const s = situacao();
    if (!s.aberto) return res.status(503).json({ error: s.motivo });
    if (limitado(req.ip)) return res.status(429).json({ error: "Muitos pedidos em pouco tempo. Tente de novo em alguns minutos." });
    const nick = cleanNick(req.body?.nick);
    const qtd = Math.floor(+req.body?.qtd);
    const zap = String(req.body?.whatsapp || "").replace(/\D/g, "").slice(0, 15);
    if (nick.length < 2) return res.status(400).json({ error: "Escreva seu nick do jogo (pelo menos 2 letras)." });
    if (!(qtd >= 1 && qtd <= QTD_MAX)) return res.status(400).json({ error: `Escolha de 1 a ${QTD_MAX.toLocaleString("pt-BR")} diamantes.` });
    if (qtd > maxAtual()) return res.status(400).json({ error: `No momento temos ${maxAtual().toLocaleString("pt-BR")} diamantes disponíveis. Escolha até essa quantidade.` });
    if (zap && (zap.length < 10 || zap.length > 13)) return res.status(400).json({ error: "Esse WhatsApp não parece certo. Use DDD + número, ou deixe em branco." });
    if (!payerEmail) return res.status(503).json({ error: "As vendas pelo site ainda não foram ativadas." });
    const { unit, total } = preco(qtd);
    const id = crypto.randomBytes(9).toString("base64url");
    const token = crypto.randomBytes(18).toString("base64url");
    const ref = `${TAG}:${id}`;
    try {
      const pg = await mp("/v1/payments", {
        method: "POST",
        headers: { "X-Idempotency-Key": ref },
        body: {
          transaction_amount: total,
          description: `${qtd} diamantes - Poke Sigma (nick ${nick})`,
          payment_method_id: "pix",
          payer: { email: payerEmail },
          external_reference: ref,
          metadata: { app: TAG, nick, qtd, unit, token, whatsapp: zap || undefined },
          notification_url: publicUrl ? `${publicUrl.replace(/\/$/, "")}/api/webhook` : undefined,
          date_of_expiration: new Date(Date.now() + PIX_MIN * 60000).toISOString().replace("Z", "-00:00"),
        },
      });
      const td = pg.point_of_interaction?.transaction_data || {};
      if (!td.qr_code) throw new Error("Pix sem QR Code na resposta");
      const now = new Date().toISOString();
      const p = { id, token, nick, qtd, unit, total, whatsapp: zap, pagamento: String(pg.id), qr: td.qr_code, qr64: td.qr_code_base64,
        criado: now, expira: pg.date_of_expiration || new Date(Date.now() + PIX_MIN * 60000).toISOString(),
        status: "aguardando", entrega: null, eventos: [{ etapa: "pedido", em: now }] };
      pedidos.set(id, p); porPagamento.set(p.pagamento, id);
      res.json({ ...publico(p), token });
    } catch (e) {
      console.error("[diamantes] pedido", e.message);
      res.status(502).json({ error: "Não conseguimos gerar o Pix agora. Tente de novo em instantes." });
    }
  });

  router.get("/api/diamantes/pedido/:id", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const p = pedidos.get(String(req.params.id));
    if (!p || !p.token || !safeEq(p.token, req.query.t || "")) return res.status(404).json({ error: "Pedido não encontrado." });
    await atualizarDoMP(p);
    res.json(publico(p));
  });

  // ---------- programa de entrega (PC do MisterAlface) ----------
  // Ele chama a cada poucos segundos: manda a tabela de preços e os avisos do andamento,
  // e recebe os pedidos pagos que ainda não foram entregues.
  router.post("/api/bot/diamantes", json, (req, res) => {
    if (!botKey || !safeEq(botKey, req.get("x-bot-key") || "")) return res.status(401).json({ error: "chave inválida" });
    const b = req.body || {};
    bot.vistoEm = Date.now();
    bot.ativo = b.ativo !== false;
    bot.estoque = typeof b.estoque === "number" && Number.isFinite(b.estoque) ? Math.max(0, Math.floor(b.estoque)) : null;
    if (Array.isArray(b.faixas) && b.faixas.length) {
      const ok = b.faixas.map((f) => ({ min: Math.max(1, Math.floor(+f.min)), preco: +f.preco })).filter((f) => f.min >= 1 && f.preco > 0).sort((x, y) => y.min - x.min);
      if (ok.length) { ok[ok.length - 1].min = 1; faixas = ok; }
    }
    const ETAPAS = ["fila", "leilao", "retry", "aceito", "entregue", "manual"];
    for (const ev of Array.isArray(b.eventos) ? b.eventos.slice(0, 50) : []) {
      const p = pedidos.get(String(ev.id));
      if (!p || !ETAPAS.includes(ev.etapa) || p.status !== "pago") continue;
      if (p.entrega?.etapa === "entregue") continue;
      const extra = {};
      if (ev.tentativa) extra.tentativa = Math.min(5, +ev.tentativa || 1);
      if (ev.etapa === "leilao" || ev.etapa === "retry") extra.leilaoEm = new Date().toISOString();
      evento(p, ev.etapa, extra);
    }
    res.set("Cache-Control", "no-store");
    const pagos = [...pedidos.values()].filter((p) => p.status === "pago" && p.entrega?.etapa !== "entregue")
      .map((p) => ({ id: p.id, pagamento: p.pagamento, nick: p.nick, qtd: p.qtd, total: p.total, whatsapp: p.whatsapp, pagoEm: p.pagoEm, etapa: p.entrega?.etapa || null }));
    res.json({ pagos, visitantes: visitantes() });
  });

  return { router, registrarPagamento, sincronizar, situacao };
}
