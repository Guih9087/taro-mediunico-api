import { el, vazio, selo, etiquetas } from './ui.mjs';
import { bloco, grade, nota, momento, valor, media, opcoes, botao, detalhe, paginar } from './ficha-componentes.mjs';

const papeis = { CLIENTE: 'Como cliente', TAROLOGO: 'Como tarólogo' };
const operacoes = { CREDITO_DEMO: 'Crédito de demonstração', CREDITO_PAGAMENTO: 'Crédito de pagamento',
    DEBITO_CONSULTA: 'Débito de consulta', ESTORNO_CONSULTA: 'Estorno de consulta' };
const tempo = ms => ms == null ? 'Sem registro' : Math.floor(ms / 60000) + ' min ' + Math.floor(ms % 60000 / 1000) + ' s';
const vazioFiltro = () => vazio('Nenhum registro', 'Não há resultados para os filtros selecionados.');
const participante = d => [d.participante, '#' + d.participanteId].filter(Boolean).join(' · ');
function filtros({ resumo }, tipo) {
    const form = el('form', { class: 'ficha-filtros' });
    if (tipo !== 'financeiro') {
        const disponiveis = {};
        if (resumo.cliente) disponiveis.CLIENTE = tipo === 'avaliacoes' ? 'Feitas como cliente' : papeis.CLIENTE;
        if (resumo.profissional) disponiveis.TAROLOGO = tipo === 'avaliacoes' ? 'Recebidas como profissional' : papeis.TAROLOGO;
        form.append(opcoes('papel', 'Papel na consulta', disponiveis));
    }
    if (tipo === 'avaliacoes') return form;
    if (tipo === 'consultas') {
        form.append(opcoes('status','Situação', { '': 'Todas', AGENDADO: 'Agendada', FINALIZADO: 'Finalizada',
            CANCELADO: 'Cancelada', EM_ANDAMENTO: 'Em atendimento' }),
        opcoes('ordem','Ordem', { desc: 'Mais recentes', asc: 'Mais antigas' }));
    } else form.append(opcoes('tipo', 'Operação', { '': 'Todas', ...operacoes }));
    for (const [name, rotulo] of [['inicio','De'],['fim','Até']]) {
        form.append(el('label', { class: 'ficha-campo' }, rotulo, el('input', { type: 'date', name, max: '9999-12-30', min: '1000-01-02' })));
    }
    form.append(el('button', { type: 'submit', class: 'button button-small' }, 'Filtrar'),
        botao('Limpar', () => { form.reset(); form.requestSubmit(); }));
    return form;
}
function abrir(ctx, c) {
    detalhe(ctx, 'Consulta #' + c.id, sub => {
        const form = el('form', { hidden: true }, el('input', { type: 'hidden', name: 'papel', value: c.papel }));
        sub.area.append(paginar(sub, 'consultas/' + c.id, d => [
            bloco(papeis[d.papel], grade([['Data', momento(d.dataHora)], ['Participante', participante(d)],
                ['Situação', selo(d.status)], ['Duração prevista', d.duracaoMinutos + ' min'], ['Tempo faturável', tempo(d.tempoMs)],
                ['Início', momento(d.iniciadoEm)], ['Encerramento', momento(d.encerradoEm)], ['Motivo', d.motivo?.replaceAll('_',' ')],
                ['Tarifa por minuto', valor(d.tarifaCentavos)], ['Previsto', valor(d.previstoCentavos)], ['Débito', valor(d.debitoCentavos)],
                ['Cobrado', valor(d.cobradoCentavos)], ['Estorno', valor(d.estornoCentavos)], ['Liquidação', d.liquidacao]])),
            bloco('Baralhos e métodos', d.tiragens.length ? d.tiragens.map(t =>
                el('p', {}, t.baralho + ' · ' + t.metodo + ' · ' + momento(t.data))) : nota('Nenhuma tiragem registrada.'))
        ], form));
    });
}
export function consultas(ctx) {
    return paginar(ctx, 'consultas', (r, sub) => [
        bloco(papeis[r.papel], grade([['Consultas', r.total], ...Object.entries(r.porSituacao).map(([s,n]) => [etiquetas[s], n]),
            ['Tempo faturável', tempo(r.tempoMs)], ['Cobrado', valor(r.cobradoCentavos)], ['Estornos', valor(r.estornoCentavos)],
            ['Média cobrada', valor(r.mediaCentavos)]]), nota('A média considera as cobranças finais registradas, incluindo valores zerados após estorno.')),
        r.dados.length ? r.dados.map(c => el('article', { class: 'ficha-linha' },
            el('div', {}, el('strong', {}, '#' + c.id + ' · ' + momento(c.dataHora)),
                nota((c.papel === 'CLIENTE' ? 'Tarólogo' : 'Cliente') + ' · ' + participante(c) + ' · ' + c.duracaoMinutos + ' min previstos')),
            selo(c.status), el('div', {}, nota('Valor final'), valor(c.cobradoCentavos)), botao('Ver detalhes', () => abrir(sub,c)))) : vazioFiltro()
    ], filtros(ctx, 'consultas'));
}
export function financeiro(ctx) {
    return paginar(ctx, 'financeiro', r => [
        bloco('Carteira', grade([['Saldo disponível agora', valor(r.saldoCentavos)], ['Liquidações pendentes', r.pendentes],
            ['Cobrança pendente', valor(r.cobrancaPendenteCentavos)], ['Estorno pendente', valor(r.estornoPendenteCentavos)]]),
            nota('A carteira pertence ao cliente. O sistema não registra ganhos líquidos ou repasses ao profissional.')),
        bloco('Extrato · ' + r.total + (r.total === 1 ? ' lançamento' : ' lançamentos'), grade([
            ...Object.entries(operacoes).map(([k,n]) => [n, valor(r.valores[k])]), ['Saída líquida em consultas', valor(r.gastoCentavos)]]),
            nota('Saída líquida considera débitos menos estornos no período, inclusive agendamentos. Disponível com todas as operações selecionadas.')),
        r.dados.length ? r.dados.map(m => el('article', { class: 'ficha-linha' },
            el('div', {}, el('strong', {}, operacoes[m.tipo]),
                nota('#' + m.id + ' · ' + momento(m.data) + (m.consulta ? ' · Consulta #' + m.consulta : ''))),
            el('span', { class: 'badge' }, 'Registrado'), el('strong', { class: m.centavos < 0 ? 'ficha-saida' : 'ficha-entrada' },
                (m.centavos > 0 ? '+ ' : '') + valor(m.centavos)))) : vazioFiltro()
    ], filtros(ctx, 'financeiro'));
}
export function avaliacoes(ctx) {
    return paginar(ctx, 'avaliacoes', r => [
        bloco(r.papel === 'CLIENTE' ? 'Avaliações feitas' : 'Avaliações recebidas',
            grade([['Média', media(r.media)], ['Quantidade', r.total],
                ...r.distribuicao.map((n,i) => [(i+1) + ' ★', n])])),
        r.dados.length ? r.dados.map(a => bloco('★ ' + a.nota + ' · Consulta #' + a.consulta, nota(momento(a.data)),
            el('p', { class: 'ficha-texto' }, a.comentario || 'Sem comentário.'))) :
            vazio('Sem avaliações', 'Nenhuma avaliação foi registrada neste papel.')
    ], filtros(ctx, 'avaliacoes'));
}
