# Ciclo 05 — Agenda e disponibilidade

VALIDADO · [Base confirmada](https://github.com/Guih9087/taro-mediunico-api/commit/8f22e62d067f17805a455033aa04a08d12c254cf)

Grade diária, semanal e mensal, faixas semanais, intervalos, exceções, datas indisponíveis e aberturas temporárias. O navegador converte horários com indicação de fuso.

20261228030000_agenda cria PerfilTarologo.agenda opcional. Intervalos locais semiabertos no fuso IANA escolhido. Bloqueios prevalecem. A grade sugere inícios a cada 15 minutos. A validação da operação nova precede o débito dentro da transação e não muda o replay nem o preço.

496 testes Linux, Prisma, check e Central Chromium/MySQL aprovados. Testamos horário repetido, concorrência real com uma única reserva e um único débito, bloqueio parcial e preservação após editar agenda. Corrigida expectativa de tarifa da fixture, que usava a versão histórica em vez da atual.

A seguir — Notificações internas.
