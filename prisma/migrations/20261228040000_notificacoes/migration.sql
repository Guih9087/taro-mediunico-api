-- CreateTable
CREATE TABLE `Notificacao` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `usuarioId` INTEGER NOT NULL,
    `tipo` VARCHAR(48) NOT NULL,
    `chave` VARCHAR(96) NOT NULL,
    `quando` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lidaEm` DATETIME(3) NULL,

    INDEX `Notificacao_usuarioId_quando_id_idx`(`usuarioId`, `quando`, `id`),
    INDEX `Notificacao_usuarioId_lidaEm_quando_idx`(`usuarioId`, `lidaEm`, `quando`),
    UNIQUE INDEX `Notificacao_usuarioId_chave_key`(`usuarioId`, `chave`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Notificacao` ADD CONSTRAINT `Notificacao_usuarioId_fkey` FOREIGN KEY (`usuarioId`) REFERENCES `Usuario`(`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
