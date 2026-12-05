/* Modos isolados: o endpoint 5x2 nunca recorre ao endpoint do modo atual. */
const MODO_5X2 = new URLSearchParams(location.search).get('modo') === '5x2';
function chaveModo(chave) { return MODO_5X2 ? `5x2:${chave}` : chave; }
function urlModo(url) {
    const destino = new URL(url, location.href);
    if (MODO_5X2 && destino.hostname === 'n8n.orbbotia.com' && destino.pathname.startsWith('/webhook/')
        && !destino.pathname.startsWith('/webhook/5x2-')) {
        destino.pathname = destino.pathname.replace('/webhook/', '/webhook/5x2-');
    }
    return destino.href;
}
function versoesTurmas() { return Array.isArray(alertasConfig.turmas5x2) ? alertasConfig.turmas5x2 : []; }
function ultimaConfiguracaoTurmas(versoes=versoesTurmas()) {
    return [...versoes].sort((a,b)=>b.inicio.localeCompare(a.inicio))[0];
}
function turmasAtuais() { return ultimaConfiguracaoTurmas()?.turmas || []; }
function turmaColaborador(func) { return turmasAtuais().find(t=>t.membros.includes(String(func.id))); }
function pertenceAoModo(func) { return !MODO_5X2 || !!turmaColaborador(func); }
function temFolgasFixasNo5x2(pessoa,data) {
    return MODO_5X2 && agendaVigente(pessoa,'5x2',data)?.regime==='fixa';
}
function fiscalComRegraPropria(pessoa,data,fiscais=fiscaisPadraoConfig) {
    return temFolgasFixasNo5x2(pessoa,data) && fiscais.some(f=>normalizeStr(f.nome)===normalizeStr(pessoa.nome));
}
function participaDaPrevisao(pessoa,data) {
    return pertenceAoModo(pessoa) || (MODO_5X2 && (aprendizConfigurado(pessoa) || fiscalComRegraPropria(pessoa,data)));
}
function regraTabelaExtra(tabela) {
    if (['5x2','propria'].includes(tabela?.regraEscala)) return tabela.regraEscala;
    return /\b(jovem aprendiz|jovens aprendizes)\b/.test(normalizeStr(tabela?.titulo || '')) ? 'propria' : '5x2';
}
function tabelaJovemAprendiz(tabela) { return !!tabela && regraTabelaExtra(tabela)==='propria'; }
function nomesAprendizesConfigurados() {
    return tabelasExtrasConfig.filter(tabelaJovemAprendiz).flatMap(t=>[
        ...(t.defaultRows || []).map(row=>row[t.colunas[0]]),
        ...[...document.querySelectorAll('.linha-tbl-extra')].filter(el=>el.dataset.tbl===t.id).map(el=>el.querySelector('select')?.value)
    ]).filter(Boolean);
}
function aprendizConfigurado(func) { return nomesAprendizesConfigurados().some(nome=>normalizeStr(nome)===normalizeStr(func.nome)); }
function nomesAprendizesNoFormulario() {
    return [...document.querySelectorAll('.linha-tbl-extra')].filter(el=>tabelaJovemAprendiz(tabelasExtrasConfig.find(t=>t.id===el.dataset.tbl))).map(el=>el.querySelector('select')?.value).filter(Boolean);
}
function referenciaDomingo5x2(func,turma) {
    const explicita=turma?.referencias?.[String(func.id)];
    if (explicita) return explicita;
    const regra=(func.regrasFolga || []).find(r=>r?.tipo==='ciclo' && String(r.dia)==='0'
        && /^\d{4}-\d{2}-\d{2}$/.test(r.dataBase || '') && new Date(`${r.dataBase}T12:00:00Z`).getUTCDay()===0);
    return regra?.dataBase || '';
}
function diaFolgaCasada(turma) {
    return Number(turma.diaMantido ?? (turma.id==='a'?4:turma.id==='b'?5:turma.dias[1]));
}
const diasCurtos = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
function regraFixaNoDia(regra,dia) {
    return regra?.tipo==='fixa' && String(regra.dia)===String(dia);
}
function diasFixosCadastro(func) {
    return diasCurtos.map((_,dia)=>dia).filter(dia=>(func?.regrasFolga || []).some(r=>regraFixaNoDia(r,dia)));
}
function fonteFolgas(turma,id) {
    if (turma?.usarFixasCadastro?.includes(String(id))) return 'cadastro';
    if (turma?.folgasFixasDomSeg?.includes(String(id))) return 'anterior';
    return 'turma';
}
function diasFixosDaTurma(func,turma) {
    const fonte=fonteFolgas(turma,func.id);
    if (fonte==='anterior') return [0,1];
    return fonte==='cadastro' ? diasFixosCadastro(func) : [];
}
function semanasCiclo5x2(turma,id) {
    return turma?.ciclosSemanas?.[id] ?? 3;
}
function resumoRegra5x2(f,turma,data=getHojeISO()) {
    const ativa=agendaVigente(f,'5x2',data);
    if (ativa && ativa.regime!=='anterior') return descricaoAgenda(ativa,data);
    if (!turma) return aprendizConfigurado(f)?'Tabela com regras próprias':'Sem turma nesta data';
    const fixos=diasFixosDaTurma(f,turma);
    if (fixos.length) return 'Folga fixa · '+fixos.map(d=>diasCurtos[d]).join(' e ');
    if (aprendizConfigurado(f)) return 'Tabela com regras próprias';
    const ref=referenciaDomingo5x2(f,turma);
    return `Ciclo de ${7*semanasCiclo5x2(turma,f.id)} dias · ${ref?'Domingo-base '+formatarDataBR(ref)+(turma.referencias?.[f.id]?'':' (do cadastro)'):'Sem domingo-base'}`;
}
function regraTurma(func,data,agenda=null) {
    const turma=turmaColaborador(func,data);
    if (turma) {
        const fixos=agenda?[]:diasFixosDaTurma(func,turma);
        if (fixos.length) {
            const dia=new Date(`${data}T12:00:00Z`).getUTCDay();
            return fixos.includes(dia) ? {tipo:'fixa',desc:'Folga fixa individual'} : null;
        }
        const ref=agenda?.dataBase || referenciaDomingo5x2(func,turma);
        if (ref) {
            const atual=new Date(`${data}T12:00:00Z`),dia=atual.getUTCDay();
            const domingo=new Date(atual);
            domingo.setUTCDate(atual.getUTCDate()-dia);
            const base=new Date(`${ref}T12:00:00Z`);
            const dias=Math.round((domingo-base)/86400000);
            if (dias>=0 && dias%(agenda?.intervalo || 7*semanasCiclo5x2(turma,func.id))===0) {
                return dia===0 || dia===diaFolgaCasada(turma) ? {tipo:'ciclo',desc:`Folga 5×2 — ${turma.nome} (semana de domingo)`} : null;
            }
        }
    }
    return turma?.dias.includes(new Date(`${data}T12:00:00`).getDay()) ? {tipo:'fixa',desc:`Folga 5×2 — ${turma.nome}`} : null;
}
function conferirFolgasTurmas() {
    const data=document.getElementById('dataConferenciaTurmas').value;
    const resultado=document.getElementById('resultadoConferenciaTurmas');
    if (!data) { resultado.textContent='Escolha a data da escala.'; return; }
    if (!estadoEscala.configCarregada || !estadoEscala.funcionariosCarregados) {
        resultado.textContent='Carregue as configurações e o cadastro antes de conferir as folgas.';
        return;
    }
    const turmas=turmasAtuais();
    if (!turmas.length) { resultado.textContent='Nenhuma turma salva.'; return; }
    const folgantes=new Set(nomesFolgaConfigurada(data).map(normalizeStr));
    const linhas=funcionarios.filter(f=>turmaColaborador(f,data)).map(f=>{
        const turma=turmaColaborador(f,data);
        const situacao=isDesativado(f,data) || isDeFerias(f,data) || getObjAusencia(f,data)
            ? 'Indisponível' : folgantes.has(normalizeStr(f.nome)) ? 'Folga prevista' : 'Sem folga prevista';
        return `<li>${escapeHTML(f.nome)} · ${escapeHTML(turma.nome)} · ${situacao} · ${escapeHTML(resumoRegra5x2(f,turma,data))}</li>`;
    });
    const dias=['domingo','segunda','terça','quarta','quinta','sexta','sábado'];
    const combinacoes=turmas.map(t=>`${escapeHTML(t.nome)} · domingo e ${dias[diaFolgaCasada(t)] || 'dia indefinido'}`).join('<br>');
    resultado.innerHTML=`<p>Previsão para ${escapeHTML(formatarDataBR(data))} com as turmas atuais.</p><p>${combinacoes}</p><ul>${linhas.join('')}</ul>`;
}
let turmasEdicao=[];
function turmasIniciais() { return [{id:'a',nome:'Turma A',dias:[2,4],membros:[]},{id:'b',nome:'Turma B',dias:[3,5],membros:[]}]; }
function inicializarModoUI() {
    document.getElementById('modoAtualNome').textContent=MODO_5X2 ? 'Escala 5×2' : 'Escala atual';
    const opcao=document.querySelector('#mobileNavSelect option[value="turmas5x2"]');
    opcao.hidden=opcao.disabled=!MODO_5X2;
    document.querySelector('[data-tab="turmas5x2"]').hidden=!MODO_5X2;
    if (!MODO_5X2) return;
    document.title='Escalas — modo 5×2';
    document.getElementById('diaEquipe').closest('label').hidden=true;
    const abrirDia=document.getElementById('abrirDiaEquipe');
    abrirDia.textContent='Ajustar uma data…';
    abrirDia.onclick=()=>{
        const campo=document.getElementById('diaEquipe');
        const data=document.getElementById('escolhaDiaEquipe');
        data.min=campo.min; data.max=campo.max; data.value=campo.value;
        data.closest('dialog').showModal();
    };
    carregarTurmasEdicao();
    document.getElementById('turmasStatus').textContent=estadoEscala.configCarregada
        ? 'Configure e salve as turmas antes de gerar escalas.'
        : 'Modo 5×2 ainda não conectado. Instale a migração e publique o workflow 5×2; depois atualize a página.';
}
function carregarTurmasEdicao() {
    const turmas=turmasAtuais();
    turmasEdicao=structuredClone(turmas.length ? turmas : turmasIniciais());
    renderizarTurmasEdicao();
}
function renderizarTurmasEdicao() {
    const dias=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
    document.getElementById('turmasLista').innerHTML=turmasEdicao.map((t,i)=>`<fieldset class="turma-card"><legend>${escapeHTML(t.nome)}</legend>
        <label>Nome da turma<input type="text" value="${escapeHTML(t.nome)}" maxlength="60" onchange="turmasEdicao[${i}].nome=this.value"></label>
        <div class="turma-dias">${dias.map((dia,d)=>`<label><input type="checkbox" ${t.dias.includes(d)?'checked':''} onchange="editarDiaTurma(${i},${d},this.checked)">${dia}</label>`).join('')}</div>
        <p>Selecione dois dias de folga.</p><button type="button" class="btn-action" onclick="abrirSeletorTurma(${i})">🔍 Selecionar participantes (${t.membros.length})</button>
        <label>Outra folga na semana de domingo a sábado<select onchange="turmasEdicao[${i}].diaMantido=Number(this.value)">${t.dias.filter(d=>d!==0).map(d=>`<option value="${d}" ${d===diaFolgaCasada(t)?'selected':''}>${dias[d]}</option>`).join('')}</select></label>
        <button type="button" class="btn-danger" onclick="turmasEdicao.splice(${i},1);renderizarTurmasEdicao()">Remover turma</button></fieldset>`).join('');
}
function editarDiaTurma(i,d,marcado) { turmasEdicao[i].dias=marcado ? [...new Set([...turmasEdicao[i].dias,d])] : turmasEdicao[i].dias.filter(x=>x!==d); }
function limparReferenciasDomingo() {
    const status=document.getElementById('turmasStatus');
    const total=turmasEdicao.reduce((n,t)=>n+Object.values(t.referencias || {}).filter(Boolean).length,0);
    if (!total) { status.textContent='As turmas atuais já estão sem referências de domingo.'; return; }
    if (!confirm(`Limpar as referências de domingo (${total}) de todas as turmas? O ciclo passará a usar o domingo do cadastro individual, quando houver.`)) return;
    for (const turma of turmasEdicao) turma.referencias={};
    renderizarTurmasEdicao();
    status.textContent='Referências de domingo limpas. Clique em Salvar turmas para confirmar a alteração.';
}
function editarMembroTurma(i,id,marcado) {
    const outra=turmasEdicao.findIndex((t,j)=>j!==i && t.membros.includes(id));
    if (marcado && outra>=0 && !confirm(`Transferir este colaborador de ${turmasEdicao[outra].nome} para ${turmasEdicao[i].nome}?`)) { renderizarTurmasEdicao(); return; }
    if (marcado) turmasEdicao.forEach(t=>t.membros=t.membros.filter(x=>x!==id));
    turmasEdicao[i].membros=marcado ? [...turmasEdicao[i].membros,id] : turmasEdicao[i].membros.filter(x=>x!==id);
    renderizarTurmasEdicao();
}
function adicionarTurma() { turmasEdicao.push({id:crypto.randomUUID(),nome:`Turma ${turmasEdicao.length+1}`,dias:[],membros:[]}); renderizarTurmasEdicao(); }
function validarTurmas(turmas) {
    if (!turmas.length) throw new Error('Adicione pelo menos uma turma.');
    const membros=new Set(),ids=new Set();
    for (const t of turmas) {
        if (!t.nome.trim() || ids.has(t.id)) throw new Error('Informe nomes e identificadores válidos para as turmas.');
        ids.add(t.id);
        if(t.diaMantido!=null && (!t.dias.includes(Number(t.diaMantido)) || Number(t.diaMantido)===0)) throw new Error(`${t.nome}: escolha a folga que permanece na semana do domingo.`);
        if (Object.values(t.ciclosSemanas || {}).some(n=>!Number.isSafeInteger(n) || n<1)) throw new Error(t.nome+': informe um número inteiro de semanas maior que zero.');
        for(const ref of Object.values(t.referencias || {})) if(ref && (!/^\d{4}-\d{2}-\d{2}$/.test(ref) || new Date(`${ref}T12:00:00Z`).getUTCDay()!==0)) throw new Error('A referência individual deve ser um domingo.');
        if (t.dias.length!==2 || new Set(t.dias).size!==2 || t.dias.some(d=>!Number.isInteger(d)||d<0||d>6)) throw new Error(`${t.nome}: escolha exatamente dois dias distintos de folga.`);
        for (const id of t.membros) { if(membros.has(id)) throw new Error('Um colaborador não pode pertencer a duas turmas.'); membros.add(id); }
    }
}
async function persistirVigencia5x2(inicio,turmas) {
    const anteriores=alertasConfig.turmas5x2;
    alertasConfig.turmas5x2=[...versoesTurmas().filter(v=>v.inicio!==inicio),{inicio,turmas:structuredClone(turmas)}].sort((a,b)=>a.inicio.localeCompare(b.inicio));
    try {
        if (!await salvarConfiguracoes({notificar:false})) throw new Error('Tente salvar novamente.');
    } catch(e) {
        alertasConfig.turmas5x2=anteriores;
        gravarLocal('cfg_alertas_individuais',JSON.stringify(alertasConfig));
        throw e;
    }
}
async function salvarTurmas5x2() {
    const status=document.getElementById('turmasStatus'),botao=document.getElementById('salvarTurmas');
    if (botao.disabled) return;
    const inicio=ultimaConfiguracaoTurmas()?.inicio || getHojeISO();
    try {
        if (!estadoEscala.configCarregada) throw new Error('Carregue as configurações do modo 5×2 antes de salvar.');
        validarTurmas(turmasEdicao);
        if (versoesTurmas().some(v=>v.inicio===inicio) && !confirm('Salvar esta configuração de turmas para todas as datas da previsão 5×2?')) return;
        botao.disabled=true;
        gravarLocal('turmas_edicao',JSON.stringify({inicio,turmas:turmasEdicao}));
        await persistirVigencia5x2(inicio,turmasEdicao);
        removerLocal('turmas_edicao');
        if (document.getElementById('dataConferenciaTurmas').value) conferirFolgasTurmas();
        status.textContent='Turmas salvas e confirmadas para toda a previsão 5×2.'+'.';
        renderizarTurmasEdicao(); atualizarOpcoesDropdown(); renderizarCalendario();
    } catch(e) { status.textContent='NÃO SALVO: '+e.message; }
    finally { botao.disabled=false; }
}
function recuperarTurmasEdicao() {
    const copia=parseJSONField(lerLocal('turmas_edicao'),null);
    if (!copia) return alert('Nenhuma alteração pendente guardada neste aparelho.');
    if (copia.inicio!==ultimaConfiguracaoTurmas()?.inicio && versoesTurmas().length) return alert('A cópia pendente é de uma configuração antiga. Confira a lista atual de participantes.');
    turmasEdicao=copia.turmas; renderizarTurmasEdicao();
}
function validarMembros5x2(data,nomes,escalaPublicada,layout) {
    if (!MODO_5X2) return;
    if (!turmasAtuais().some(t=>t.membros.length)) throw new Error('Nenhuma turma 5×2 tem participantes cadastrados.');
    const membros=new Set(funcionarios.filter(f=>pertenceAoModo(f,data)).map(f=>normalizeStr(f.nome)));
    const aprendizes=new Set(nomesAprendizesNoFormulario().map(normalizeStr));
    const folgantes=new Set(nomesUnicos(document.getElementById('folgas')?.value).map(normalizeStr));
    nomesAprendizesConfigurados().forEach(nome=>{if(folgantes.has(normalizeStr(nome))) aprendizes.add(normalizeStr(nome));});
    const folgasPublicadas=new Set(nomesUnicos(escalaPublicada?.folgas).map(normalizeStr));
    const tabelasPublicadas=parseJSONField(escalaPublicada?.json_layout,{})?.tabelas;
    if (escalaPublicada?.data_escala?.slice(0,10)===data && Array.isArray(tabelasPublicadas)) {
        const regrasProprias=new Set(tabelasExtrasConfig.filter(tabelaJovemAprendiz).map(t=>t.id));
        for (const tabela of tabelasPublicadas) {
            if (!regrasProprias.has(tabela.id) || !tabelaJovemAprendiz(tabela)) continue;
            for (const linha of tabela.defaultRows || []) {
                const nome=normalizeStr(linha[tabela.colunas[0]] || '');
                if (!folgantes.has(nome) || !folgasPublicadas.has(nome) || aprendizes.has(nome)) continue;
                aprendizes.add(nome);
                const destino=layout?.tabelas.find(t=>t.id===tabela.id);
                if (destino) {
                    const linhaAtual=Object.fromEntries(destino.colunas.map(col=>[col,linha[col] || '']));
                    linhaAtual[destino.colunas[0]]=linha[tabela.colunas[0]];
                    destino.defaultRows=[...(destino.defaultRows || []),linhaAtual];
                }
            }
        }
    }
    const fiscaisEscalados=new Set([...document.querySelectorAll('#escalaForm .fiscal-nome')].map(sel=>normalizeStr(valorSelect(sel))));
    const fiscaisExcecao=new Set(funcionarios.filter(f=>{
        const nome=normalizeStr(f.nome);
        return (fiscaisEscalados.has(nome) && temFolgasFixasNo5x2(f,data))
            || (folgantes.has(nome) && fiscalComRegraPropria(f,data));
    }).map(f=>normalizeStr(f.nome)));
    const invalidos=nomes.filter(n=>!membros.has(normalizeStr(n)) && !aprendizes.has(normalizeStr(n)) && !fiscaisExcecao.has(normalizeStr(n)));
    if (invalidos.length) throw new Error('Sem turma 5×2 nesta data: '+invalidos.join(', ')+'. Confira a turma ou a regra individual de quem atua como fiscal.');
}

