import { requisitar } from './api.mjs';
import { el, dinheiro, selo, carregar, vazio, aviso } from './ui.mjs';

function confirmar(nome, acao, signal) {
    return new Promise(resolve => {
        const dialog = el('dialog', { class: 'confirm-dialog', 'aria-labelledby': 'confirmar-titulo' });
        const encerrar = valor => { signal.removeEventListener('abort', cancelar); dialog.close(); dialog.remove(); resolve(valor); };
        const cancelar = () => encerrar(false);
        dialog.append(el('p', { class: 'eyebrow' }, 'CONFIRMAR ALTERAÇÃO'), el('h2', { id: 'confirmar-titulo' }, `${acao} profissional?`),
            el('p', {}, `Você vai ${acao.toLowerCase()} o cadastro de ${nome}.`),
            el('div', { class: 'actions' }, el('button', { class: 'button button-outline', type: 'button', onClick: cancelar }, 'Voltar'),
                el('button', { class: 'button', type: 'button', onClick: () => encerrar(true) }, 'Confirmar')));
        dialog.addEventListener('cancel', e => { e.preventDefault(); cancelar(); });
        signal.addEventListener('abort', cancelar, { once: true });
        document.body.append(dialog); dialog.showModal();
        dialog.querySelector('button').focus();
    });
}

export function indicadores(signal) {
    const alvo = el('div');
    carregar(alvo, signal, () => requisitar('/admin/dashboard', { auth: true, signal }), dados => {
        const e = dados.estatisticas || {};
        return el('div', { class: 'metrics' }, [['Clientes ativos', e.clientes], ['Profissionais ativos', e.tarologos], ['Consultas', e.consultas],
            ['Consultas finalizadas', typeof e.valorConsultasFinalizadas === 'number' ? dinheiro(e.valorConsultasFinalizadas) : undefined]]
            .map(([titulo, valor]) => el('article', { class: 'metric' }, el('p', {}, titulo), el('strong', {}, valor === undefined ? 'Não informado' : valor))));
    });
    return alvo;
}
export function gestao(signal) {
    const alvo = el('div'), mensagem = el('div', { 'aria-live': 'polite' });
    const atualizar = () => carregar(alvo, signal, () => requisitar('/admin/tarologos', { auth: true, signal }), dados => {
        if (!Array.isArray(dados)) throw new Error('Não foi possível interpretar os profissionais.');
        if (!dados.length) return vazio('Nenhum cadastro por aqui', 'Os cadastros de profissionais aparecerão nesta área.');
        return el('div', { class: 'admin-list' }, dados.map(t => {
            const acoes = el('div', { class: 'actions admin-actions' });
            for (const [status, texto] of [['APROVADO', 'Aprovar'], ['BLOQUEADO', 'Bloquear']]) {
                if (t.status === status) continue;
                acoes.append(el('button', { type: 'button', class: status === 'APROVADO' ? 'button button-small' : 'button button-outline button-small',
                    'aria-label': `${texto} ${t.nome}`, onClick: async () => {
                        const botoes = [...acoes.querySelectorAll('button')]; botoes.forEach(b => { b.disabled = true; });
                        try {
                            if (!await confirmar(t.nome, texto, signal) || signal.aborted) return;
                            mensagem.replaceChildren(aviso('Atualizando o cadastro…'));
                            await requisitar(`/admin/tarologos/${t.id}/status`, { method: 'PATCH', auth: true, body: { status } });
                            if (!signal.aborted) { mensagem.replaceChildren(aviso('Situação cadastral atualizada.', 'sucesso')); await atualizar(); }
                        } catch (e) { if (!signal.aborted) mensagem.replaceChildren(aviso(e.message, 'erro')); }
                        finally { botoes.forEach(b => { b.disabled = false; }); }
                    } }, texto));
            }
            return el('article', { class: 'admin-reader' }, el('div', {}, el('h3', {}, t.nome), el('p', { class: 'muted' }, t.email),
                el('p', {}, t.especialidade || 'Especialidade não informada')), selo(t.status), acoes);
        }));
    });
    atualizar(); return el('div', {}, mensagem, alvo);
}
