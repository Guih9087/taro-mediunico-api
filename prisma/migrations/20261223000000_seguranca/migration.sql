CREATE TABLE `SessaoConta` (
    `id` CHAR(36) NOT NULL,
    `usuarioId` INTEGER NOT NULL,
    `criadaEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `atividade` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiraEm` DATETIME(3) NOT NULL,
    `encerradaEm` DATETIME(3) NULL,
    `motivo` VARCHAR(32) NULL,
    `navegador` VARCHAR(24) NOT NULL,
    `sistema` VARCHAR(24) NOT NULL,

    INDEX `SessaoConta_usuarioId_encerradaEm_expiraEm_idx`(`usuarioId`, `encerradaEm`, `expiraEm`),
    INDEX `SessaoConta_expiraEm_idx`(`expiraEm`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `EventoSeguranca` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `usuarioId` INTEGER NOT NULL,
    `administradorId` INTEGER NULL,
    `criadoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `categoria` VARCHAR(20) NOT NULL,
    `tipo` VARCHAR(64) NOT NULL,
    `resultado` VARCHAR(16) NOT NULL,
    `gravidade` VARCHAR(16) NOT NULL,
    `motivo` VARCHAR(48) NULL,

    INDEX `EventoSeguranca_usuarioId_criadoEm_id_idx`(`usuarioId`, `criadoEm`, `id`),
    INDEX `EventoSeguranca_usuarioId_tipo_criadoEm_idx`(`usuarioId`, `tipo`, `criadoEm`),
    INDEX `EventoSeguranca_administradorId_criadoEm_idx`(`administradorId`, `criadoEm`),
    INDEX `EventoSeguranca_criadoEm_idx`(`criadoEm`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `SessaoConta` ADD CONSTRAINT `SessaoConta_usuarioId_fkey` FOREIGN KEY (`usuarioId`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `EventoSeguranca` ADD CONSTRAINT `EventoSeguranca_usuarioId_fkey` FOREIGN KEY (`usuarioId`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `EventoSeguranca` ADD CONSTRAINT `EventoSeguranca_administradorId_fkey` FOREIGN KEY (`administradorId`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