let turmaSelecionadaIndex=0;
function abrirSeletorTurma(i) {
    if (!estadoEscala.funcionariosCarregados) return alert('A lista de colaboradores não foi carregada. Tente atualizar a base antes de selecionar participantes.');
    turmaSelecionadaIndex=i;
    openMultiSelectModal('', 'Participantes — '+turmasEdicao[i].nome, 'turma5x2');
}
function renderizarSeletorTurma() {
    const turma=turmasEdicao[turmaSelecionadaIndex];
    document.getElementById('modalCheckboxesList').innerHTML=funcionarios.map(f=>`<label class="checkbox-item" data-nome="${escapeHTML(normalizeStr(f.nome))}"><input type="checkbox" value="${escapeHTML(String(f.id))}" ${turma.membros.includes(String(f.id))?'checked':''}><span>${escapeHTML(f.nome)}</span></label>`).join('');
}
function confirmarSeletorTurma() {
    const ids=[...document.querySelectorAll('#modalCheckboxesList input:checked')].map(el=>el.value);
    const outros=turmasEdicao.filter((t,i)=>i!==turmaSelecionadaIndex && t.membros.some(id=>ids.includes(id)));
    if(outros.length && !confirm('Transferir os participantes selecionados das outras turmas para esta turma?')) return;
    const destino=turmasEdicao[turmaSelecionadaIndex];
    for (const turma of outros) {
        for (const id of turma.membros.filter(id=>ids.includes(id))) {
            destino.ciclosSemanas={...destino.ciclosSemanas,[id]:semanasCiclo5x2(turma,id)};
            destino.referencias={...destino.referencias,[id]:turma.referencias?.[id] || ''};
            for (const chave of ['usarFixasCadastro','folgasFixasDomSeg']) {
                destino[chave]=(destino[chave] || []).filter(x=>x!==id);
                if (turma[chave]?.includes(id)) destino[chave].push(id);
            }
        }
    }
    turmasEdicao.forEach((t,i)=>{t.membros=i===turmaSelecionadaIndex?ids:t.membros.filter(id=>!ids.includes(id));});
    renderizarTurmasEdicao();closeMultiSelectModal();
}
