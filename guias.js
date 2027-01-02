// Guias escritos para a comunidade (texto próprio + números do radar, atualizados todo dia):
//   /guias                          índice dos guias
//   /guias/como-cacar-shiny         guia para iniciantes
//   /guias/quantos-brokes           como planejar quantas Sigma Balls levar
//   /guias/raridades                Raro, Épico e Lendário
//   /guias/mais-faceis-e-dificeis   os 10 mais fáceis e os 10 mais difíceis
export const GUIDES = [
  { slug: "como-cacar-shiny", t: "Como caçar shiny no Poke Sigma: guia para iniciantes", s: "O que é um broke, como funciona o mérito e como se preparar antes de começar a caçar." },
  { slug: "quantos-brokes", t: "Quantas Sigma Balls levar? Como planejar seus brokes", s: "O que as capturas da comunidade mostram sobre quantos brokes separar para cada shiny." },
  { slug: "raridades", t: "Raro, Épico e Lendário: as raridades dos shinies", s: "Quanto cada raridade aparece, quais shinies mais saíram lendários e se raridade custa mais brokes." },
  { slug: "mais-faceis-e-dificeis", t: "Os shinies mais fáceis e mais difíceis do Poke Sigma", s: "Os 10 shinies mais baratos e os 10 mais caros, com média e mediana de brokes." },
];

