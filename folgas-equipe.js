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
    if (MODO_5X2) campo.onchange=desenharFolgasEquipe;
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
        const nomes=salva?publicadas.get(data):nomesFolgaConfigurada(data,equipe);
        for (const nome of nomes) incluir(nome).dias.push({data,salva,dia});
    }
    const linhas=[...pessoas.values()].sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));
    function identificacao(p) {
        const nome=escapeHTML(p.nome);
        if (!MODO_5X2) return `<strong>${nome}</strong>`;
        const f=funcionarios.find(item=>normalizeStr(item.nome)===normalizeStr(p.nome));
        const turma=f && turmaColaborador(f,campo.value);
        const regra=f?resumoRegra5x2(f,turma):'Sem cadastro ativo';
        return `<div class="resumo-regra"><strong>${nome}</strong><small>${escapeHTML(regra)}</small>${turma?`<button type="button" data-regra="${escapeHTML(f.id)}">Editar regra</button>`:''}</div>`;
    }
    lista.innerHTML=linhas.map(p=>`<div class="linha-equipe" data-nome="${escapeHTML(normalizeStr(p.nome))}">${identificacao(p)}<div>${p.dias.map(({data,salva,dia})=>{
        const tipo=salva?'publicada':'prevista';
        const semana=['dom','seg','ter','qua','qui','sex','sáb'][new Date(data+'T12:00:00').getDay()];
        return `<button type="button" class="dia-equipe ${tipo}" data-dia="${data}" aria-label="Ajustar folgas de ${formatarDataBR(data)}, folga ${tipo} de ${escapeHTML(p.nome)}">${dia} <small>${semana}</small></button>`;
    }).join('') || '<small>Sem folgas no mês</small>'}</div></div>`).join('') + '<p class="equipe-vazia" hidden>Nenhum colaborador encontrado.</p>';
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
    if (MODO_5X2 && editar) return abrirRegraDoCalendario(editar.dataset.regra,document.getElementById('diaEquipe').value);
    if (!botao) return;
    if (!MODO_5X2) return editarFolgasDia(botao.dataset.dia,botao);
    const data=botao.dataset.dia;
    const linha=botao.closest('.linha-equipe');
    const f=funcionarios.find(item=>normalizeStr(item.nome)===linha.dataset.nome);
    const turma=f && turmaColaborador(f,data);
    const dialog=document.getElementById('detalheFolga5x2');
    const publicada=botao.classList.contains('publicada');
    const motivo=f && (getObjFolgaExtra(f,data) || getObjRegraFolgaCombinada(f,data));
    dialog.querySelector('h3').textContent=linha.querySelector('strong').textContent+' · '+formatarDataBR(data);
    dialog.querySelector('p').textContent=publicada?'Folga publicada na escala do dia.':'Folga prevista · '+(motivo?.desc || 'Regra individual');
    dialog.querySelector('small').textContent=f?'Regra vigente · '+resumoRegra5x2(f,turma):'Sem cadastro ativo';
    const regra=dialog.querySelector('[data-alterar]');
    regra.hidden=!turma;
    regra.onclick=()=>{dialog.close();abrirRegraDoCalendario(f.id,data);};
    dialog.querySelector('[data-ajustar]').onclick=()=>{dialog.close();editarFolgasDia(data,botao);};
    dialog.showModal();
});
