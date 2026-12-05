let pedidoCalendario=0, resumoEquipe=null;

function desenharFolgasEquipe() {
    if (!document.getElementById('painelEquipe').open) return;
    const lista=document.getElementById('listaEquipe');
    if (!resumoEquipe || !resumoEquipe.consultaCompleta || !estadoEscala.funcionariosCarregados || !estadoEscala.configCarregada) {
        lista.textContent=resumoEquipe ? 'Não foi possível conferir a equipe e as escalas do mês. Atualize o calendário.' : 'Carregando folgas…';
        return;
    }
    const {mes,dias,escalas}=resumoEquipe;
    const campo=document.getElementById('diaEquipe');
    campo.min=mes+'-01'; campo.max=mes+'-'+dias;
    if (!campo.value.startsWith(mes)) campo.value=getHojeISO().startsWith(mes)?getHojeISO():campo.min;
    const publicadas=new Map(escalas.map(e=>[String(e.data_escala).slice(0,10),nomesUnicos(e.folgas)]));
    const pessoas=new Map();
    function incluir(nome) {
        const chave=normalizeStr(nome);
        if (!pessoas.has(chave)) pessoas.set(chave,{nome,dias:[]});
        return pessoas.get(chave);
    }
    const vigencias=new Map();
    for (let dia=1;dia<=dias;dia++) {
        const data=mes+'-'+String(dia).padStart(2,'0');
        const salva=publicadas.has(data);
        const equipe=funcionarios.filter(f=>!isDesativado(f,data) && (pertenceAoModo(f,data) || (MODO_5X2 && aprendizConfigurado(f))));
        equipe.forEach(f=>incluir(f.nome));
        const vigencia=vigenciaTurmasNaData(data);
        if (vigencia && !vigencias.has(vigencia.inicio)) vigencias.set(vigencia.inicio,data);
        const salvos=new Map((publicadas.get(data)||[]).map(n=>[normalizeStr(n),n]));
        for (const f of equipe) {
            const extra=getObjFolgaExtra(f,data), regra=getObjRegraFolgaCombinada(f,data);
            if (!extra && !regra) continue;
            const turma=turmaColaborador(f,data);
            let motivo;
            if (extra) motivo=extra.feriadoRef?'Compensação de feriado':'Extra/banco';
            else if (regra.tipo==='ciclo') motivo=regra.desc.includes('semana de domingo') && new Date(data+'T12:00:00').getDay()!==0?'Casada com domingo':'Ciclo';
            else motivo=MODO_5X2 && regra.desc!=='Folga fixa individual' && turma && !diasFixosDaTurma(f,turma).length && !aprendizConfigurado(f)?'Fixa da turma':'Fixa individual';
            const publicada=salvos.delete(normalizeStr(f.nome));
            incluir(f.nome).dias.push({data,dia,salva:publicada,motivo,estado:publicada?'Publicada':salva?'Falta publicar':'Prevista'});
        }
        for (const nome of salvos.values()) incluir(nome).dias.push({data,dia,salva:true,motivo:'Só publicada',estado:'Origem não registrada'});

    }
    const linhas=[...pessoas.values()].sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
    function identificacao(p) {
        const nome=escapeHTML(p.nome);

        const f=funcionarios.find(item=>normalizeStr(item.nome)===normalizeStr(p.nome));
        const dataPadrao=campo.value;
        if (!MODO_5X2 || !f || ![...vigencias.values()].some(d=>turmaColaborador(f,d))) {
            const descricao=f?resumoPessoaNoModo(f,MODO_5X2?'5x2':'normal',dataPadrao,null):'Sem cadastro ativo';
            return `<div class="resumo-regra"><strong>${nome}</strong><small>${escapeHTML(descricao)}</small>${f?`<button type="button" data-regra="${escapeHTML(f.id)}" data-vigente="${dataPadrao}">Folgas e ciclos</button>`:''}</div>`;
        }
        const datas=new Set(vigencias.values());
        for (const r of f.agendas || []) if (r.modo!=='normal' && r.inicio.startsWith(mes)) datas.add(r.inicio);
        const periodos=[];
        let regraAnterior;
        for (const data of [...datas].sort()) {
            const turma=turmaColaborador(f,data);
            if (!turma) {
                regraAnterior=undefined;
                continue;
            }
            const regra=regraDoPeriodo5x2(f,turma,data);
            const chave=JSON.stringify(regra);
            if (chave!==regraAnterior) periodos.push({data,turma,regra});
            regraAnterior=chave;
        }
        function renderizarPeriodo({data,turma,regra},acao) {
            const resumo=resumoRegra5x2(f,turma,data);
            const quando=periodos.length>1?'Válida desde '+formatarDataBR(data)+' neste mês · ':'';
            const dias=periodos.length>1 && regra.diasTurma
                ? ' · Folgas da turma '+regra.diasTurma.map(d=>diasCurtos[d]).join(' e ')+(regra.dataBase?' · Com domingo, mantém '+diasCurtos[regra.diaCasado]:'')
                : '';
            return `<small>${escapeHTML(quando+resumo+dias)}</small><button type="button" data-regra="${escapeHTML(f.id)}" data-vigente="${data}">${acao}</button>`;
        }
        const recente=periodos.at(-1);
        const anteriores=periodos.slice(0,-1).reverse();
        const historico=anteriores.length
            ? `<details class="historico-regra"><summary>Ver histórico</summary><ul>${anteriores.map(periodo=>`<li>${renderizarPeriodo(periodo,'Corrigir vigência')}</li>`).join('')}</ul></details>`
            : '';
        return `<div class="resumo-regra"><strong>${nome}</strong>${renderizarPeriodo(recente,'Editar regra')}${historico}</div>`;
    }
    lista.innerHTML=linhas.map(p=>`<div class="linha-equipe" data-nome="${escapeHTML(normalizeStr(p.nome))}">${identificacao(p)}<div>${p.dias.map(({data,salva,dia,motivo,estado})=>{
        const tipo=salva?'publicada':'prevista';
        const semana=['dom','seg','ter','qua','qui','sex','sáb'][new Date(data+'T12:00:00').getDay()];
        return `<button type="button" class="dia-equipe ${tipo}" data-dia="${data}" data-resumo="${escapeHTML(estado+' · '+motivo)}"><b>${dia} ${semana}</b><small>${escapeHTML(motivo)}</small><small>${escapeHTML(estado)}</small></button>`;
    }).join('') || '<small>Sem folgas no mês</small>'}</div></div>`).join('') + '<p class="equipe-vazia" hidden>Nenhum colaborador encontrado.</p>';
    filtrarFolgasEquipe();
}

