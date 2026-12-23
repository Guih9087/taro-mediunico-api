-- CreateTable
CREATE TABLE `MesaAstral` (
    `idConsulta` INTEGER NOT NULL,
    `instancia` CHAR(36) NOT NULL,
    `revisao` INTEGER NOT NULL DEFAULT 0,
    `eventoId` CHAR(36) NOT NULL,
    `acao` VARCHAR(24) NOT NULL,
    `fase` ENUM('PREPARADA', 'EMBARALHADA', 'DISTRIBUIDA', 'ENCERRADA') NOT NULL DEFAULT 'PREPARADA',
    `catalogo` JSON NULL,
    `metodoId` VARCHAR(64) NULL,
    `tiragemAtualId` CHAR(36) NULL,
    `criadoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `atualizadoEm` DATETIME(3) NOT NULL,

    UNIQUE INDEX `MesaAstral_instancia_key`(`instancia`),
    UNIQUE INDEX `MesaAstral_eventoId_key`(`eventoId`),
    UNIQUE INDEX `MesaAstral_tiragemAtualId_key`(`tiragemAtualId`),
    UNIQUE INDEX `MesaAstral_idConsulta_tiragemAtualId_key`(`idConsulta`, `tiragemAtualId`),
    PRIMARY KEY (`idConsulta`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `TiragemAstral` (
    `id` CHAR(36) NOT NULL,
    `idConsulta` INTEGER NOT NULL,
    `abertaParaConsulta` INTEGER NULL,
    `sistemaId` VARCHAR(64) NOT NULL,
    `edicaoId` VARCHAR(64) NOT NULL,
    `catalogoVersao` INTEGER NOT NULL,
    `artesVersao` VARCHAR(64) NOT NULL,
    `metodoId` VARCHAR(64) NOT NULL,
    `quantidade` INTEGER NOT NULL,
    `catalogo` JSON NOT NULL,
    `fase` ENUM('PREPARADA', 'EMBARALHADA', 'DISTRIBUIDA', 'ENCERRADA') NOT NULL,
    `criadaEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `encerradaEm` DATETIME(3) NULL,

    UNIQUE INDEX `TiragemAstral_abertaParaConsulta_key`(`abertaParaConsulta`),
    INDEX `TiragemAstral_idConsulta_criadaEm_id_idx`(`idConsulta`, `criadaEm`, `id`),
    UNIQUE INDEX `TiragemAstral_idConsulta_id_key`(`idConsulta`, `id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `CartaTiragemAstral` (
    `idTiragem` CHAR(36) NOT NULL,
    `ordem` INTEGER NOT NULL,
    `cartaId` VARCHAR(64) NOT NULL,
    `metadados` JSON NOT NULL,

    UNIQUE INDEX `CartaTiragemAstral_idTiragem_cartaId_key`(`idTiragem`, `cartaId`),
    PRIMARY KEY (`idTiragem`, `ordem`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `PosicaoMesaAstral` (
    `idTiragem` CHAR(36) NOT NULL,
    `posicao` INTEGER NOT NULL,
    `cartaId` VARCHAR(64) NOT NULL,
    `rotulo` VARCHAR(120) NOT NULL,
    `revelada` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `PosicaoMesaAstral_idTiragem_cartaId_key`(`idTiragem`, `cartaId`),
    PRIMARY KEY (`idTiragem`, `posicao`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- CreateTable
CREATE TABLE `OperacaoMesaAstral` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `idConsulta` INTEGER NOT NULL,
    `operacaoId` CHAR(36) NOT NULL,
    `assinatura` CHAR(64) NOT NULL,
    `revisao` INTEGER NOT NULL,
    `eventoId` CHAR(36) NOT NULL,
    `idAtor` INTEGER NULL,
    `acao` VARCHAR(24) NOT NULL,
    `publico` JSON NOT NULL,
    `ocorridoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `publicadoEm` DATETIME(3) NULL,

    UNIQUE INDEX `OperacaoMesaAstral_eventoId_key`(`eventoId`),
    INDEX `OperacaoMesaAstral_publicadoEm_idConsulta_revisao_idx`(`publicadoEm`, `idConsulta`, `revisao`),
    INDEX `OperacaoMesaAstral_idAtor_idx`(`idAtor`),
    UNIQUE INDEX `OperacaoMesaAstral_idConsulta_operacaoId_key`(`idConsulta`, `operacaoId`),
    UNIQUE INDEX `OperacaoMesaAstral_idConsulta_revisao_key`(`idConsulta`, `revisao`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

-- AddForeignKey
ALTER TABLE `MesaAstral` ADD CONSTRAINT `MesaAstral_idConsulta_fkey` FOREIGN KEY (`idConsulta`) REFERENCES `Consulta`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `MesaAstral` ADD CONSTRAINT `MesaAstral_idConsulta_tiragemAtualId_fkey` FOREIGN KEY (`idConsulta`, `tiragemAtualId`) REFERENCES `TiragemAstral`(`idConsulta`, `id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `TiragemAstral` ADD CONSTRAINT `TiragemAstral_idConsulta_fkey` FOREIGN KEY (`idConsulta`) REFERENCES `MesaAstral`(`idConsulta`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CartaTiragemAstral` ADD CONSTRAINT `CartaTiragemAstral_idTiragem_fkey` FOREIGN KEY (`idTiragem`) REFERENCES `TiragemAstral`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `PosicaoMesaAstral` ADD CONSTRAINT `PosicaoMesaAstral_idTiragem_cartaId_fkey` FOREIGN KEY (`idTiragem`, `cartaId`) REFERENCES `CartaTiragemAstral`(`idTiragem`, `cartaId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `PosicaoMesaAstral` ADD CONSTRAINT `PosicaoMesaAstral_idTiragem_fkey` FOREIGN KEY (`idTiragem`) REFERENCES `TiragemAstral`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `OperacaoMesaAstral` ADD CONSTRAINT `OperacaoMesaAstral_idConsulta_fkey` FOREIGN KEY (`idConsulta`) REFERENCES `MesaAstral`(`idConsulta`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `OperacaoMesaAstral` ADD CONSTRAINT `OperacaoMesaAstral_idAtor_fkey` FOREIGN KEY (`idAtor`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Constraints complementares: não representáveis no schema Prisma 6.
ALTER TABLE `MesaAstral` ADD CONSTRAINT `MesaAstral_revisao_check` CHECK (`revisao` >= 0);
ALTER TABLE `OperacaoMesaAstral` ADD CONSTRAINT `OperacaoMesaAstral_revisao_check` CHECK (`revisao` > 0);
ALTER TABLE `CartaTiragemAstral` ADD CONSTRAINT `CartaTiragemAstral_ordem_check` CHECK (`ordem` >= 0);
ALTER TABLE `PosicaoMesaAstral` ADD CONSTRAINT `PosicaoMesaAstral_posicao_check` CHECK (`posicao` >= 0 AND `revelada` IN (0, 1));
ALTER TABLE `TiragemAstral` ADD CONSTRAINT `TiragemAstral_versao_check` CHECK (`catalogoVersao` > 0 AND `quantidade` > 0);
ALTER TABLE `TiragemAstral` ADD CONSTRAINT `TiragemAstral_aberta_check` CHECK (
    (`fase` = 'ENCERRADA' AND `abertaParaConsulta` IS NULL AND `encerradaEm` IS NOT NULL) OR
    (`fase` IN ('EMBARALHADA', 'DISTRIBUIDA') AND `abertaParaConsulta` IS NOT NULL AND `abertaParaConsulta` = `idConsulta` AND `encerradaEm` IS NULL)
);
