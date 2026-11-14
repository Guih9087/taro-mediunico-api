import { el } from './ui.mjs';

export function aceitarMesa(anterior, proxima, idConsulta, snapshot = false) {
    if (!proxima || proxima.idConsulta !== idConsulta || typeof proxima.instancia !== 'string' ||
        !Number.isSafeInteger(proxima.revisao) || proxima.revisao < 0 || typeof proxima.eventoId !== 'string' ||
        !['PREPARADA', 'EMBARALHADA', 'DISTRIBUIDA', 'ENCERRADA'].includes(proxima.fase) || !Array.isArray(proxima.cartas)) return false;
    if (!anterior) return snapshot;
    if (anterior.instancia !== proxima.instancia) return snapshot;
    return proxima.revisao > anterior.revisao;
}

export function criarMesaAstral({ idConsulta, tipo, signal }) {
    const profissional = tipo === 'TAROLOGO';
    const raiz = el('section', { class: 'sala-mesa mesa-astral', 'aria-label': 'Mesa Astral compartilhada', 'data-mesa-host': true });
    const titulo = el('h2', {}, 'Mesa Astral');
    const aviso = el('p', { class: 'mesa-aviso', role: 'status' }, 'Mesa em preparação para este ambiente.');
    const conteudo = el('div', { hidden: true });
    raiz.append(el('p', { class: 'eyebrow' }, 'CONEXÃO · ESCUTA · PRESENÇA'), titulo, aviso, conteudo);
    let socket, habilitada = false, conectada = false, emAndamento = false, ocupada = false;
    let mesa = null, sistemas = [], versao = 0, dialog = null, buscando = false, recuperada = false;
    const ativa = () => habilitada && conectada && emAndamento && !ocupada && !buscando && recuperada && !!mesa && !signal.aborted;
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
        mesa = d; renderizar(animar);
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
            if (!erro && r?.ok) { receber(r.mesa); renderizar(true); }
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
    function renderizar(animar = false) {
        if (!mesa || !habilitada || signal.aborted) return;
        conteudo.hidden = false;
        aviso.textContent = !conectada ? 'Mesa desconectada. Aguardando recuperação.' : !emAndamento ? 'A mesa aguarda o início do atendimento.' :
            ocupada ? 'Confirmando operação…' : profissional ? 'Você conduz a tiragem. Toque nas cartas para revelar ou ampliar.' : 'Acompanhe a tiragem. Toque em uma carta revelada para ampliar.';
        const sistema = sistemas.find(s => s.id === mesa.sistema);
        const topo = el('div', { class: 'mesa-cabecalho' }, el('p', {}, sistema?.nome || 'Escolha do baralho'),
            el('span', { class: 'mesa-fase' }, ({ PREPARADA: 'Preparação', EMBARALHADA: 'Baralho embaralhado', DISTRIBUIDA: 'Leitura em curso', ENCERRADA: 'Tiragem encerrada' })[mesa.fase]));
        const controles = el('div', { class: 'mesa-controles' });
        if (profissional) {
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
                el('label', { for: 'mesa-metodo' }, 'Método de tiragem', seletorMetodo), preparar,
                botao('Embaralhar', 'embaralhar', !!sistema && mesa.fase === 'PREPARADA'),
                botao('Distribuir', 'distribuir', mesa.fase === 'EMBARALHADA'),
                botao('Encerrar tiragem', 'encerrar', ['EMBARALHADA', 'DISTRIBUIDA'].includes(mesa.fase)));
        }
        const baralho = el('div', { class: 'mesa-baralho' + (animar && mesa.acao === 'embaralhar' ? ' mesa-embaralhando' : ''), 'aria-label': 'Baralho de 36 cartas' },
            el('img', { src: sistema?.verso || '/img/mesa-astral/verso.svg', alt: 'Verso do baralho', width: 84, height: 130 }),
            el('span', {}, '36 cartas'));
        const linha = el('div', { class: 'mesa-linha' + (animar && mesa.acao === 'distribuir' ? ' mesa-distribuindo' : ''), 'aria-label': 'Linha de três cartas' });
        for (let i = 0; i < 3; i++) {
            const posicao = mesa.cartas[i], revelada = posicao?.revelada, carta = posicao?.carta;
            const controle = el('button', { type: 'button', class: 'mesa-carta' + (revelada ? ' mesa-revelada' : '') + (revelada && animar && mesa.acao === 'revelar' ? ' mesa-revelando' : ''),
                disabled: !revelada && (!profissional || !ativa() || mesa.fase !== 'DISTRIBUIDA' || !posicao),
                'aria-label': revelada ? `Ampliar ${carta.nome}` : `${i + 1} · Carta oculta`,
                onClick: () => revelada ? ampliar(carta) : comandar('revelar', { posicao: i }) },
            el('img', { src: carta?.imagem || sistema?.verso || '/img/mesa-astral/verso.svg', alt: carta?.alternativa || 'Carta oculta', width: 160, height: 248 }));
            linha.append(el('div', { class: 'mesa-posicao' }, controle, el('p', {}, revelada ? carta.nome : posicao?.rotulo || `Posição ${i + 1}`)));
        }
        conteudo.replaceChildren(topo, controles, el('div', { class: 'mesa-tapete' }, baralho, linha),
            el('p', { class: 'mesa-legenda' }, sistema?.metodos.find(m => m.id === mesa.metodo)?.descricao || 'Uma leitura compartilhada, conduzida pelo tarólogo.'));
    }
    const atualizar = d => receber(d);
    signal.addEventListener('abort', () => { versao++; fechar(); socket?.off('mesa_atualizada', atualizar); }, { once: true });
    return {
        raiz,
        vincular(s) { socket = s; s.on('mesa_atualizada', atualizar); },
        permitir(valor) {
            habilitada = valor;
            if (valor) recuperar();
            else { conteudo.hidden = true; aviso.textContent = 'Mesa em preparação para este ambiente.'; }
        },
        situacao(pronta, status) {
            const mudou = conectada !== pronta || emAndamento !== (status === 'EM_ANDAMENTO');
            if (conectada !== pronta) { versao++; ocupada = false; buscando = false; recuperada = false; }
            conectada = pronta; emAndamento = status === 'EM_ANDAMENTO'; if (mudou) renderizar();
            if (mudou && conectada && !recuperada) recuperar();
        }
    };
}