export function registerGuides(app, { page, index, esc, fmt, pct, send }) {
  const MIN = 20; // só entram nas comparações shinies com pelo menos 20 capturas com brokes
  const dBR = d => d ? d.slice(0, 10).split("-").reverse().join("/") : "—";
  const p0 = (a, b) => b ? fmt((a / b) * 100, 0) + "%" : "—";
  const link = d => `<a href="/shiny/${d.slug}">${esc(d.p)}</a>`;
  const byline = S => `<p class="muted">Por <b>MisterAlface</b> · com dados de ${fmt(S.meta.n)} capturas anunciadas no #sigma-radar até ${dBR(S.meta.until)}</p>`;
  const more = cur => `<h2>Outros guias</h2><ul class="grid">${GUIDES.filter(g => g.slug !== cur).map(g => `<li><a href="/guias/${g.slug}"><span>${esc(g.t)}</span></a></li>`).join("")}</ul>`;
  const crumbs = t => `<p class="crumbs"><a href="/">Início</a> › <a href="/guias">Guias</a> › ${esc(t)}</p>`;
  const solid = ix => ix.list.filter(d => d.mean != null && d.nb >= MIN).sort((a, b) => a.mean - b.mean);
  const article = (g, body, ix) => page({
    title: `${g.t} | Sigma Radar`, desc: g.s, path: `/guias/${g.slug}`, body,
    jsonld: { "@context": "https://schema.org", "@type": "Article", headline: g.t, description: g.s, inLanguage: "pt-BR",
      author: { "@type": "Person", name: "MisterAlface", url: "https://twitch.tv/misteralface" }, dateModified: ix.S.meta.until.slice(0, 10) },
  });

  // ---------- /guias ----------
  function hub(ix) {
    const body = `<p class="crumbs"><a href="/">Início</a> › Guias</p>
<h1>Guias de caça de shiny no Poke Sigma</h1>
<p class="lead">Textos escritos para ajudar quem está começando e quem já caça há tempo a decidir melhor: qual shiny tentar, quantas Sigma Balls separar e o que esperar da sorte.</p>
<p>Todos os números dos guias saem das capturas reais anunciadas no #sigma-radar e são atualizados todo dia, junto com o radar.</p>
<ul class="grid" style="grid-template-columns:1fr">${GUIDES.map(g => `<li><a href="/guias/${g.slug}" style="display:block"><b>${esc(g.t)}</b><br><small>${esc(g.s)}</small></a></li>`).join("")}</ul>
<p class="muted">Tem uma dúvida que merece um guia? Fale com o MisterAlface pela <a href="/contato">página de contato</a>.</p>`;
    return page({ title: "Guias de caça de shiny no Poke Sigma | Sigma Radar", desc: "Guias para caçar shiny no Poke Sigma: brokes, mérito, quantas Sigma Balls levar, raridades e os shinies mais fáceis e difíceis.", path: "/guias", body });
  }

  // ---------- como caçar ----------
  function iniciantes(ix) {
    const g = GUIDES[0], S = ix.S, L = solid(ix), G = S.guide?.dist;
    const easy = L.slice(0, 5), hard = L.slice(-3).reverse();
    const body = `${crumbs("Como caçar shiny")}
<h1>${esc(g.t)}</h1>${byline(S)}
<p class="lead">Caçar shiny no Poke Sigma é uma mistura de paciência, preparação e um pouco de sorte. Este guia explica o básico que todo caçador deveria saber antes de jogar a primeira Sigma Ball.</p>
<h2>O que é um broke</h2>
<p>Na comunidade do Poke Sigma, <b>broke</b> é cada bola gasta tentando capturar um Pokémon shiny. Se você jogou 400 bolas até o shiny ficar preso, foram 400 brokes. É a medida que todo mundo usa para dizer se um shiny "saiu barato" ou "saiu caro", e é por ela que o Sigma Radar compara os shinies entre si.</p>
<h2>O mérito: a chance sobe a cada Sigma Ball que falha</h2>
<p>O jogo tem um sistema de mérito: cada <b>Sigma Ball</b> que falha num shiny aumenta a chance da próxima. Na prática, isso quer dizer duas coisas:</p>
<ul><li><b>Os primeiros brokes são os de menor chance.</b> Pegar logo no começo é pura sorte. Para a maioria das pessoas, o shiny sai depois que o mérito já subiu um bom tanto.</li>
<li><b>Passar da média não é motivo para pânico.</b> Quanto mais você já gastou, mais perto está de pegar.</li></ul>
<h2>Antes de começar: 4 passos</h2>
<ol><li><b>Abra a página do shiny no radar.</b> Em <a href="/shiny">Todos os shinies</a> cada Pokémon tem média, mediana, menor e maior número de brokes já registrados.</li>
<li><b>Olhe a mediana primeiro.</b> Ela mostra até onde metade dos jogadores precisou ir. A média costuma ser puxada para cima por alguns casos de muito azar.</li>
<li><b>Separe brokes com folga.</b> ${G ? `Nas capturas da comunidade, ${p0(G.all - G.x15, G.all)} saíram com até 1,5 vez a média do shiny. Levar esse tanto cobre a maioria dos casos.` : "Levar cerca de 1,5 vez a média do shiny cobre a maioria dos casos."} Veja as contas no guia <a href="/guias/quantos-brokes">Quantas Sigma Balls levar</a>.</li>
<li><b>Acompanhe a sua contagem.</b> Anotar quantos brokes já foram ajuda a saber onde você está em relação à média e à mediana. A extensão <b>Sigma Hunt</b> para o Chrome mostra a média do radar enquanto você caça.</li></ol>
<h2>Qual shiny escolher para começar</h2>
<p>Se é a sua primeira caçada, vale começar por um shiny barato, para entender o ritmo sem gastar muito. Hoje os mais fáceis, entre os que têm pelo menos ${MIN} capturas, são: ${easy.map(d => `${link(d)} (${fmt(d.mean, 0)} brokes em média)`).join(", ")}.</p>
<p>Na outra ponta estão ${hard.map(d => `${link(d)} (${fmt(d.mean, 0)})`).join(", ")}. São caçadas longas, que pedem milhares de Sigma Balls. Vale deixar para quando você já tiver estoque.</p>
<h2>Depois da captura</h2>
<p>Quando o shiny fica preso, o jogo anuncia a captura no canal <b>#sigma-radar</b> do Discord do Sigma Project, com seu nick, a raridade e as bolas usadas. O Sigma Radar lê esse canal todo dia à meia-noite, e no dia seguinte a sua captura já entra nas médias, nos recordes e no ranking de <a href="/#jogadores">jogadores</a>.</p>
<p><a class="cta" href="/shiny">Ver todos os shinies</a></p>
${more(g.slug)}`;
    return article(g, body, ix);
  }

  // ---------- quantos brokes ----------
  function brokes(ix) {
    const g = GUIDES[1], S = ix.S, L = solid(ix), G = S.guide?.dist;
    const bands = [["Fácil", 0, 150], ["Médio", 150, 500], ["Difícil", 500, 1200], ["Muito difícil", 1200, Infinity]]
      .map(([n, a, b]) => { const xs = L.filter(d => d.mean >= a && d.mean < b); return { n, a, b, xs, ex: xs.slice().sort((x, y) => y.nb - x.nb).slice(0, 3) }; });
    const easyGap = L.slice(0, 20).filter(d => d.med < d.mean * 0.6).slice(0, 3);
    const hardTop = L.slice(-5).reverse();
    const hardMedAbove = hardTop.filter(d => d.med >= d.mean).length;
    const dist = G ? `<div class="tw"><table><thead><tr><th>Brokes gastos, comparado à média do shiny</th><th>Capturas</th></tr></thead><tbody>
<tr><td>Até metade da média</td><td>${p0(G.half, G.all)}</td></tr>
<tr><td>Até a média</td><td>${p0(G.one, G.all)}</td></tr>
<tr><td>Mais de 1,5 vez a média</td><td>${p0(G.x15, G.all)}</td></tr>
<tr><td>Mais do dobro da média</td><td>${p0(G.x2, G.all)}</td></tr>
<tr><td>Mais do triplo da média</td><td>${p0(G.x3, G.all)}</td></tr></tbody></table></div>
<p class="muted">Base: ${fmt(G.all)} capturas com brokes informados, de shinies com pelo menos ${MIN} capturas.</p>` : "";
    const body = `${crumbs("Quantas Sigma Balls levar")}
<h1>${esc(g.t)}</h1>${byline(S)}
<p class="lead">"Quantas bolas eu vou precisar?" é a pergunta que todo caçador faz antes de começar. Não existe um número certo, mas as capturas da comunidade dão uma ideia bem clara de quanto separar.</p>
<h2>O que as capturas mostram</h2>
<p>Para comparar shinies de dificuldades diferentes, o Sigma Radar olha cada captura em relação à média do próprio shiny. Uma captura de 300 brokes num shiny de média 600 está em "metade da média". Veja como as capturas se distribuem:</p>
${dist}
<p>Em resumo: ${G ? `um pouco mais da metade das pessoas (${p0(G.one, G.all)}) pega com até a média, e só ${p0(G.x2, G.all)} passam do dobro.` : "a maioria pega perto da média, e poucas pessoas passam do dobro."} Isso vale para o conjunto dos shinies. Um shiny específico pode ter um comportamento um pouco diferente.</p>
<h2>Uma regra prática</h2>
<ul><li><b>Orçamento mínimo:</b> a <b>mediana</b> do shiny. Com isso você tem uma chance de mais ou menos 50% de pegar.</li>
<li><b>Orçamento confortável:</b> <b>1,5 vez a média</b>. ${G ? `Cobre ${p0(G.all - G.x15, G.all)} das capturas registradas.` : ""}</li>
<li><b>Orçamento para não passar aperto:</b> <b>o dobro da média</b>. ${G ? `Cobre ${p0(G.all - G.x2, G.all)} das capturas.` : ""}</li></ul>
<p>Lembre do mérito: cada Sigma Ball que falha aumenta a chance da próxima. Se você chegou no fim do orçamento e ainda não pegou, a chance já está mais alta do que no começo. Se puder, continue.</p>
<h2>Média e mediana contam histórias diferentes</h2>
${easyGap.length ? `<p>Nos shinies baratos a mediana costuma ficar bem abaixo da média. No ${link(easyGap[0])}, por exemplo, a mediana é ${fmt(easyGap[0].med)} brokes e a média é ${fmt(easyGap[0].mean, 0)}. Muita gente pega rápido, e alguns casos de azar puxam a média para cima. Para esses, a mediana é o número mais útil.</p>` : ""}
<p>Nos shinies mais caros acontece o contrário: ${hardMedAbove >= 3 ? `em ${hardMedAbove} dos 5 mais difíceis (${hardTop.map(link).join(", ")}) a mediana fica acima ou muito perto da média.` : `a mediana fica perto da média.`} Como o mérito vai aumentando a chance, quase ninguém pega muito cedo, e as capturas se concentram perto da média. Para esses shinies, planeje pela média.</p>
<h2>Faixas de dificuldade</h2>
<div class="tw"><table><thead><tr><th>Faixa</th><th>Média de brokes</th><th>Shinies</th><th>Exemplos</th></tr></thead><tbody>
${bands.map(b => `<tr><td>${b.n}</td><td>${b.b === Infinity ? `${fmt(b.a)} ou mais` : `${fmt(b.a)} a ${fmt(b.b - 1)}`}</td><td>${fmt(b.xs.length)}</td><td>${b.ex.map(link).join(", ") || "—"}</td></tr>`).join("")}
</tbody></table></div>
<p class="muted">Contando só shinies com pelo menos ${MIN} capturas com brokes informados.</p>
<p><a class="cta" href="/shiny">Ver a média de cada shiny</a></p>
${more(g.slug)}`;
    return article(g, body, ix);
  }

  // ---------- raridades ----------
  function raridades(ix) {
    const g = GUIDES[2], S = ix.S, R = S.rarity || {}, tot = (R.RARO || 0) + (R["ÉPICO"] || 0) + (R["LENDÁRIO"] || 0);
    const GR = S.guide?.rar || {};
    const ratio = k => GR[k] && GR[k][0] ? GR[k][1] / GR[k][0] : null;
    const leg = ix.list.filter(d => d.rc["LENDÁRIO"]).sort((a, b) => b.rc["LENDÁRIO"] - a.rc["LENDÁRIO"] || a.p.localeCompare(b.p)).slice(0, 6);
    const legR = ratio("LENDÁRIO"), rarR = ratio("RARO");
    const everyLeg = R["LENDÁRIO"] ? Math.round(tot / R["LENDÁRIO"]) : null, everyEp = R["ÉPICO"] ? Math.round(tot / R["ÉPICO"]) : null;
    const body = `${crumbs("Raridades")}
<h1>${esc(g.t)}</h1>${byline(S)}
<p class="lead">Todo shiny capturado no Poke Sigma vem com uma raridade: <b>Raro</b>, <b>Épico</b> ou <b>Lendário</b>. Ela aparece no anúncio do #sigma-radar e é motivo de muita comemoração quando vem das altas.</p>
<h2>Quanto cada raridade aparece</h2>
<div class="tw"><table><thead><tr><th>Raridade</th><th>Capturas</th><th>% do total</th></tr></thead><tbody>
${[["RARO", "Raro"], ["ÉPICO", "Épico"], ["LENDÁRIO", "Lendário"]].map(([k, l]) => `<tr><td>${l}</td><td>${fmt(R[k] || 0)}</td><td>${pct(tot ? (R[k] || 0) / tot : null)}</td></tr>`).join("")}
</tbody></table></div>
<p>Dito de outro jeito: ${everyEp ? `mais ou menos <b>1 em cada ${fmt(everyEp)}</b> shinies sai Épico` : ""}${everyLeg ? ` e <b>1 em cada ${fmt(everyLeg)}</b> sai Lendário` : ""}. A imensa maioria é Raro, então um Épico já é uma boa história, e um Lendário é raro de verdade.</p>
<h2>Raridade não é dificuldade</h2>
<p>É comum confundir as duas coisas. A <b>dificuldade</b> é do Pokémon: um Dragonite shiny pede milhares de brokes, um Geodude shiny sai com pouco. A <b>raridade</b> é da captura: dois jogadores pegam o mesmo shiny e um vem Raro, o outro Lendário. No radar, a dificuldade aparece na média de brokes de cada shiny, e a raridade aparece na barra de raridade e no selo de cada captura.</p>
${leg.length ? `<h2>Quais shinies mais saíram Lendários</h2><ul class="grid">${leg.map(d => `<li><a href="/shiny/${d.slug}"><span>${esc(d.p)}</span><small>${fmt(d.rc["LENDÁRIO"])} lendário${d.rc["LENDÁRIO"] > 1 ? "s" : ""}</small></a></li>`).join("")}</ul>
<p>Os shinies que mais aparecem nessa lista costumam ser também os mais capturados no geral. Com mais capturas, mais chances de alguma sair Lendária. Isso não quer dizer que eles tenham uma chance maior.</p>` : ""}
<h2>Raridade alta custa mais brokes?</h2>
${legR && rarR ? `<p>Comparando cada captura com a média do próprio shiny, as capturas <b>Raras</b> gastaram em média ${fmt(rarR * 100, 0)}% da média e as <b>Lendárias</b> gastaram ${fmt(legR * 100, 0)}%. ${legR > rarR * 1.08 ? "Ou seja, nos dados até agora as capturas Lendárias saíram um pouco mais caras." : "Ou seja, nos dados até agora a raridade não muda muito o custo."} Como ainda são poucas capturas Lendárias (${fmt(GR["LENDÁRIO"][0])}), esse número pode mudar bastante.</p>` : `<p>Ainda não há capturas Lendárias suficientes para comparar o custo.</p>`}
<p><a class="cta" href="/">Ver a barra de raridade no radar</a></p>
${more(g.slug)}`;
    return article(g, body, ix);
  }

  // ---------- mais fáceis e difíceis ----------
  function ranking(ix) {
    const g = GUIDES[3], S = ix.S, L = solid(ix);
    const easy = L.slice(0, 10), hard = L.slice(-10).reverse();
    const row = (d, i) => `<tr><td>${i + 1}</td><td>${link(d)}</td><td>${fmt(d.mean, 0)}</td><td>${fmt(d.med)}</td><td>${fmt(d.nb)}</td></tr>`;
    const tbl = xs => `<div class="tw"><table><thead><tr><th>#</th><th>Shiny</th><th>Média de brokes</th><th>Mediana</th><th>Capturas</th></tr></thead><tbody>${xs.map(row).join("")}</tbody></table></div>`;
    const gap = hard[0] && easy[0] ? Math.round(hard[0].mean / easy[0].mean) : null;
    const body = `${crumbs("Mais fáceis e mais difíceis")}
<h1>${esc(g.t)}</h1>${byline(S)}
<p class="lead">Nem todo shiny custa o mesmo. ${gap ? `Entre o mais barato e o mais caro do ranking, a diferença é de cerca de <b>${fmt(gap)} vezes</b> em brokes.` : ""} Aqui estão os extremos, para você escolher a próxima caçada sabendo onde está entrando.</p>
<p>Para a lista ser justa, só entram shinies com pelo menos <b>${MIN} capturas</b> com brokes informados. Shinies com poucas capturas podem ter médias muito instáveis.</p>
<h2>Os 10 shinies mais fáceis</h2>
${tbl(easy)}
<p>Nessa ponta, a mediana quase sempre fica bem abaixo da média. Muita gente pega com poucos brokes, e alguns casos de azar puxam a média para cima. Se você quer um primeiro shiny sem gastar muito, comece por aqui.</p>
<h2>Os 10 shinies mais difíceis</h2>
${tbl(hard)}
<p>No topo costumam aparecer evoluções finais e Pokémon fortes. São caçadas de milhares de Sigma Balls. Aqui a mediana fica perto da média, ou até acima dela: quase ninguém pega cedo, e o mérito vai aumentando a chance até a captura. Vale juntar um bom estoque antes de começar, e o guia <a href="/guias/quantos-brokes">Quantas Sigma Balls levar</a> ajuda a fazer a conta.</p>
<p>A lista muda com o tempo: a cada dia entram novas capturas, e as médias vão ficando mais precisas.</p>
<p><a class="cta" href="/shiny">Ver todos os shinies</a></p>
${more(g.slug)}`;
    return article(g, body, ix);
  }

  const R = { "como-cacar-shiny": iniciantes, "quantos-brokes": brokes, "raridades": raridades, "mais-faceis-e-dificeis": ranking };
  app.get("/guias", (req, res) => send(res, hub(index())));
  app.get("/guias/:slug", (req, res, next) => { const f = R[String(req.params.slug).toLowerCase()]; if (!f) return next(); send(res, f(index())); });
}
