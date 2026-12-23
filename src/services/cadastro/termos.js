'use strict';
const { createHash } = require('node:crypto');
const hash = valor => createHash('sha256').update(valor).digest('hex');

function texto(titulo, conteudo) {
    const sha256 = hash(conteudo);
    return Object.freeze({ titulo, conteudo, sha256, versao: 'simulacao-' + sha256.slice(0, 16) });
}
const termos = texto('Termos de Atuação', [
    'Simulação local. Use apenas dados fictícios. Este ambiente não contrata serviços nem realiza pagamentos.',
    'Ao solicitar publicação, declaro que usarei a plataforma com respeito e confidencialidade. Não prometerei resultados nem substituirei orientação profissional de saúde, direito ou finanças.',
    'Apresentarei apenas informações autorizadas no perfil público. O envio passa por revisão manual. Posso receber uma solicitação de correção ou recusa com o motivo no painel.',
    'Confirmo eletronicamente estes termos com o meu nome de teste e o código enviado à caixa simulada.'
].join('\n\n'));
function documentos(politica) {
    const aviso = texto('Aviso de Privacidade', [
        'Ambiente de desenvolvimento. Nunca envie documentos ou fotos reais. Use apenas a identidade e as imagens de simulação.',
        'O e-mail e o celular pertencem à conta e ficam fora do catálogo. Usamos esses contatos para verificação e recuperação de acesso. Apenas contatos confirmados podem receber códigos de recuperação.',
        'O nome completo, a imagem do documento e a selfie servem à conferência manual pelos revisores autorizados. Cada abertura de arquivo é registrada. Não há reconhecimento facial automático.',
        'Após aprovação, o catálogo apresenta o nome profissional, a apresentação, a experiência, os baralhos e a foto pública. A selfie não é publicada.',
        'A confirmação registra conta, e-mail verificado, nome, data, declarações e as versões assinadas. A ciência deste aviso é separada do aceite dos termos.',
        'Prazos simulados em dias para imagens de identidade e comprovantes, respectivamente. ' +
            Object.entries(politica).map(([k,v]) => k + ' (' + v.identidade + ' e ' + v.comprovante + ')').join(', ') +
            '. Contagem desde a decisão ou a última atividade de um rascunho ou correção. Envios em análise não são abandonos.',
        'Antes de uso real serão definidos o controlador, canal de privacidade, bases legais por finalidade, prestadores, prazos e descarte dos backups.'
    ].join('\n\n'));
    return Object.freeze({ termos, aviso, versao: hash(termos.sha256 + aviso.sha256) });
}
module.exports = { documentos, hash };
