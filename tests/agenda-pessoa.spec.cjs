const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');

async function main(){
    const browser=await chromium.launch({channel:'chrome'});
    try {
        const ctx=await browser.newContext({viewport:{width:390,height:844}});
        const cfg={cfg_turnos:[{id:'t_06',nome:'Turno',ent:'06:00',int:'',sai:'15:00'}],cfg_tabelas_extras:[],cfg_alertas:{turmas5x2:[
            {inicio:'2026-12-01',turmas:[{id:'b',nome:'B',membros:['a'],dias:[3,5],diaMantido:3,referencias:{a:'2026-12-13'}}]}]}};
        const primeira=cfg.cfg_alertas.turmas5x2[0];
        cfg.cfg_alertas.turmas5x2.push({...primeira,inicio:'2026-12-04'}, {...primeira,inicio:'2026-12-08'});
        let row={id:'a',nome:'Pessoa',folga_fixa:JSON.stringify([{tipo:'ciclo',dia:'0',intervalo:21,dataBase:'2026-12-06'}])};
        const escalas=new Map();
        const removidas=[];
        const rascunhos=new Map();
        await ctx.route('**/*',async route=>{
            const url=new URL(route.request().url());
            if(url.host==='escala.test'){
                const f=url.pathname.slice(1)||'index.html';
                return route.fulfill({contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':'text/html; charset=utf-8',body:fs.readFileSync(path.join(root,f))});
            }
            const ep=url.pathname.split('/').pop().replace(/^5x2-/,'');
            if(ep==='salvar-funcionario') row=route.request().postDataJSON();
            if(ep==='salvar-configuracoes') Object.assign(cfg,route.request().postDataJSON());
            if(ep==='gerar-escala'){
                const payload=route.request().postDataJSON(), anterior=escalas.get(payload.data_escala);
                assert.equal(payload.expected_updated_at,anterior.ultima_atualizacao);
                const saved={...anterior,...payload,ultima_atualizacao:'2026-12-08T10:01:00Z'};
                escalas.set(payload.data_escala,saved);
                removidas.push(payload);
                return route.fulfill({json:{status:'sucesso',saved}});
            }
            if(ep==='buscar-escala'){
                const data=url.searchParams.get('data'), mes=url.searchParams.get('mes');
                const rows=[...escalas.values()].filter(e=>data?e.data_escala===data:e.data_escala.startsWith(mes || ''));
                return route.fulfill({json:rows});
            }
            const body=ep==='buscar-funcionarios'?[row]:ep==='buscar-configuracoes'?[cfg]:ep==='buscar-rascunho'?(rascunhos.get(url.searchParams.get('data')) || {status:'vazio'}):ep==='buscar-escala'?[]:{status:'ok'};
            return route.fulfill({json:body});
        });
        const p=await ctx.newPage(),erros=[];
        p.on('pageerror',e=>erros.push(e.message));
        p.on('dialog',d=>d.accept());
        async function abrir(modo){
            await p.goto('https://escala.test/?modo='+modo);
            await p.waitForFunction(()=>!estadoEscala.inicializando);
        }
        const folgas=(datas)=>p.evaluate(datas=>datas.map(d=>!!getObjRegraFolgaCombinada(funcionarios[0],d)),datas);
        async function salvar(escopo,inicio,base,semanas){
            await p.evaluate(data=>{openTab('funcionarios');abrirFichaCiclos('a',data);},inicio);
            const dlg=p.locator('#editorRegraEquipe');
            await dlg.locator('#agendaModo').selectOption(escopo);
            await dlg.locator('#agendaTipo').selectOption('ciclo');
            await dlg.locator('#agendaBase').fill(base);
            await dlg.locator('#agendaSemanas').fill(semanas);
            await dlg.locator('[data-salvar]').click();
            await dlg.waitFor({state:'hidden',timeout:5000});
        }
        await abrir('5x2');
        assert.deepEqual(await folgas(['2026-12-06','2026-12-13','2026-12-16','2026-12-18']),[false,true,true,false]);
        assert.equal(await p.evaluate(()=>turmaColaborador(funcionarios[0],'2026-11-01').nome),'B');
        await salvar('ambos','2026-12-20','2026-12-20','2');
        await abrir('normal');
        assert.deepEqual(await folgas(['2026-12-06','2026-12-20','2026-12-27','2027-01-03']),[true,true,false,true]);
        await salvar('5x2','2026-12-20','2026-12-27','3');
        assert.deepEqual(await folgas(['2026-12-20','2026-12-27','2027-01-03']),[true,false,true]);
        await abrir('5x2');
        assert.deepEqual(await folgas(['2026-12-13','2026-12-20','2026-12-27','2026-12-30','2027-01-01']),[false,false,true,true,false]);
        await p.evaluate(()=>{openTab('previsao');document.getElementById('mes_previsao').value='2026-12';return renderizarCalendario()});
        await p.locator('#painelEquipe summary').click();
        const painel=p.locator('#listaEquipe');
        const domingo=painel.locator('[data-dia="2026-12-27"]');
        const quarta=painel.locator('[data-dia="2026-12-30"]');
        await domingo.waitFor();
        assert.equal(await domingo.evaluate(el=>el.classList.contains('domingo')),true);
        assert.equal(await quarta.evaluate(el=>el.classList.contains('domingo')),false);
        assert.match(await domingo.innerText(),/Ciclo.*Prevista/s);
        await painel.getByRole('button',{name:'Folgas e ciclos'}).click();
        assert.equal(await p.locator('#agendaInicio').isVisible(),false);
        assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await p.locator('#editorRegraEquipe').getByText('Cancelar').click();
        await p.evaluate(()=>abrirFichaCiclos('a','2027-01-04'));
        const ficha=p.locator('#editorRegraEquipe');
        await ficha.locator('#agendaTipo').selectOption('fixa');
        await ficha.locator('#agendaDias input[value="0"]').check();
        await ficha.locator('#agendaDias input[value="1"]').check();
        await ficha.locator('[data-salvar]').click();
        await ficha.waitFor({state:'hidden'});
        assert.deepEqual(await folgas(['2027-01-04','2027-01-06','2027-01-10','2027-01-11']),[true,false,true,true]);
        const mensal=await p.evaluate(()=>montarEscalaDoPadrao('2027-01-11',copiarPadraoAtual(),funcionarios).folgas);
        assert.equal(mensal,'Pessoa');
        await abrir('normal');
        assert.deepEqual(await folgas(['2027-01-04','2027-01-10','2027-01-17']),[false,false,true]);
        const duranteFerias=await p.evaluate(async()=>{
            const pessoa=funcionarios[0];
            pessoa.feriasIni='2027-01-04'; pessoa.feriasFim='2027-01-06';
            document.getElementById('data_escala').value='2027-01-06';
            document.getElementById('turno_t_06').value='';
            openTab('cadastrar');
            atualizarOpcoesDropdown();
            openMultiSelectModal('turno_t_06','Turno');
            const bloqueado=document.querySelector('#modalCheckboxesList input[value="Pessoa"]').disabled;
            const modoPadrao=document.getElementById('editarPadraoAlocacao');
            const busca=document.getElementById('modalMultiSelectBusca');
            busca.value='Pessoa';
            filtrarModalCheckboxes();
            document.querySelector('#edicaoPadraoSelecao input').click();
            const opcao=document.querySelector('#modalCheckboxesList input[value="Pessoa"]');
            const disponivelNoPadrao=modoPadrao.checked && busca.value==='Pessoa' && !opcao.disabled && opcao.closest('label').textContent.includes('Em férias');
            opcao.checked=true;
            confirmMultiSelect();
            await salvarPadraoFormulario();
            modoPadrao.click();
            await salvarEscalaConfiavel();
            const padrao=copiarPadraoAtual();
            return {
                bloqueado,disponivelNoPadrao,
                aviso:document.getElementById('alertaFeriasEscala').textContent,
                erro:document.getElementById('statusSalvamento').textContent,
                durante:montarEscalaDoPadrao('2027-01-06',padrao,funcionarios).turnos.t_06,
                depois:montarEscalaDoPadrao('2027-01-07',padrao,funcionarios).turnos.t_06
            };
        });
        assert.equal(duranteFerias.bloqueado,true);
        assert.equal(duranteFerias.disponivelNoPadrao,true);
        assert.equal(cfg.cfg_turnos[0].defaultPessoas,'Pessoa');
        assert.match(duranteFerias.aviso,/Pessoa.*Em férias/);
        assert.match(duranteFerias.erro,/Pessoa.*Em férias/);
        assert.equal(duranteFerias.durante,'');
        assert.equal(duranteFerias.depois,'Pessoa');
        const licenca=await p.evaluate(async()=>{
            const pessoa=funcionarios[0];
            pessoa.feriasIni=pessoa.feriasFim='';
            pessoa.ausencias=[{ini:'2027-01-06',fim:'2027-01-06',motivo:'Licença'}];
            removeTag('turno_t_06',pessoa.nome);
            addFiscalUI();
            const fiscal=document.querySelector('#containerFiscais .fiscal-nome');
            const bloqueado=fiscal.querySelector('option[value="Pessoa"]').disabled;
            document.querySelector('#containerFiscais').previousElementSibling.querySelector('input').click();
            const opcao=fiscal.querySelector('option[value="Pessoa"]');
            const permitido=!opcao.disabled && opcao.textContent.includes('Licença ou ausência');
            fiscal.value=pessoa.nome;
            fiscal.dispatchEvent(new Event('change',{bubbles:true}));
            await salvarPadraoFormulario();
            await salvarEscalaConfiavel();
            return {bloqueado,permitido,erro:document.getElementById('statusSalvamento').textContent};
        });
        assert.equal(licenca.bloqueado,true);
        assert.equal(licenca.permitido,true);
        assert.equal(cfg.cfg_fiscais_padrao[0].nome,'Pessoa');
        assert.match(licenca.erro,/Pessoa.*Licença ou ausência/);
        cfg.cfg_fiscais_padrao=[];
        escalas.set('2026-12-21',{
            data_escala:'2026-12-21', ultima_atualizacao:'2026-12-08T10:00:00Z', folgas:'Pessoa,Outro nome',
            json_turnos:{t_06:'Equipe'}, json_layout:{turnos:[{id:'t_06'}],tabelas:[]},
            fiscais:'Fiscal|08:00||17:00|manha', observacoes:'#000000|Texto da escala'
        });
        await abrir('5x2');
        await p.evaluate(()=>{openTab('previsao');document.getElementById('mes_previsao').value='2026-12';return renderizarCalendario();});
        await p.locator('#painelEquipe summary').click();
        await p.getByRole('button',{name:'Revisar folgas só publicadas'}).click();
        const revisao=p.locator('#revisaoFolgasPublicadas');
        await revisao.getByLabel('21/12/2026 · Pessoa',{exact:true}).check();
        await revisao.getByRole('button',{name:'Remover selecionadas'}).click();
        await p.waitForFunction(()=>document.querySelector('#revisaoFolgasPublicadas [role=status]').textContent.includes('1 folga(s) removida(s)'));
        assert.equal(removidas.length,1);
        assert.equal(removidas[0].folgas,'Outro nome');
        assert.deepEqual(removidas[0].json_turnos,{t_06:'Equipe'});
        assert.equal(removidas[0].observacoes,'#000000|Texto da escala');
        await revisao.getByRole('button',{name:'Fechar',exact:true}).click();
        rascunhos.set('2026-12-21',{status:'ok',payload:{
            data_escala:'2026-12-21',turnos:{t_06:'Equipe'},
            folgas:'Outro nome,Folga do rascunho',observacoes:'Ajuste manual em andamento',
            json_layout:{turnos:cfg.cfg_turnos,tabelas:[]}
        }});
        await p.getByRole('button',{name:'Revisar folgas só publicadas'}).click();
        await revisao.getByLabel('21/12/2026 · Outro nome',{exact:true}).check();
        await revisao.getByRole('button',{name:'Remover selecionadas'}).click();
        await p.waitForFunction(()=>document.querySelector('#revisaoFolgasPublicadas [role=status]').textContent.includes('Rascunhos preservados'));
        assert(await revisao.isVisible());
        assert(await p.locator('#previsao').isVisible());
        assert.equal(removidas.length,2);
        assert.equal(escalas.get('2026-12-21').folgas,'');
        assert.equal(rascunhos.get('2026-12-21').payload.folgas,'Outro nome,Folga do rascunho');
        assert.equal(rascunhos.get('2026-12-21').payload.observacoes,'Ajuste manual em andamento');
        const regraPropria=await p.evaluate(()=>{
            const tabela={id:'tbl_jovem',titulo:'Jovem aprendiz',regraEscala:'propria',colunas:['NOME'],defaultRows:[]};
            tabelasExtrasConfig=[tabela];
            alertasConfig.turmas5x2=[{inicio:"2026-12-01",turmas:[{membros:["a"]}]}];
            const data='2026-12-06';
            const anterior={data_escala:data,folgas:'Aprendiz',json_layout:{tabelas:[{...tabela,defaultRows:[{NOME:'Aprendiz'}]}]}};
            const campo=document.getElementById('folgas');
            campo.value='Aprendiz';
            const layout={tabelas:[structuredClone(tabela)]};
            validarMembros5x2(data,['Aprendiz'],anterior,layout);
            if (layout.tabelas[0].defaultRows[0].NOME!=='Aprendiz' || tabela.defaultRows.length) return false;
            campo.value='';
            try { validarMembros5x2(data,['Aprendiz'],anterior); return false; }
            catch(e) { return e.message.includes('Sem turma'); }
        });
        assert.equal(regraPropria,true);
        const fiscalSemTurma=await p.evaluate(()=>{
            const pessoa=funcionarios[0];
            pessoa.agendas=[{tipo:'agenda',modo:'5x2',regime:'fixa',inicio:'2026-12-01',dias:[0,1]}];
            fiscaisPadraoConfig=[{nome:pessoa.nome,ent:'06:00',int:'11:00/13:00',sai:'17:00'}];
            turnosConfig[0].defaultPessoas=pessoa.nome;
            alertasConfig.turmas5x2=[{inicio:'2026-12-01',turmas:[{membros:['outro']}]}];
            const fiscais=fiscaisPadraoConfig;
            fiscaisPadraoConfig=[];
            verificarFaltosos([]);
            const aviso=document.getElementById('alertaFaltando').textContent;
            fiscaisPadraoConfig=fiscais;
            verificarFaltosos([]);
            const corrigido=document.getElementById('alertaFaltando').style.display==='none';
            const padrao=copiarPadraoAtual();
            const domingo=montarEscalaDoPadrao('2026-12-27',padrao,funcionarios);
            const terca=montarEscalaDoPadrao('2026-12-29',padrao,funcionarios);
            document.getElementById('folgas').value=pessoa.nome;
            validarMembros5x2('2026-12-27',[pessoa.nome]);
            return {folga:domingo.folgas,trabalha:terca.fiscais[0]?.nome,turno:terca.turnos.t_06,aviso,corrigido};
        });
        assert.equal(fiscalSemTurma.folga,'Pessoa');
        assert.equal(fiscalSemTurma.trabalha,'Pessoa');
        assert.equal(fiscalSemTurma.turno,'');
        assert.match(fiscalSemTurma.aviso,/Folgas fixas 5×2 sem vínculo de escala.*Pessoa/);
        assert.equal(fiscalSemTurma.corrigido,true);
        assert.deepEqual(erros,[]);
        console.log('OK: legado, modo compartilhado, separação por modo, vigência, domingo casado e ficha no calendário móvel.');
    }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});
