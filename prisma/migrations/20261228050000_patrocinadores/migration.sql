-- CreateTable
CREATE TABLE `Patrocinador` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `nome` VARCHAR(80) NOT NULL,
    `destino` VARCHAR(1024) NOT NULL,
    `logo` BLOB NOT NULL,
    `inicio` DATETIME(3) NOT NULL,
    `fim` DATETIME(3) NOT NULL,
    `ativo` BOOLEAN NOT NULL DEFAULT false,
    `ordem` INTEGER NOT NULL,
    `inicial` BOOLEAN NOT NULL,
    `catalogo` BOOLEAN NOT NULL,

    INDEX `Patrocinador_ativo_fim_inicio_idx`(`ativo`, `fim`, `inicio`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
