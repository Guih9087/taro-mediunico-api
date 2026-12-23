-- Aditiva. Nenhum dado atual é promovido retroativamente a prova de envio.
CREATE TABLE `EnvioProfissional` (
    `usuarioId` INTEGER NOT NULL,
    `revisao` INTEGER NOT NULL,
    `enviadoEm` DATETIME(3) NULL,
    `perfil` JSON NULL,
    `arquivos` JSON NOT NULL,
    `assinaturaId` CHAR(36) NULL,
    `versaoTermos` VARCHAR(80) NULL,
    `versaoAviso` VARCHAR(80) NULL,
    `expurgadoEm` DATETIME(3) NULL,
    PRIMARY KEY (`usuarioId`, `revisao`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `OrientacaoProfissional` (
    `eventoId` INTEGER NOT NULL,
    `itens` JSON NOT NULL,
    `motivo` VARCHAR(500) NULL,
    PRIMARY KEY (`eventoId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

ALTER TABLE `EnvioProfissional` ADD CONSTRAINT `EnvioProfissional_usuarioId_fkey` FOREIGN KEY (`usuarioId`) REFERENCES `CadastroProfissional`(`usuarioId`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `OrientacaoProfissional` ADD CONSTRAINT `OrientacaoProfissional_eventoId_fkey` FOREIGN KEY (`eventoId`) REFERENCES `EventoProfissional`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