function regraDoPeriodo5x2(f,turma,data) {
    const agenda=agendaVigente(f,'5x2',data);
    if (agenda?.regime==='fixa') return {diasFixos:[...agenda.dias].sort()};
    const cicloIndividual=agenda?.regime==='ciclo';
    const diasFixos=cicloIndividual?[]:diasFixosDaTurma(f,turma);
    if (diasFixos.length) return {diasFixos:[...diasFixos].sort()};
    if (aprendizConfigurado(f)) return cicloIndividual
        ? {dataBase:agenda.dataBase,intervalo:agenda.intervalo}
        : {tabelaPropria:true};
    const dataBase=cicloIndividual?agenda.dataBase:referenciaDomingo5x2(f,turma);
    const diasTurma=[...turma.dias].sort();
    if (!dataBase) return {diasTurma};
    return {diasTurma,dataBase,intervalo:cicloIndividual?agenda.intervalo:7*semanasCiclo5x2(turma,f.id),diaCasado:diaFolgaCasada(turma)};
}

function filtrarFolgasEquipe() {
    const filtro=normalizeStr(document.getElementById('buscaEquipe').value);
    const linhas=document.querySelectorAll('#listaEquipe .linha-equipe');
    let visiveis=0;
    for (const linha of linhas) {
        linha.hidden=!linha.dataset.nome.includes(filtro);
        if (!linha.hidden) visiveis++;
    }
    const vazio=document.querySelector('#listaEquipe .equipe-vazia');
    if (vazio) vazio.hidden=visiveis>0;
}

let abrindoDiaEquipe=false;
async function editarFolgasDia(data,botao) {
    if (abrindoDiaEquipe) return;
    if (!resumoEquipe?.consultaCompleta || !estadoEscala.funcionariosCarregados || !estadoEscala.configCarregada || !data || data.slice(0,7)!==resumoEquipe.mes) return alert('Selecione uma data do mês carregado.');
    abrindoDiaEquipe=true; botao.disabled=true;
    try {
        const campo=document.getElementById('data_escala');
        if (!(estadoEscala.pendente && estadoEscala.dataFormulario===data)) {
            const salva=await consultarEscala(data);
            const remoto=await requestJSON(N8N_GET_DRAFT+'?data='+encodeURIComponent(data));
            if (!remoto?.payload && remoto?.status!=='vazio') throw new Error('Não foi possível verificar o rascunho do dia.');
            const temRascunho=!!remoto.payload || !!lerLocal('escala_rascunho_'+data);
            if (salva && !temRascunho) {
                if (!await prepararEdicao(encodeData(salva))) return;
            } else {
                campo.value=data;
                const restaurado=await aoMudarDataEscala({propagarErro:true});
                if (campo.value!==data) return;
                if (!restaurado && temRascunho) throw new Error('O rascunho mudou. Atualize o calendário antes de editar.');
                if (!restaurado && !salva) aplicarAlocacao(document.getElementById('folgas'),nomesFolgaConfigurada(data),{confirmar:false});
            }
        }
        openTab('cadastrar');
        openMultiSelectModal('folgas','Folgas de '+formatarDataBR(data),'normal');
    } catch(e) { alert('Não foi possível abrir as folgas. '+e.message); }
    finally { abrindoDiaEquipe=false; botao.disabled=false; }
}

document.getElementById('listaEquipe').addEventListener('click',e=>{
    const botao=e.target.closest('button[data-dia]');
    const editar=e.target.closest('[data-regra]');
    if (editar) return abrirFichaCiclos(editar.dataset.regra,editar.dataset.vigente);
    if (!botao) return;
    if (!MODO_5X2) return editarFolgasDia(botao.dataset.dia,botao);
    const data=botao.dataset.dia;
    const linha=botao.closest('.linha-equipe');
    const f=funcionarios.find(item=>normalizeStr(item.nome)===linha.dataset.nome);
    const turma=f && turmaColaborador(f,data);
    const dialog=document.getElementById('detalheFolga5x2');
    dialog.querySelector('h3').textContent=linha.querySelector('strong').textContent+' · '+formatarDataBR(data);
    dialog.querySelector('p').textContent=botao.dataset.resumo;
    dialog.querySelector('small').textContent=f?'Regra vigente · '+resumoRegra5x2(f,turma,data):'Sem cadastro ativo';
    const regra=dialog.querySelector('[data-alterar]');
    regra.hidden=!f;
    regra.onclick=()=>{dialog.close();abrirFichaCiclos(f.id,data);};
    dialog.querySelector('[data-ajustar]').onclick=()=>{dialog.close();editarFolgasDia(data,botao);};
    dialog.showModal();
});
