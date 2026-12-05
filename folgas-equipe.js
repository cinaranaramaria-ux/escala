let pedidoCalendario=0, resumoEquipe=null, folgasSemPrevisao=[];

function desenharFolgasEquipe() {
    if (!document.getElementById('painelEquipe').open) return;
    const lista=document.getElementById('listaEquipe');
    const revisar=document.getElementById('revisarFolgasPublicadas');
    revisar.hidden=true;
    folgasSemPrevisao=[];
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
    for (let dia=1;dia<=dias;dia++) {
        const data=mes+'-'+String(dia).padStart(2,'0');
        const salva=publicadas.has(data);
        const equipe=funcionarios.filter(f=>!isDesativado(f,data) && (pertenceAoModo(f,data) || (MODO_5X2 && aprendizConfigurado(f))));
        equipe.forEach(f=>incluir(f.nome));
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
        for (const nome of salvos.values()) {
            incluir(nome).dias.push({data,dia,salva:true,motivo:'Só publicada',estado:'Sem regra atual'});
            folgasSemPrevisao.push({data,nome});
        }

    }
    const linhas=[...pessoas.values()].sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
    function identificacao(p) {
        const nome=escapeHTML(p.nome);

        const f=funcionarios.find(item=>normalizeStr(item.nome)===normalizeStr(p.nome));
        const dataPadrao=campo.value;
        const turma=MODO_5X2 && f ? turmaColaborador(f) : null;
        const descricao=f?resumoPessoaNoModo(f,MODO_5X2?'5x2':'normal',dataPadrao,turma):'Sem cadastro ativo';
        return `<div class="resumo-regra"><strong>${nome}</strong><small>${escapeHTML(descricao)}</small>${f?`<button type="button" data-regra="${escapeHTML(f.id)}" data-vigente="${dataPadrao}">Folgas e ciclos</button>`:''}</div>`;
    }
    lista.innerHTML=linhas.map(p=>`<div class="linha-equipe" data-nome="${escapeHTML(normalizeStr(p.nome))}">${identificacao(p)}<div>${p.dias.map(({data,salva,dia,motivo,estado})=>{
        const tipo=salva?'publicada':'prevista';
        const semana=['dom','seg','ter','qua','qui','sex','sáb'][new Date(data+'T12:00:00').getDay()];
        const destaque=semana==='dom'?' domingo':'';
        return `<button type="button" class="dia-equipe ${tipo}${destaque}" data-dia="${data}" data-resumo="${escapeHTML(estado+' · '+motivo)}"><b>${dia} ${semana}</b><small>${escapeHTML(motivo)}</small><small>${escapeHTML(estado)}</small></button>`;
    }).join('') || '<small>Sem folgas no mês</small>'}</div></div>`).join('') + '<p class="equipe-vazia" hidden>Nenhum colaborador encontrado.</p>';
    revisar.hidden=!folgasSemPrevisao.length;
    filtrarFolgasEquipe();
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
async function editarFolgasDia(data,botao,retirar) {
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
        if (retirar) {
            const campoFolgas=document.getElementById('folgas');
            const atuais=nomesUnicos(campoFolgas.value);
            const restantes=atuais.filter(nome=>!retirar.has(normalizeStr(nome)));
            if (restantes.length!==atuais.length) {
                campoFolgas.value=restantes.join(',');
                atualizarTagsVisuais('folgas');
                sincronizarObservacoesFolgaFeriado();
                atualizarOpcoesDropdown();
                salvarRascunhoFormularioDebounced();
            }
        }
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

function revisarFolgasSemPrevisao() {
    const consulta=resumoEquipe;
    const casos=folgasSemPrevisao;
    if (!consulta?.consultaCompleta || !casos.length) return;
    const dialog=document.getElementById('revisaoFolgasPublicadas');
    const lista=dialog.querySelector('[data-casos]');
    const status=dialog.querySelector('[role=status]');
    const campos=dialog.querySelector('fieldset');
    const remover=dialog.querySelector('[data-remover]');
    status.textContent='';
    lista.innerHTML=casos.map(({data,nome},i)=>`<label class="checkbox-item"><input type="checkbox" value="${i}"> ${formatarDataBR(data)} · ${escapeHTML(nome)}</label>`).join('');
    remover.onclick=async()=>{
        const porData=new Map();
        for (const campo of lista.querySelectorAll('input:checked')) {
            const caso=casos[Number(campo.value)];
            if (!porData.has(caso.data)) porData.set(caso.data,new Set());
            porData.get(caso.data).add(normalizeStr(caso.nome));
        }
        if (!porData.size) { status.textContent='Marque pelo menos uma folga.'; return; }
        campos.disabled=true;
        dialog.oncancel=e=>e.preventDefault();
        const falhas=[];
        const ajustes=[];
        const rascunhosPreservados=[];
        let removidas=0;
        try {
            await Promise.all([carregarConfiguracoes(),carregarFuncionariosNuvem(false)]);
            if (!estadoEscala.configCarregada || !estadoEscala.funcionariosCarregados) throw new Error('Não foi possível conferir as regras atuais.');
            for (const [data,nomes] of porData) {
                status.textContent='Conferindo '+formatarDataBR(data)+'…';
                try {
                    const anterior=consulta.escalas.find(e=>String(e.data_escala).slice(0,10)===data);
                    const resultado=await retirarFolgasDaEscala(data,nomes,anterior);
                    removidas+=resultado.removidas;
                    if (resultado.temRascunho) rascunhosPreservados.push(formatarDataBR(data));
                } catch(e) {
                    falhas.push(formatarDataBR(data)+' · '+e.message);
                    if (e.ajustarDia) ajustes.push({data,nomes});
                }
            }
        } catch(e) { falhas.push(e.message); }
        finally {
            await renderizarCalendario();
            lista.replaceChildren();
            lista.hidden=!ajustes.length;
            for (const {data,nomes} of ajustes) {
                const botao=document.createElement('button');
                botao.type='button'; botao.className='btn-action';
                botao.textContent='Abrir '+formatarDataBR(data)+' e retirar folga selecionada';
                botao.onclick=()=>{
                    dialog.close();
                    editarFolgasDia(data,botao,nomes);
                };
                lista.append(botao);
            }
            remover.hidden=true;
            const avisoRascunho=rascunhosPreservados.length
                ? ' Rascunhos preservados em '+rascunhosPreservados.join(', ')+'. Antes de publicá-los, revise as folgas para não repor as que foram removidas.'
                : '';
            status.textContent=removidas+' folga(s) removida(s) das escalas publicadas.'+avisoRascunho+(falhas.length?' '+falhas.join(' | '):'');
            campos.disabled=false;
            dialog.oncancel=null;
        }
    };
    lista.hidden=false;
    remover.hidden=false;
    dialog.showModal();
}

async function retirarFolgasDaEscala(data,nomes,anterior) {
    const temRascunhoLocal=!!lerLocal('escala_rascunho_'+data) || (estadoEscala.pendente && estadoEscala.dataFormulario===data);
    const [atual,rascunho]=await Promise.all([consultarEscala(data),requestJSON(N8N_GET_DRAFT+'?data='+encodeURIComponent(data))]);
    if (!rascunho?.payload && rascunho?.status!=='vazio') throw new Error('Não foi possível consultar o rascunho.');
    const temRascunho=temRascunhoLocal || !!rascunho?.payload;
    if (!atual?.ultima_atualizacao || !mesmaVersao(atual.ultima_atualizacao,anterior?.ultima_atualizacao)) throw new Error('A escala mudou. Confira novamente.');
    const previstas=new Set(nomesFolgaConfigurada(data).map(normalizeStr));
    if ([...nomes].some(nome=>previstas.has(nome))) throw new Error('Uma folga selecionada passou a ser prevista. Revise novamente.');
    const turnos=parseJSONField(atual.json_turnos,null), layout=parseJSONField(atual.json_layout,null);
    if (!turnos || !layout) throw Object.assign(new Error('Escala antiga. Continue pelo ajuste do dia.'),{ajustarDia:true});
    validarLayout(layout);
    const folgas=String(atual.folgas || '').split(',').filter(nome=>nome.trim());
    const restantes=folgas.filter(nome=>!nomes.has(normalizeStr(nome)));
    if (restantes.length===folgas.length) throw new Error('Nenhuma folga selecionada consta na escala atual.');
    const payload={
        data_escala:data, folgas:restantes.join(','), json_turnos:turnos,json_layout:layout,
        fiscais:atual.fiscais || '', observacoes:atual.observacoes || '',
        json_excecoes_horario:JSON.stringify(parseJSONField(atual.json_excecoes_horario,[])),
        json_tabelas_extras:JSON.stringify(parseJSONField(atual.json_tabelas_extras,{})),
        expected_updated_at:atual.ultima_atualizacao,save_request_id:crypto.randomUUID()
    };
    let erroEnvio;
    try {
        const resposta=await requestJSON(N8N_WEBHOOK_URL,{method:'POST',body:JSON.stringify(payload)});
        if (resposta?.status!=='sucesso') erroEnvio=Error('A alteração não foi aceita. Atualize a consulta.');
    } catch(e) { erroEnvio=e; }
    const salvo=await consultarEscala(data);
    if (!conferirPayload(salvo,payload)) throw erroEnvio || Error('A remoção não foi confirmada. Atualize a consulta.');
    return {removidas:folgas.length-restantes.length,temRascunho};
}
