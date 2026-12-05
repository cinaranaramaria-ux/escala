/* Uma entrada de agenda é lida pelos dois modos quando seu escopo é "ambos". */
function agendaVigente(pessoa,modo,data) {
    let ativa=null;
    for (const regra of pessoa.agendas || []) {
        if ((regra.modo===modo || regra.modo==='ambos') && (modo==='5x2' || regra.inicio<=data) && (!ativa || regra.inicio>=ativa.inicio)) ativa=regra;
    }
    return ativa;
}

function atualizarAgenda(agendas,nova) {
    const resultado=[];
    for (let regra of agendas) {
        if (nova.modo!=='normal' && regra.modo!=='normal') {
            if (regra.modo==='5x2') continue;
            regra={...regra,modo:'normal'};
        }
        if (regra.inicio!==nova.inicio || (regra.modo!==nova.modo && regra.modo!=='ambos' && nova.modo!=='ambos')) resultado.push(regra);
        else if (regra.modo==='ambos' && nova.modo!=='ambos') resultado.push({...regra,modo:nova.modo==='normal'?'5x2':'normal'});
    }
    return [...resultado,nova].sort((a,b)=>a.inicio.localeCompare(b.inicio));
}

function domingoDeFolga(regra,data) {
    const dias=(Date.parse(data)-Date.parse(regra.dataBase))/86400000;
    return dias>=0 && dias%regra.intervalo===0;
}

function proximasFolgas(regra,data) {
    if (!regra.dataBase || !Number.isSafeInteger(regra.intervalo) || regra.intervalo<=0) return [];
    const base=Date.parse(regra.dataBase), passo=regra.intervalo*86400000;
    const primeiro=base+Math.max(0,Math.ceil((Date.parse(data)-base)/passo))*passo;
    return [0,1,2].map(i=>new Date(primeiro+i*passo)).filter(d=>Number.isFinite(d.getTime())).map(d=>d.toISOString().slice(0,10));
}

function descricaoAgenda(regra,data) {
    if (regra.regime==='fixa') return 'Fixa · '+regra.dias.map(d=>diasCurtos[d]).join(' e ');
    const proxima=proximasFolgas(regra,data)[0];
    return 'Ciclo de '+regra.intervalo+' dias · base '+formatarDataBR(regra.dataBase)+(proxima?' · próxima '+formatarDataBR(proxima):'');
}

function resumoPessoaNoModo(f,modo,data,turma) {
    const ativa=agendaVigente(f,modo,data);
    if (ativa && ativa.regime!=='anterior') return descricaoAgenda(ativa,data);
    if (modo==='5x2') return resumoRegra5x2(f,turma,data);
    return (f.regrasFolga || []).map(r=>r.tipo==='fixa'?'Fixa · '+diasCurtos[Number(r.dia)]:
        'Ciclo · '+diasCurtos[Number(r.dia)]+' a cada '+r.intervalo+' dias · base '+formatarDataBR(r.dataBase)).join(' / ') || 'Sem regra recorrente';
}

