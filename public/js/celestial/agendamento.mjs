import { calendario } from './agenda.mjs';
import { reputacao } from './avaliacoes.mjs';
import { apresentacaoPublica } from './oferta.mjs';
import { requisitar } from './api.mjs';
import { sessao } from './session.mjs';
import { el, link, dinheiro, data, aviso, carregar, campo, confirmarAcao } from './ui.mjs';
import { operacoesAgendamento as operacoes, horarioISO, estimativa } from './agendamento-operacao.mjs';

export const disponivelParaAgendar = p => p?.status === 'APROVADO' && p.disponivel === true && Number.isFinite(p.valorMinuto) && p.valorMinuto > 0;
function ficha(p) {
    return el('article', { class: 'form-card professional-detail' }, el('p', { class: 'eyebrow' }, 'CONHEÇA SEU ORÁCULO'),
        el('div', { class: 'professional-title' },
            p.foto ? el('img', { class: 'avatar', src: p.foto, alt: '', width: 80, height: 80 }) : null,
            el('h1', {}, p.nome)),
        el('p', { class: 'specialty' }, p.especialidade || 'Leitura de tarot'), apresentacaoPublica(p),
        el('p', {}, el('strong', {}, dinheiro(p.valorMinuto)), ' por minuto'),
        el('p', { class: 'muted' }, `Valor de referência da consulta: ${dinheiro(p.valorConsulta)}. O agendamento usa a tarifa por minuto multiplicada pela duração.`),
        aviso(disponivelParaAgendar(p) ? 'Disponível para agendamento.' : 'Este profissional não está disponível para novos agendamentos.'));
}
export function detalhesProfissional(id, signal) {
    const alvo = el('section', { class: 'shell section professional-page' });
    carregar(alvo, signal, () => requisitar('/tarologos/' + id, { signal }), p => {
        const tipo = sessao.ler()?.usuario.tipo;
        return el('div', {}, ficha(p), reputacao('PUBLICO',signal,p.id), el('div', { class: 'actions' }, link('Voltar ao catálogo', '#/catalogo', 'button button-outline'),
            sessao.ler()?.usuario.idProfissional === id ? aviso('Este é seu perfil profissional.') :
            disponivelParaAgendar(p) && (!tipo || tipo === 'CLIENTE') ? link(tipo ? 'Agendar consulta' : 'Entrar e agendar', '#/agendar/' + id) :
                el('p', { class: 'muted' }, tipo && tipo !== 'CLIENTE' ? 'O agendamento é exclusivo do perfil cliente.' : 'Escolha outro profissional disponível.')));
    });
    return alvo;
}
const localInput = iso => {
    if (!iso) return '';
    const d = new Date(iso), pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export function agendamento(id, signal) {
    const usuario = sessao.ler()?.usuario;
    if (usuario?.tipo !== 'CLIENTE') return aviso('Entre com uma conta de cliente para agendar.', 'erro');
    if (usuario.idProfissional === id) return aviso('Você não pode agendar uma consulta consigo.', 'erro');
    const alvo = el('section', { class: 'shell section booking-page' });
    let nomeProfissional = 'Profissional #' + id, ultimoPayload;
    function concluido(registro, resposta) {
        const saldo = el('div');
        alvo.replaceChildren(el('div', { class: 'form-card booking-result', role: 'status' },
            el('p', { class: 'eyebrow' }, 'SEU PRÓXIMO ENCONTRO'), el('h1', {}, 'Agendamento confirmado.'),
            el('p', {}, `Consulta #${resposta?.consulta?.id || registro.consultaId} · ${data(registro.payload.dataHora)} · ${registro.payload.duracaoMinutos} minutos.`),
            typeof resposta?.consulta?.valorTotal === 'number' ? el('p', {}, 'Valor registrado pelo servidor: ' + dinheiro(resposta.consulta.valorTotal)) : null,
            el('p', { class: 'muted' }, 'Veja a situação atual da consulta no seu painel. O resultado de um reenvio pode representar um agendamento confirmado anteriormente.'), saldo,
            el('div', { class: 'actions' }, link('Ver minhas consultas', '#/cliente'), el('button', { type: 'button', class: 'button button-outline', onClick: () => {
                operacoes.nova(usuario.id); ultimoPayload = null; renderizar();
            } }, 'Agendar outro horário'))));
        carregar(saldo, signal, () => requisitar('/clientes/saldo', { auth: true, signal }), r => el('p', {}, 'Saldo atual: ' + dinheiro(r.saldo)));
    }
    async function enviar() {
        const r = operacoes.ler(usuario.id);
        const botao = el('button', { type: 'button', class: 'button', disabled: true }, 'Verificando solicitação…');
        alvo.replaceChildren(el('div', { class: 'form-card' }, el('h1', {}, 'Confirmando seu encontro.'),
            el('p', {}, `${data(r.payload.dataHora)} · ${r.payload.duracaoMinutos} minutos · Profissional #${r.payload.idTarologo}`),
            aviso('Mantenha esta aba aberta. Não iniciaremos outra cobrança durante a verificação.'), botao));
        try {
            const resposta = await operacoes.executar(usuario.id, signal);
            if (!signal.aborted) { globalThis.dispatchEvent(new Event('consultas-alteradas')); concluido(operacoes.ler(usuario.id), resposta); }
        } catch (e) {
            if (signal.aborted) return;
            ultimoPayload = r.payload;
            renderizar(e.message);
        }
    }
    function renderizar(erro) {
        if (signal.aborted) return;
        let registro;
        try { registro = operacoes.ler(usuario.id); }
        catch (e) { alvo.replaceChildren(aviso(e.message, 'erro'), link('Conferir minhas consultas', '#/cliente')); return; }
        if (registro?.estado === 'CONCLUIDA') { concluido(registro); return; }
        if (registro) {
            alvo.replaceChildren(el('div', { class: 'form-card booking-pending' }, el('h1', {}, 'Vamos conferir seu pedido.'),
                erro ? aviso(erro, 'erro') : null,
                el('p', {}, `Profissional #${registro.payload.idTarologo} · ${data(registro.payload.dataHora)} · ${registro.payload.duracaoMinutos} minutos.`),
                aviso('O resultado ainda precisa ser confirmado. Reenviaremos os mesmos dados, sem iniciar outra operação.'),
                !operacoes.persistente ? aviso('Seu navegador não permitiu salvar a recuperação. Mantenha esta aba aberta até confirmar o resultado.') : null,
                el('div', { class: 'actions' }, el('button', { type: 'button', class: 'button', onClick: enviar }, 'Verificar e reenviar o mesmo pedido'),
                    link('Conferir minhas consultas', '#/cliente', 'button button-outline'))));
            return;
        }
        carregar(alvo, signal, () => Promise.all([requisitar('/tarologos/' + id, { signal }), requisitar('/clientes/saldo', { auth: true, signal })]), ([inicial, carteira]) => {
            let perfil = inicial, saldo = carteira.saldo, ocupado = false;
            nomeProfissional = perfil.nome;
            const detalhes = el('div', {}, ficha(perfil));
            if (!disponivelParaAgendar(perfil)) return el('div', {}, detalhes, link('Escolher outro profissional', '#/catalogo'));
            const form = el('form', { id: 'agendamento', class: 'celestial-form form-card' });
            form.append(el('h2', {}, 'Reserve seu encontro'));
            if (erro) form.append(aviso(erro, 'erro'));
            const horario = campo(form, 'dataHora', 'Data e hora no seu fuso local', { type: 'datetime-local', required: true,
                valor: localInput(ultimoPayload?.dataHora), min: localInput(new Date().toISOString()) });
            const duracao = campo(form, 'duracaoMinutos', 'Duração em minutos', { type: 'number', required: true, min: 10, max: 240, step: 1, valor: String(ultimoPayload?.duracaoMinutos || 30) });
            let selecionado;
            horario.addEventListener('input',()=>{selecionado=undefined;});
            const grade = calendario(id,signal,duracao,iso=>{
                selecionado=iso;
                horario.value=localInput(iso);
                horario.focus();
            });
            const zona = Intl.DateTimeFormat().resolvedOptions().timeZone;
            const previa = el('div', { class: 'booking-preview', 'aria-live': 'polite' }), mensagens = el('div', { 'aria-live': 'polite' });
            const botao = el('button', { type: 'submit', class: 'button' }, 'Conferir agendamento');
            function atualizar() {
                const total = estimativa(perfil.valorMinuto, Number(duracao.value));
                const insuficiente = total !== null && saldo < total;
                previa.replaceChildren(...[el('p', {}, 'Saldo disponível: ' + dinheiro(saldo)),
                    el('p', {}, 'Estimativa: ' + (total === null ? 'Escolha entre 10 e 240 minutos.' : dinheiro(total))),
                    el('p', { class: 'field-hint' }, 'O servidor valida disponibilidade, saldo e tarifa no envio. O valor final aparece na confirmação do resultado.'),
                    insuficiente ? aviso('Saldo insuficiente para esta duração. Recargas ainda não estão disponíveis.', 'erro') : null,
                    !disponivelParaAgendar(perfil) ? aviso('Este profissional ficou indisponível. Escolha outro no catálogo.', 'erro') : null].filter(Boolean));
                botao.disabled = ocupado || total === null || insuficiente || !disponivelParaAgendar(perfil);
                horario.disabled = duracao.disabled = ocupado;
            }
            form.append(el('p', { class: 'field-hint' }, `Fuso deste navegador: ${zona}. O horário será enviado à API como um instante com fuso.`), previa, mensagens, botao,
                link('Voltar aos detalhes', '#/profissional/' + id, 'text-link'));
            duracao.addEventListener('input', atualizar); atualizar();
            form.addEventListener('submit', async e => {
                e.preventDefault(); if (ocupado || botao.disabled || !form.reportValidity()) return;
                let payload;
                try { payload = { idTarologo: id, dataHora: selecionado && localInput(selecionado)===horario.value ? selecionado : horarioISO(horario.value), duracaoMinutos: Number(duracao.value) }; }
                catch (e) { mensagens.replaceChildren(aviso(e.message, 'erro')); return; }
                ocupado = true; atualizar(); mensagens.replaceChildren(aviso('Conferindo disponibilidade e saldo…'));
                try {
                    const [atual, carteiraAtual] = await Promise.all([requisitar('/tarologos/' + id, { signal }), requisitar('/clientes/saldo', { auth: true, signal })]);
                    if (signal.aborted) return;
                    perfil = atual; saldo = carteiraAtual.saldo; detalhes.replaceChildren(ficha(perfil));
                    const total = estimativa(perfil.valorMinuto, payload.duracaoMinutos);
                    if (!disponivelParaAgendar(perfil)) throw new Error('O profissional não está mais disponível.');
                    if (total === null || saldo < total) throw new Error('Saldo insuficiente para confirmar este agendamento.');
                    mensagens.replaceChildren();
                    if (!await confirmarAcao('Confirmar agendamento?', `${nomeProfissional} · ${data(payload.dataHora)} · ${payload.duracaoMinutos} minutos. Estimativa: ${dinheiro(total)}. O débito e a consulta serão confirmados pelo servidor.`, signal, 'Confirmar agendamento')) return;
                    operacoes.preparar(usuario.id, payload); await enviar();
                } catch (e) { if (!signal.aborted) mensagens.replaceChildren(aviso(e.message, 'erro')); }
                finally { ocupado = false; atualizar(); }
            });
            return el('div', { class: 'booking-layout' }, detalhes, el('div',{},grade,form));
        });
    }
    renderizar(); return alvo;
}
