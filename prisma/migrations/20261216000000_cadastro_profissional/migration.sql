-- CreateTable
CREATE TABLE `CadastroProfissional` (
    `usuarioId` INTEGER NOT NULL,
    `estado` ENUM('RASCUNHO', 'ENVIADO', 'CORRECAO', 'APROVADO', 'RECUSADO') NOT NULL DEFAULT 'RASCUNHO',
    `revisao` INTEGER NOT NULL DEFAULT 1,
    `legado` BOOLEAN NOT NULL DEFAULT false,
    `nomeCompleto` VARCHAR(150) NULL,
    `nomeProfissional` VARCHAR(100) NOT NULL,
    `apresentacao` TEXT NOT NULL,
    `experiencia` TEXT NULL,
    `baralhos` VARCHAR(400) NULL,
    `emailVerificado` VARCHAR(254) NULL,
    `verificadoEm` DATETIME(3) NULL,
    `desafio` JSON NULL,
    `assinaturaId` CHAR(36) NULL,
    `item` VARCHAR(30) NULL,
    `motivo` VARCHAR(500) NULL,
    `corrigido` BOOLEAN NOT NULL DEFAULT false,
    `atualizadoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CadastroProfissional_estado_atualizadoEm_idx`(`estado`, `atualizadoEm`),
    PRIMARY KEY (`usuarioId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

-- CreateTable
CREATE TABLE `ArquivoProfissional` (
    `usuarioId` INTEGER NOT NULL,
    `tipo` VARCHAR(12) NOT NULL,
    `conteudo` MEDIUMBLOB NULL,
    `hash` CHAR(64) NULL,

    PRIMARY KEY (`usuarioId`, `tipo`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

-- CreateTable
CREATE TABLE `AssinaturaProfissional` (
    `id` CHAR(36) NOT NULL,
    `usuarioId` INTEGER NOT NULL,
    `assinadoEm` DATETIME(3) NOT NULL,
    `comprovante` JSON NULL,

    INDEX `AssinaturaProfissional_usuarioId_assinadoEm_idx`(`usuarioId`, `assinadoEm`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

-- CreateTable
CREATE TABLE `EventoProfissional` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `usuarioId` INTEGER NOT NULL,
    `revisorId` INTEGER NOT NULL,
    `revisao` INTEGER NOT NULL,
    `acao` VARCHAR(32) NOT NULL,
    `criadoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `EventoProfissional_usuarioId_revisao_revisorId_idx`(`usuarioId`, `revisao`, `revisorId`),
    INDEX `EventoProfissional_revisorId_idx`(`revisorId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

-- AddForeignKey
ALTER TABLE `CadastroProfissional` ADD CONSTRAINT `CadastroProfissional_usuarioId_fkey` FOREIGN KEY (`usuarioId`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `ArquivoProfissional` ADD CONSTRAINT `ArquivoProfissional_usuarioId_fkey` FOREIGN KEY (`usuarioId`) REFERENCES `CadastroProfissional`(`usuarioId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `AssinaturaProfissional` ADD CONSTRAINT `AssinaturaProfissional_usuarioId_fkey` FOREIGN KEY (`usuarioId`) REFERENCES `CadastroProfissional`(`usuarioId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `EventoProfissional` ADD CONSTRAINT `EventoProfissional_usuarioId_fkey` FOREIGN KEY (`usuarioId`) REFERENCES `CadastroProfissional`(`usuarioId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `EventoProfissional` ADD CONSTRAINT `EventoProfissional_revisorId_fkey` FOREIGN KEY (`revisorId`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Preserva o acesso dos profissionais já aprovados. Não fabrica assinatura.
INSERT INTO `CadastroProfissional` (`usuarioId`, `estado`, `legado`, `nomeProfissional`, `apresentacao`)
SELECT p.`usuarioId`, IF(p.`status` = 'APROVADO', 'APROVADO', 'RASCUNHO'),
       p.`status` = 'APROVADO', u.`nome`, p.`bio`
FROM `PerfilTarologo` p JOIN `Usuario` u ON p.`usuarioId` = u.`id`;
