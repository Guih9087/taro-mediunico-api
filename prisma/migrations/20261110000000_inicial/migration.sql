-- Primeira migration preparada OFFLINE para revisao. NAO APLICADA.
-- CreateTable
CREATE TABLE `Usuario` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `nome` VARCHAR(100) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `senha` VARCHAR(255) NOT NULL,
    `tipo` ENUM('CLIENTE', 'TAROLOGO', 'ADMIN') NOT NULL,
    `ativo` BOOLEAN NOT NULL DEFAULT true,
    `saldoCentavos` INTEGER NOT NULL DEFAULT 0,
    `criadoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `atualizadoEm` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Usuario_email_key`(`email`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `PerfilTarologo` (
    `usuarioId` INTEGER NOT NULL,
    `especialidade` VARCHAR(120) NOT NULL DEFAULT '',
    `bio` TEXT NOT NULL,
    `valorConsultaCentavos` INTEGER NOT NULL DEFAULT 0,
    `valorMinutoCentavos` INTEGER NOT NULL DEFAULT 0,
    `disponivel` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('PENDENTE', 'APROVADO', 'BLOQUEADO') NOT NULL DEFAULT 'PENDENTE',

    PRIMARY KEY (`usuarioId`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Consulta` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `idCliente` INTEGER NOT NULL,
    `idTarologo` INTEGER NOT NULL,
    `dataHora` DATETIME(3) NOT NULL,
    `fimPrevisto` DATETIME(3) NOT NULL,
    `duracaoMinutos` INTEGER NOT NULL,
    `valorCentavos` INTEGER NOT NULL,
    `status` ENUM('AGENDADO', 'EM_ANDAMENTO', 'FINALIZADO', 'CANCELADO') NOT NULL DEFAULT 'AGENDADO',
    `criadoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `atualizadoEm` DATETIME(3) NOT NULL,
    `valorMinutoCentavosAplicado` INTEGER NOT NULL,

    INDEX `Consulta_idCliente_status_dataHora_idx`(`idCliente`, `status`, `dataHora`),
    INDEX `Consulta_idTarologo_status_dataHora_idx`(`idTarologo`, `status`, `dataHora`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Mensagem` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `idConsulta` INTEGER NOT NULL,
    `idEmissor` INTEGER NOT NULL,
    `mensagem` VARCHAR(2000) NOT NULL,
    `criadoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Mensagem_idConsulta_criadoEm_idx`(`idConsulta`, `criadoEm`),
    INDEX `Mensagem_idEmissor_idx`(`idEmissor`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `MovimentoCarteira` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `idUsuario` INTEGER NOT NULL,
    `idConsulta` INTEGER NULL,
    `tipo` ENUM('CREDITO_DEMO', 'DEBITO_CONSULTA', 'ESTORNO_CONSULTA', 'CREDITO_PAGAMENTO') NOT NULL,
    `valorCentavos` INTEGER NOT NULL,
    `chaveIdempotencia` VARCHAR(191) NOT NULL,
    `criadoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `MovimentoCarteira_chaveIdempotencia_key`(`chaveIdempotencia`),
    INDEX `MovimentoCarteira_idUsuario_criadoEm_idx`(`idUsuario`, `criadoEm`),
    UNIQUE INDEX `MovimentoCarteira_idConsulta_tipo_key`(`idConsulta`, `tipo`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Avaliacao` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `idConsulta` INTEGER NOT NULL,
    `idCliente` INTEGER NOT NULL,
    `idTarologo` INTEGER NOT NULL,
    `nota` INTEGER NOT NULL,
    `comentario` TEXT NOT NULL,
    `criadoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Avaliacao_idConsulta_key`(`idConsulta`),
    INDEX `Avaliacao_idTarologo_criadoEm_idx`(`idTarologo`, `criadoEm`),
    INDEX `Avaliacao_idCliente_idx`(`idCliente`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OperacaoIdempotente` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `idUsuario` INTEGER NOT NULL,
    `escopo` VARCHAR(32) NOT NULL,
    `chaveHash` CHAR(64) NOT NULL,
    `payloadHash` CHAR(64) NOT NULL,
    `estado` ENUM('PROCESSANDO', 'CONCLUIDA') NOT NULL DEFAULT 'PROCESSANDO',
    `idConsulta` INTEGER NULL,
    `statusHttp` INTEGER NULL,
    `resposta` JSON NULL,
    `criadoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `OperacaoIdempotente_idConsulta_idx`(`idConsulta`),
    UNIQUE INDEX `OperacaoIdempotente_usuario_escopo_chave_key`(`idUsuario`, `escopo`, `chaveHash`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PerfilTarologo` ADD CONSTRAINT `PerfilTarologo_usuarioId_fkey` FOREIGN KEY (`usuarioId`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Consulta` ADD CONSTRAINT `Consulta_idCliente_fkey` FOREIGN KEY (`idCliente`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Consulta` ADD CONSTRAINT `Consulta_idTarologo_fkey` FOREIGN KEY (`idTarologo`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Mensagem` ADD CONSTRAINT `Mensagem_idConsulta_fkey` FOREIGN KEY (`idConsulta`) REFERENCES `Consulta`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Mensagem` ADD CONSTRAINT `Mensagem_idEmissor_fkey` FOREIGN KEY (`idEmissor`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `MovimentoCarteira` ADD CONSTRAINT `MovimentoCarteira_idUsuario_fkey` FOREIGN KEY (`idUsuario`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `MovimentoCarteira` ADD CONSTRAINT `MovimentoCarteira_idConsulta_fkey` FOREIGN KEY (`idConsulta`) REFERENCES `Consulta`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Avaliacao` ADD CONSTRAINT `Avaliacao_idConsulta_fkey` FOREIGN KEY (`idConsulta`) REFERENCES `Consulta`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Avaliacao` ADD CONSTRAINT `Avaliacao_idCliente_fkey` FOREIGN KEY (`idCliente`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Avaliacao` ADD CONSTRAINT `Avaliacao_idTarologo_fkey` FOREIGN KEY (`idTarologo`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `OperacaoIdempotente` ADD CONSTRAINT `OperacaoIdempotente_idUsuario_fkey` FOREIGN KEY (`idUsuario`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `OperacaoIdempotente` ADD CONSTRAINT `OperacaoIdempotente_idConsulta_fkey` FOREIGN KEY (`idConsulta`) REFERENCES `Consulta`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Restricoes manuais revisadas na Etapa 2.6.3; ver ETAPA2_6_3.md.
-- Integrar apos o DDL Prisma revisado; somente restricoes sobre colunas locais sem FKs.
ALTER TABLE `Usuario`
  ADD CONSTRAINT `Usuario_saldo_intervalo_chk` CHECK (`saldoCentavos` BETWEEN 0 AND 2147483647) ENFORCED;
ALTER TABLE `PerfilTarologo`
  ADD CONSTRAINT `PerfilTarologo_tarifa_consulta_chk` CHECK (`valorConsultaCentavos` BETWEEN 0 AND 10000000) ENFORCED,
  ADD CONSTRAINT `PerfilTarologo_tarifa_minuto_chk` CHECK (`valorMinutoCentavos` BETWEEN 0 AND 100000) ENFORCED;
ALTER TABLE `Consulta`
  ADD CONSTRAINT `Consulta_valor_intervalo_chk` CHECK (`valorCentavos` BETWEEN 1 AND 24000000) ENFORCED,
  ADD CONSTRAINT `Consulta_duracao_chk` CHECK (`duracaoMinutos` BETWEEN 10 AND 240) ENFORCED,
  ADD CONSTRAINT `Consulta_fim_chk` CHECK (`fimPrevisto` > `dataHora`) ENFORCED,
  ADD CONSTRAINT `Consulta_intervalo_exato_chk` CHECK (`fimPrevisto` = TIMESTAMPADD(MINUTE, `duracaoMinutos`, `dataHora`)) ENFORCED,
  ADD CONSTRAINT `Consulta_tarifa_aplicada_chk` CHECK (`valorMinutoCentavosAplicado` BETWEEN 1 AND 100000) ENFORCED,
  ADD CONSTRAINT `Consulta_valor_calculo_chk` CHECK (`valorCentavos` = CAST(`valorMinutoCentavosAplicado` AS SIGNED) * `duracaoMinutos`) ENFORCED;
ALTER TABLE `MovimentoCarteira`
  ADD CONSTRAINT `MovimentoCarteira_valor_intervalo_chk` CHECK (`valorCentavos` BETWEEN -2147483647 AND 2147483647 AND `valorCentavos` <> 0) ENFORCED,
  ADD CONSTRAINT `MovimentoCarteira_tipo_sinal_chk` CHECK (
    (`tipo` = 'DEBITO_CONSULTA' AND `valorCentavos` < 0)
    OR (`tipo` IN ('CREDITO_DEMO', 'CREDITO_PAGAMENTO', 'ESTORNO_CONSULTA') AND `valorCentavos` > 0)
  ) ENFORCED,
  ADD CONSTRAINT `MovimentoCarteira_chave_nao_vazia_chk` CHECK (CHAR_LENGTH(TRIM(`chaveIdempotencia`)) > 0) ENFORCED;
ALTER TABLE `Avaliacao`
  ADD CONSTRAINT `Avaliacao_nota_chk` CHECK (`nota` BETWEEN 1 AND 5) ENFORCED;
ALTER TABLE `OperacaoIdempotente`
  MODIFY `escopo` VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  MODIFY `chaveHash` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  MODIFY `payloadHash` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ADD CONSTRAINT `OperacaoIdempotente_resposta_chk` CHECK (
    (`estado` = 'PROCESSANDO' AND `statusHttp` IS NULL AND `resposta` IS NULL)
    OR (`estado` = 'CONCLUIDA' AND `statusHttp` IS NOT NULL AND `statusHttp` BETWEEN 200 AND 299 AND `resposta` IS NOT NULL)
  ) ENFORCED;
-- Chaves opacas: preservar caixa, acentos e espacos finais na comparacao.
ALTER TABLE `MovimentoCarteira`
  MODIFY `chaveIdempotencia` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL;
-- Usuario.email mantem utf8mb4_unicode_ci nesta proposta de compatibilidade.
-- Nao adicionar CHECK em idUsuario/idConsulta/idCliente/idTarologo/usuarioId.
-- Vinculos tipo-consulta, papeis, emissor e avaliacao exigem aplicacao transacional.
