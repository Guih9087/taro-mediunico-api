import { el } from './ui.mjs';
import { requisitar } from './api.mjs';

export function aceitarMesa(anterior, proxima, idConsulta, snapshot = false) {
    if (!proxima || proxima.idConsulta !== idConsulta || typeof proxima.instancia !== 'string' ||
        !Number.isSafeInteger(proxima.revisao) || proxima.revisao < 0 || typeof proxima.eventoId !== 'string' ||
        !['PREPARADA', 'EMBARALHADA', 'DISTRIBUIDA', 'ENCERRADA'].includes(proxima.fase) || !Array.isArray(proxima.cartas)) return false;
    if (!anterior) return snapshot;
    if (anterior.instancia !== proxima.instancia) return snapshot;
    if (snapshot && proxima.revisao === anterior.revisao && proxima.eventoId === anterior.eventoId &&
        (proxima.statusConsulta !== anterior.statusConsulta || proxima.somenteLeitura !== anterior.somenteLeitura)) return true;
    return proxima.revisao > anterior.revisao;
}

export function criarMesaAstral({ idConsulta, tipo, signal }) {
    const profissional = tipo === 'TAROLOGO';
    const raiz = el('section', { class: 'sala-mesa mesa-astral', 'aria-label': 'Mesa Astral compartilhada', 'data-mesa-host': true });
    const titulo = el('h2', {}, 'Mesa Astral');
    const aviso = el('p', { class: 'mesa-aviso', role: 'status' }, 'Mesa em preparação para este ambiente.');
    const conteudo = el('div', { hidden: true });
    const historico = el('div', { class: 'mesa-historico', hidden: true });
    raiz.append(el('p', { class: 'eyebrow' }, 'CONEXÃO · ESCUTA · PRESENÇA'), titulo, aviso, conteudo, historico);
    let socket, habilitada = false, conectada = false, emAndamento = false, ocupada = false;
    let mesa = null, sistemas = [], versao = 0, dialog = null, buscando = false, recuperada = false;
    let eventoRenderizado = null, ajustarControles = () => {};
    const animacoes = new Set(), voos = new Set();
    const movimentoReduzido = matchMedia('(prefers-reduced-motion: reduce)');
    function pararAnimacoes() {
        for (const animacao of animacoes) animacao.cancel();
        animacoes.clear();
        for (const voo of voos) voo.remove();
        voos.clear();
    }
    function animarNo(no, quadros, opcoes, id, concluir = () => {}) {
        const animacao = no.animate(quadros, opcoes); animacao.id = id;
        animacoes.add(animacao);
        animacao.finished.then(concluir, () => {}).finally(() => animacoes.delete(animacao));
    }
    function animarTiragem(anterior, baralho, linha) {
        if (movimentoReduzido.matches || !raiz.isConnected) return;
        if (mesa.acao === 'distribuir') {
            const origem = baralho.querySelector('.mesa-maco-topo').getBoundingClientRect();
            linha.querySelectorAll('.mesa-carta').forEach((c, i) => {
                const destino = c.getBoundingClientRect();
                const voo = el('img', { class: 'mesa-carta-voadora', src: baralho.querySelector('img').src,
                    alt: '', 'aria-hidden': 'true', 'data-mesa-voo': i });
                document.body.append(voo); voos.add(voo);
                const transformar = (x, y, escala, angulo) => `translate(${x}px, ${y}px) rotate(${angulo}deg) scale(${escala})`;
                const tempo = { duration: 680, delay: i * 130, easing: 'cubic-bezier(.22,.75,.25,1)', fill: 'backwards' };
                animarNo(voo, [
                    { transform: transformar(origem.left, origem.top, origem.width / 160, -4) },
                    { transform: transformar((origem.left + destino.left) / 2, (origem.top + destino.top) / 2 - 20,
                        (origem.width + destino.width) / 320, (i - 1) * 7), offset: .5 },
                    { transform: transformar(destino.left, destino.top, destino.width / 160, 0) }
                ], tempo, `mesa-distribuir-${i}`, () => { voo.remove(); voos.delete(voo); });
                animarNo(c, [{ opacity: 0 }, { opacity: 0, offset: .98 }, { opacity: 1 }], tempo, `mesa-aguardar-${i}`);
            });
        } else if (mesa.acao === 'revelar') {
            mesa.cartas.forEach((c, i) => {
                if (!c.revelada || anterior?.cartas[i]?.revelada) return;
                const no = linha.querySelectorAll('.mesa-carta')[i];
                animarNo(no.querySelector('.mesa-carta-corpo'), [
                    { transform: 'translateY(-14px) rotate(-2deg) scale(1.035)' },
                    { transform: 'translateY(2px) rotate(0deg) scale(1)', offset: .24 },
                    { transform: 'none' }
                ], { duration: 850, easing: 'ease-out' }, `mesa-pousar-${i}`);
                animarNo(no.querySelector('.mesa-carta-giro'), [
                    { transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }
                ], { duration: 650, delay: 180, fill: 'backwards', easing: 'cubic-bezier(.35,.05,.2,1)' }, `mesa-virar-${i}`);
            });
        }
    }
    const ativa = () => habilitada && conectada && emAndamento && !mesa?.somenteLeitura && !ocupada && !buscando && recuperada && !!mesa && !signal.aborted;
    const fechar = () => { if (dialog) { dialog.close(); dialog.remove(); dialog = null; } };
    function ampliar(carta) {
        fechar();
        dialog = el('dialog', { class: 'mesa-ampliada', 'aria-label': carta.nome },
            el('img', { src: carta.imagem, alt: carta.alternativa }),
            el('h3', {}, `${carta.numero} · ${carta.nome}`),
            el('button', { type: 'button', class: 'button button-outline', onClick: fechar }, 'Fechar carta'));
        dialog.addEventListener('cancel', e => { e.preventDefault(); fechar(); });
        document.body.append(dialog); dialog.showModal(); dialog.querySelector('button').focus();
    }
    function receber(d, snapshot = false) {
        if (signal.aborted || !conectada || !aceitarMesa(mesa, d, idConsulta, snapshot)) return;
        const animar = !snapshot;
        if (mesa?.instancia !== d.instancia || mesa?.tiragemId !== d.tiragemId) fechar();
        const anterior = mesa;
        if (anterior?.somenteLeitura !== d.somenteLeitura || anterior?.statusConsulta !== d.statusConsulta) eventoRenderizado = null;
        mesa = d; renderizar(animar, anterior);
    }
    async function recuperar() {
        if (!habilitada || !conectada || buscando || signal.aborted) return;
        buscando = true; recuperada = false; renderizar(); const geracao = versao;
        socket.volatile.timeout(5000).emit('mesa_obter', { idConsulta }, (erro, r) => {
            if (signal.aborted || geracao !== versao) return;
            buscando = false;
            if (erro || !r?.ok) { aviso.textContent = r?.mensagem || 'Não foi possível recuperar a mesa. Atualize a conexão.'; return; }
            sistemas = Array.isArray(r.sistemas) ? r.sistemas : [];
            recuperada = true;
            receber(r.mesa, true);
            renderizar();
        });
    }
    async function comandar(acao, extra = {}) {
        if (!ativa() || !profissional) return;
        ocupada = true; renderizar(); const geracao = versao;
        socket.volatile.timeout(5000).emit('mesa_comando', { idConsulta, operacaoId: crypto.randomUUID(),
            instancia: mesa.instancia, revisao: mesa.revisao, acao, ...extra }, (erro, r) => {
            if (signal.aborted || geracao !== versao) return;
            ocupada = false;
            if (!erro && r?.ok) { receber(r.mesa); renderizar(); }
            else {
                renderizar(); aviso.textContent = erro ? 'Operação sem confirmação. Recuperando a mesa antes de continuar.' : r?.mensagem || 'Operação recusada.';
                recuperar();
            }
        });
    }
    function botao(texto, acao, permitido, extra = {}) {
        return el('button', { type: 'button', class: 'button button-outline button-small', disabled: !ativa() || !permitido,
            'data-mesa-acao': acao, onClick: () => comandar(acao, extra) }, texto);
    }
    function renderizar(animar = false, anterior = null) {
        if (!mesa || !habilitada || signal.aborted) return;
        conteudo.hidden = false;
        aviso.textContent = mesa.somenteLeitura ? 'Histórico da consulta · somente leitura. Cartas ocultas permanecem protegidas.' : !conectada ? 'Mesa desconectada. Aguardando recuperação.' : !emAndamento ? 'A mesa aguarda o início do atendimento.' :
            ocupada ? 'Confirmando operação…' : profissional ? 'Você conduz a tiragem. Toque nas cartas para revelar ou ampliar.' : 'Acompanhe a tiragem. Toque em uma carta revelada para ampliar.';
        // ACK, prontidão e avisos não remontam o tabuleiro nem reiniciam animações.
        if (eventoRenderizado === mesa.eventoId) { ajustarControles(); return; }
        const deslocamento = anterior?.instancia === mesa.instancia && anterior?.tiragemId === mesa.tiragemId && anterior?.fase === 'DISTRIBUIDA'
            ? conteudo.querySelector('.mesa-cartas')?.scrollLeft || 0 : 0;
        pararAnimacoes(); eventoRenderizado = mesa.eventoId;
        const sistema = sistemas.find(s => s.id === mesa.sistema);
        const topo = el('div', { class: 'mesa-cabecalho' }, el('p', {}, sistema?.nome || 'Escolha do baralho'),
            el('span', { class: 'mesa-fase' }, ({ PREPARADA: 'Preparação', EMBARALHADA: 'Baralho embaralhado', DISTRIBUIDA: 'Leitura em curso', ENCERRADA: 'Tiragem encerrada' })[mesa.fase]));
        const controles = el('div', { class: 'mesa-controles' });
        if (profissional && !mesa.somenteLeitura) {
            const seletorSistema = el('select', { id: 'mesa-sistema', disabled: !ativa() || !['PREPARADA', 'ENCERRADA'].includes(mesa.fase) });
            sistemas.forEach(s => seletorSistema.append(el('option', { value: s.id }, s.nome)));
            seletorSistema.value = mesa.sistema || sistemas[0]?.id || '';
            const seletorMetodo = el('select', { id: 'mesa-metodo', disabled: seletorSistema.disabled });
            const listarMetodos = () => {
                seletorMetodo.replaceChildren(...(sistemas.find(s => s.id === seletorSistema.value)?.metodos || []).map(m => el('option', { value: m.id }, m.nome)));
            };
            listarMetodos(); if (mesa.metodo) seletorMetodo.value = mesa.metodo;
            seletorSistema.addEventListener('change', listarMetodos);
            const preparar = el('button', { type: 'button', class: 'button button-outline button-small', 'data-mesa-acao': 'selecionar',
                disabled: !ativa() || !['PREPARADA', 'ENCERRADA'].includes(mesa.fase),
                onClick: () => comandar('selecionar', { sistema: seletorSistema.value, metodo: seletorMetodo.value }) }, 'Preparar tiragem');
            controles.append(el('label', { for: 'mesa-sistema' }, 'Sistema oracular', seletorSistema),
                el('label', { for: 'mesa-metodo' }, 'Método de tiragem', seletorMetodo), el('div', { class: 'mesa-acoes' }, preparar,
                botao('Embaralhar', 'embaralhar', !!sistema && mesa.fase === 'PREPARADA'),
                botao('Distribuir', 'distribuir', mesa.fase === 'EMBARALHADA'),
                botao('Encerrar tiragem', 'encerrar', ['EMBARALHADA', 'DISTRIBUIDA'].includes(mesa.fase))));
        }
        const verso = sistema?.verso || '/img/mesa-astral/verso.svg';
        const baralho = el('div', { class: 'mesa-baralho' + (animar && mesa.acao === 'embaralhar' ? ' mesa-embaralhando' : ''), 'aria-label': 'Baralho de 36 cartas' },
            el('div', { class: 'mesa-maco' },
                el('img', { class: 'mesa-maco-topo', src: verso, alt: 'Verso do baralho', width: 94, height: 146 }),
                ...['meio', 'base'].map(camada => el('img', { class: 'mesa-maco-' + camada, src: verso, alt: '', 'aria-hidden': 'true', width: 94, height: 146 }))),
            el('span', {}, '36 cartas'));
        const linha = el('div', { class: 'mesa-linha' + (animar && mesa.acao === 'distribuir' ? ' mesa-distribuindo' : ''), 'aria-label': 'Linha de três cartas' });
        for (let i = 0; i < 3; i++) {
            const posicao = mesa.cartas[i], revelada = posicao?.revelada, carta = posicao?.carta;
            const controle = el('button', { type: 'button', class: 'mesa-carta' + (revelada ? ' mesa-revelada' : ''),
                disabled: !revelada && (!profissional || !ativa() || mesa.fase !== 'DISTRIBUIDA' || !posicao),
                'aria-label': revelada ? `Ampliar ${carta.nome}` : `${i + 1} · Carta oculta`,
                onClick: () => revelada ? ampliar(carta) : comandar('revelar', { posicao: i }) },
            el('span', { class: 'mesa-carta-corpo' }, el('span', { class: 'mesa-carta-giro' },
                el('span', { class: 'mesa-carta-face mesa-carta-verso', 'aria-hidden': revelada ? 'true' : undefined }, el('img', { src: verso, alt: revelada ? '' : 'Carta oculta', width: 160, height: 248 })),
                revelada ? el('span', { class: 'mesa-carta-face mesa-carta-frente' }, el('img', { src: carta.imagem, alt: carta.alternativa, width: 160, height: 248 })) : null)));
            linha.append(el('div', { class: 'mesa-posicao' }, controle, el('p', {}, revelada ? carta.nome : posicao?.rotulo || `Posição ${i + 1}`)));
        }
        const rolagem = el('div', { class: 'mesa-cartas', role: 'region', tabindex: 0, 'aria-label': 'Cartas da tiragem; deslize nas telas estreitas', 'aria-describedby': 'mesa-deslizar' }, linha);
        conteudo.replaceChildren(topo, controles, el('div', { class: 'mesa-tapete' }, baralho, rolagem,
            el('p', { class: 'mesa-deslizar', id: 'mesa-deslizar' }, 'Deslize para ver as três cartas. Toque nas reveladas para ampliar.')),
            el('p', { class: 'mesa-legenda' }, sistema?.metodos.find(m => m.id === mesa.metodo)?.descricao || 'Uma leitura compartilhada, conduzida pelo tarólogo.'));
        rolagem.scrollLeft = deslocamento;
        ajustarControles = () => {
            const fases = { selecionar: ['PREPARADA', 'ENCERRADA'], embaralhar: ['PREPARADA'], distribuir: ['EMBARALHADA'], encerrar: ['EMBARALHADA', 'DISTRIBUIDA'] };
            controles.querySelectorAll('select').forEach(s => { s.disabled = !ativa() || !fases.selecionar.includes(mesa.fase); });
            controles.querySelectorAll('[data-mesa-acao]').forEach(b => {
                b.disabled = !ativa() || !fases[b.dataset.mesaAcao].includes(mesa.fase) || b.dataset.mesaAcao === 'embaralhar' && !sistema;
            });
            linha.querySelectorAll('.mesa-carta').forEach((c, i) => {
                c.disabled = !mesa.cartas[i]?.revelada && (!profissional || !ativa() || mesa.fase !== 'DISTRIBUIDA' || !mesa.cartas[i]);
            });
        };
        if (animar) animarTiragem(anterior, baralho, linha);
    }
    const atualizar = d => receber(d);
    signal.addEventListener('abort', () => { versao++; pararAnimacoes(); fechar(); socket?.off('mesa_atualizada', atualizar); }, { once: true });
    movimentoReduzido.addEventListener('change', pararAnimacoes, { signal });
    window.addEventListener('resize', pararAnimacoes, { signal, passive: true });
    document.addEventListener('scroll', () => { if (voos.size) pararAnimacoes(); }, { signal, passive: true, capture: true });
    return {
        raiz,
        async mostrarHistorico(cursor) {
            try {
                habilitada = true;
                const [atual, pagina] = await Promise.all([
                    requisitar(`/consultas/${idConsulta}/mesa`, { auth: true, signal }),
                    requisitar(`/consultas/${idConsulta}/mesa/historico${cursor ? '?cursor=' + encodeURIComponent(cursor) : ''}`, { auth: true, signal })]);
                if (signal.aborted) return;
                sistemas = atual.sistemas || []; mesa = atual.mesa; eventoRenderizado = null;
                if (mesa) renderizar();
                historico.hidden = false;
                if (!cursor) historico.replaceChildren(el('h3', {}, 'Tiragens desta consulta'));
                historico.querySelector('[data-mais-tiragens]')?.remove();
                for (const t of pagina.tiragens) {
                    const cartas = el('div', { class: 'mesa-historico-cartas' });
                    for (const p of t.cartas) cartas.append(el('button', { type: 'button', class: 'button button-outline button-small',
                        disabled: !p.revelada, onClick: () => ampliar(p.carta) }, p.revelada ? `${p.posicao + 1} · ${p.carta.nome}` : `${p.posicao + 1} · Carta oculta`));
                    historico.append(el('article', {}, el('p', {}, `${new Date(t.criadaEm).toLocaleString('pt-BR')} · ${t.metodo} · ${t.fase}`), cartas));
                }
                if (!pagina.tiragens.length && !cursor) historico.append(el('p', {}, 'Nenhuma tiragem registrada.'));
                if (pagina.proximoCursor) historico.append(el('button', { type: 'button', class: 'button button-outline button-small', 'data-mais-tiragens': true,
                    onClick: () => this.mostrarHistorico(pagina.proximoCursor) }, 'Carregar tiragens anteriores'));
            } catch (e) { if (!signal.aborted) aviso.textContent = 'Não foi possível recuperar o histórico. Atualize a página.'; }
        },
        vincular(s) { socket = s; s.on('mesa_atualizada', atualizar); },
        permitir(valor) {
            habilitada = valor;
            if (valor) recuperar();
            else { conteudo.hidden = true; aviso.textContent = 'Mesa em preparação para este ambiente.'; }
        },
        situacao(pronta, status) {
            const mudou = conectada !== pronta || emAndamento !== (status === 'EM_ANDAMENTO');
            if (mudou) { versao++; ocupada = false; buscando = false; recuperada = false; }
            conectada = pronta; emAndamento = status === 'EM_ANDAMENTO'; if (mudou) renderizar();
            if (mudou && conectada && !recuperada) recuperar();
        }
    };
}