async function abrirFichaCiclos(id,data) {
    const pessoa=funcionarios.find(f=>String(f.id)===String(id));
    if (!pessoa) return;
    const dialog=document.getElementById('editorRegraEquipe'), aviso=dialog.querySelector('[role=status]');
    const modo=document.getElementById('agendaModo'), inicio=document.getElementById('agendaInicio');
    const tipo=document.getElementById('agendaTipo'), base=document.getElementById('agendaBase'), semanas=document.getElementById('agendaSemanas');
    const dias=document.getElementById('agendaDias'), previa=document.getElementById('agendaPrevia');
    const salvar=dialog.querySelector('[data-salvar]'), campos=dialog.querySelector('fieldset');
    let versoes=MODO_5X2?versoesTurmas():null;
    dialog.querySelector('h3').textContent=pessoa.nome+' · Folgas e ciclos';
    dias.innerHTML=diasCurtos.map((d,i)=>`<label><input type="checkbox" value="${i}">${d}</label>`).join('');
    modo.value=MODO_5X2?'5x2':'normal'; inicio.value=data;
    aviso.textContent=''; dialog.showModal();
    function turmaNaFicha() {
        const v=ultimaConfiguracaoTurmas(versoes || []);
        return v?.turmas.find(t=>t.membros.includes(String(id)));
    }
    function ler() {
        const r={tipo:'agenda',modo:modo.value,inicio:modo.value==='5x2'?getHojeISO():inicio.value,regime:tipo.value};
        if (!r.inicio) throw new Error('Escolha o início da vigência.');
        if (r.regime==='ciclo') {
            r.dataBase=base.value; r.intervalo=7*semanas.valueAsNumber;
            if (!r.dataBase || new Date(r.dataBase+'T12:00:00Z').getUTCDay()!==0) throw new Error('Escolha um domingo de referência.');
            if (!Number.isSafeInteger(semanas.valueAsNumber) || semanas.valueAsNumber<1 || !Number.isSafeInteger(r.intervalo)) throw new Error('Informe um número inteiro de semanas maior que zero.');
        }
        if (r.regime==='fixa') {
            r.dias=[...dias.querySelectorAll(':checked')].map(c=>Number(c.value));
            if (!r.dias.length) throw new Error('Selecione os dias de folga fixa.');
        }
        return r;
    }
    function atualizar() {
        document.getElementById('agendaCiclo').hidden=tipo.value!=='ciclo';
        dias.hidden=tipo.value!=='fixa';
        try {
            const r=ler(), simulada={...pessoa,agendas:atualizarAgenda(pessoa.agendas || [],r)};
            const resumo=m=>m==='5x2' && !versoes && !agendaVigente(simulada,m,r.inicio)?'Turmas indisponíveis para consulta':resumoPessoaNoModo(simulada,m,r.inicio,turmaNaFicha());
            previa.textContent='Após salvar · Normal: '+resumo('normal')+' | 5×2: '+resumo('5x2');
            if (r.regime==='ciclo') {
                const trabalha=r.intervalo/7-1;
                const frase=trabalha===0?'Folga todo domingo':trabalha===1?'Trabalha um domingo e folga o seguinte':`Trabalha ${trabalha} domingos e folga o seguinte`;
                previa.textContent+=' · '+frase+'. Próximos domingos do ciclo: '+proximasFolgas(r,r.inicio).map(formatarDataBR).join(', ');
            }
            salvar.disabled=false;
        } catch(e) { previa.textContent=e.message; salvar.disabled=true; }
    }
    function carregar() {
        inicio.closest('label').hidden=modo.value==='5x2';
        const escopo=modo.value==='ambos'?(MODO_5X2?'5x2':'normal'):modo.value;
        const ativa=agendaVigente(pessoa,escopo,inicio.value), turma=turmaNaFicha();
        const fixas=escopo==='5x2' && turma?diasFixosDaTurma(pessoa,turma):diasFixosCadastro(pessoa);
        const ciclo=pessoa.regrasFolga.find(r=>r.tipo==='ciclo' && String(r.dia)==='0');
        tipo.value=ativa?.regime || (fixas.length && (escopo==='5x2' || !ciclo)?'fixa':'ciclo');
        base.value=ativa?.dataBase || (escopo==='5x2'?referenciaDomingo5x2(pessoa,turma):ciclo?.dataBase) || '';
        semanas.value=ativa?.intervalo?ativa.intervalo/7:escopo==='5x2'?semanasCiclo5x2(turma,id):(ciclo?.intervalo || 21)/7;
        for (const c of dias.querySelectorAll('input')) c.checked=(ativa?.dias || fixas).includes(Number(c.value));
        const atual5=(versoes || agendaVigente(pessoa,'5x2',inicio.value))?resumoPessoaNoModo(pessoa,'5x2',inicio.value,turma):'Turmas indisponíveis para consulta';
        const textoEscopo={ambos:'Normal e 5×2',normal:'Somente normal','5x2':'Somente 5×2'};
        dialog.querySelector('#resumoModos').textContent='Normal na data consultada: '+resumoPessoaNoModo(pessoa,'normal',inicio.value,turma)+' | 5×2: '+atual5+(ativa?' · Regra gravada: '+textoEscopo[ativa.modo]:'');

        atualizar();
    }
    modo.onchange=inicio.onchange=carregar;
    tipo.onchange=base.oninput=semanas.oninput=dias.onchange=atualizar;
    salvar.onclick=async()=>{
        campos.disabled=true; dialog.oncancel=e=>e.preventDefault();
        try {
            const nova=ler();
            const obter=async()=>{
                const linhas=await requestJSON(N8N_GET_FUNC);
                const lista=Array.isArray(linhas)?linhas:linhas?.data || [linhas];
                const row=lista.find(f=>String(f.id)===String(id));
                if (!row) throw new Error('Colaborador ausente no cadastro. Atualize a lista.');
                return row;
            };
            const row=await obter();
            if (!mesmosDados(row.folga_fixa,pessoa.folgaFixaAntiga)) throw new Error('As regras mudaram em outro aparelho. Reabra a ficha após atualizar o cadastro.');
            const regras=[...pessoa.regrasFolga,...atualizarAgenda(pessoa.agendas || [],nova)];
            const payload={...row,folga_fixa:JSON.stringify(regras)};
            for (const key of ['folgas_extras','json_excecoes']) if (Array.isArray(payload[key])) payload[key]=JSON.stringify(payload[key]);
            const response=await fetchAPI(N8N_POST_FUNC,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
            if (!response.ok || !mesmosDados(parseJSONField((await obter()).folga_fixa,[]),regras)) throw new Error('Gravação não confirmada. Confira o cadastro antes de tentar novamente.');
            await carregarFuncionariosNuvem(); dialog.close();
            if (MODO_5X2 && document.getElementById('dataConferenciaTurmas').value) conferirFolgasTurmas();
        } catch(e) { aviso.textContent=e.message; }
        finally { campos.disabled=false; dialog.oncancel=null; }
    };
    carregar();
    if (!MODO_5X2) {
        campos.disabled=true;
        try {
            const res=await requestJSON(N8N_GET_CONFIG.replace('/webhook/','/webhook/5x2-'));
            versoes=parseJSONField((Array.isArray(res)?res[0]:res)?.cfg_alertas,{})?.turmas5x2 || [];
        } catch { aviso.textContent='Não foi possível consultar as turmas 5×2.'; }
        finally { campos.disabled=false; carregar(); }
    }
}
