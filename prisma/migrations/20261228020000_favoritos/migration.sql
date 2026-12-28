-- CreateTable
CREATE TABLE `Favorito` (
    `idCliente` INTEGER NOT NULL,
    `idTarologo` INTEGER NOT NULL,
    `criadoEm` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `Favorito_idTarologo_idx`(`idTarologo`),
    PRIMARY KEY (`idCliente`, `idTarologo`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Favorito` ADD CONSTRAINT `Favorito_idCliente_fkey` FOREIGN KEY (`idCliente`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `Favorito` ADD CONSTRAINT `Favorito_idTarologo_fkey` FOREIGN KEY (`idTarologo`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
