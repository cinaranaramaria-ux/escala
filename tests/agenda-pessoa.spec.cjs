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
        await ctx.route('**/*',async route=>{
            const url=new URL(route.request().url());
            if(url.host==='escala.test'){
                const f=url.pathname.slice(1)||'index.html';
                return route.fulfill({contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':'text/html; charset=utf-8',body:fs.readFileSync(path.join(root,f))});
            }
            const ep=url.pathname.split('/').pop().replace(/^5x2-/,'');
            if(ep==='salvar-funcionario') row=route.request().postDataJSON();
            const body=ep==='buscar-funcionarios'?[row]:ep==='buscar-configuracoes'?[cfg]:ep==='buscar-rascunho'?{status:'vazio'}:ep==='buscar-escala'?[]:{status:'ok'};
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
        await salvar('ambos','2026-12-20','2026-12-20','2');
        await abrir('normal');
        assert.deepEqual(await folgas(['2026-12-06','2026-12-20','2026-12-27','2027-01-03']),[true,true,false,true]);
        await salvar('5x2','2026-12-20','2026-12-27','3');
        assert.deepEqual(await folgas(['2026-12-20','2026-12-27','2027-01-03']),[true,false,true]);
        await abrir('5x2');
        assert.deepEqual(await folgas(['2026-12-13','2026-12-20','2026-12-27','2026-12-30','2027-01-01']),[true,false,true,true,false]);
        await p.evaluate(()=>{openTab('previsao');document.getElementById('mes_previsao').value='2026-12';return renderizarCalendario()});
        await p.locator('#painelEquipe summary').click();
        const painel=p.locator('#listaEquipe');
        const editar=painel.getByRole('button',{name:'Editar regra'});
        const corrigir=painel.getByRole('button',{name:'Corrigir vigência',includeHidden:true});
        await editar.waitFor();
        assert.equal(await editar.getAttribute('data-vigente'),'2026-12-20');
        assert.equal(await corrigir.getAttribute('data-vigente'),'2026-12-01');
        assert.equal(await corrigir.isVisible(),false);
        await editar.click();
        assert.equal(await p.locator('#agendaInicio').inputValue(),'2026-12-20');
        await p.locator('#editorRegraEquipe').getByText('Cancelar').click();
        await painel.getByText('Ver histórico',{exact:true}).click();
        await corrigir.click();
        assert.equal(await p.locator('#agendaInicio').inputValue(),'2026-12-01');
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
        assert.deepEqual(erros,[]);
        console.log('OK: legado, modo compartilhado, separação por modo, vigência, domingo casado e ficha no calendário móvel.');
    }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});
