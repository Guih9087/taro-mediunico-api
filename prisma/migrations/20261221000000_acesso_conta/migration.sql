CREATE TABLE `AcessoConta` (
    `usuarioId` INTEGER NOT NULL,
    `celularInformado` VARCHAR(14) NULL,
    `celular` VARCHAR(14) NULL,
    `celularVerificadoEm` DATETIME(3) NULL,
    `emailVerificadoEm` DATETIME(3) NULL,
    `versaoSessao` INTEGER NOT NULL DEFAULT 0,
    `desafios` JSON NULL,
    UNIQUE INDEX `AcessoConta_celular_key` (`celular`),
    PRIMARY KEY (`usuarioId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `AcessoConta` ADD CONSTRAINT `AcessoConta_usuarioId_fkey` FOREIGN KEY (`usuarioId`) REFERENCES `Usuario` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Apenas confirmações documentais já existentes para o mesmo endereço.
INSERT INTO `AcessoConta` (`usuarioId`, `emailVerificadoEm`)
SELECT u.id, c.verificadoEm FROM `Usuario` u
JOIN `CadastroProfissional` c ON c.usuarioId = u.id
WHERE BINARY c.emailVerificado = BINARY u.email AND c.verificadoEm IS NOT NULL;
