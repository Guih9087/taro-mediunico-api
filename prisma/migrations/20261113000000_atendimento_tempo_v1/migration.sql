-- Etapa 3.3.1.1-B: migration aditiva preparada, NAO APLICADA.
-- Requer autorizacao separada. CHECKs e collations manuais devem ser preservados.
CREATE TABLE `AtendimentoConsulta` (
  `idConsulta` INTEGER NOT NULL,
  `politicaVersao` VARCHAR(24) NOT NULL,
  `geracaoProcesso` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `estado` ENUM('AGUARDANDO','EM_ATENDIMENTO','PAUSADO','ENCERRADO') NOT NULL DEFAULT 'AGUARDANDO',
  `revisao` BIGINT NOT NULL DEFAULT 0,
  `inicioPrevisto` DATETIME(3) NOT NULL,
  `fimPrevisto` DATETIME(3) NOT NULL,
  `duracaoContratadaMs` INTEGER NOT NULL,
  `tarifaMinutoCentavos` INTEGER NOT NULL,
  `debitoOriginalCentavos` INTEGER NOT NULL,
  `iniciadoEm` DATETIME(3) NULL,
  `pausaDesde` DATETIME(3) NULL,
  `intervaloInicioEm` DATETIME(3) NULL,
  `confirmadoAteEm` DATETIME(3) NULL,
  `ultimoProcessadoEm` DATETIME(3) NOT NULL,
  `tempoFaturavelMs` INTEGER NOT NULL DEFAULT 0,
  `encerradoEm` DATETIME(3) NULL,
  `motivoEncerramento` VARCHAR(32) NULL,
  `estadoLiquidacao` ENUM('AGUARDANDO','PENDENTE','CONCLUIDA') NOT NULL DEFAULT 'AGUARDANDO',
  `cobradoCentavos` INTEGER NULL,
  `estornoCentavos` INTEGER NULL,
  `liquidadoEm` DATETIME(3) NULL,
  `idMovimentoEstorno` INTEGER NULL,
  PRIMARY KEY (`idConsulta`),
  UNIQUE INDEX `AtendimentoConsulta_idMovimentoEstorno_key` (`idMovimentoEstorno`),
  INDEX `AtendimentoConsulta_estado_fimPrevisto_idx` (`estado`, `fimPrevisto`),
  INDEX `AtendimentoConsulta_estadoLiquidacao_encerradoEm_idx` (`estadoLiquidacao`, `encerradoEm`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `PresencaAtendimento` (
  `id` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `idConsulta` INTEGER NOT NULL,
  `idUsuario` INTEGER NOT NULL,
  `papel` ENUM('CLIENTE','TAROLOGO','ADMIN') NOT NULL,
  `geracaoProcesso` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pronto` BOOLEAN NOT NULL DEFAULT false,
  `sequencia` BIGINT NOT NULL DEFAULT 0,
  `confirmadoEm` DATETIME(3) NOT NULL,
  `expiraEm` DATETIME(3) NOT NULL,
  `revogadaEm` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  INDEX `PresencaAtendimento_idConsulta_papel_revogadaEm_expiraEm_idx` (`idConsulta`, `papel`, `revogadaEm`, `expiraEm`),
  INDEX `PresencaAtendimento_idUsuario_idx` (`idUsuario`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `IntervaloAtendimento` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `idConsulta` INTEGER NOT NULL,
  `ordem` INTEGER NOT NULL,
  `inicioEm` DATETIME(3) NOT NULL,
  `fimEm` DATETIME(3) NOT NULL,
  `motivo` VARCHAR(32) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `IntervaloAtendimento_idConsulta_ordem_key` (`idConsulta`, `ordem`),
  INDEX `IntervaloAtendimento_idConsulta_inicioEm_idx` (`idConsulta`, `inicioEm`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

CREATE TABLE `EventoAtendimento` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `idConsulta` INTEGER NOT NULL,
  `sequencia` BIGINT NOT NULL,
  `chaveEvento` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tipo` VARCHAR(32) NOT NULL,
  `ocorridoEm` DATETIME(3) NOT NULL,
  `idAtor` INTEGER NULL,
  `dados` JSON NOT NULL,
  `publicadoEm` DATETIME(3) NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `EventoAtendimento_chaveEvento_key` (`chaveEvento`),
  UNIQUE INDEX `EventoAtendimento_idConsulta_sequencia_key` (`idConsulta`, `sequencia`),
  INDEX `EventoAtendimento_idAtor_idx` (`idAtor`),
  INDEX `EventoAtendimento_publicadoEm_ocorridoEm_idx` (`publicadoEm`, `ocorridoEm`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

ALTER TABLE `AtendimentoConsulta`
  ADD CONSTRAINT `AtendimentoConsulta_idConsulta_fkey` FOREIGN KEY (`idConsulta`) REFERENCES `Consulta` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `AtendimentoConsulta_idMovimentoEstorno_fkey` FOREIGN KEY (`idMovimentoEstorno`) REFERENCES `MovimentoCarteira` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `PresencaAtendimento`
  ADD CONSTRAINT `PresencaAtendimento_idConsulta_fkey` FOREIGN KEY (`idConsulta`) REFERENCES `AtendimentoConsulta` (`idConsulta`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `PresencaAtendimento_idUsuario_fkey` FOREIGN KEY (`idUsuario`) REFERENCES `Usuario` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `IntervaloAtendimento`
  ADD CONSTRAINT `IntervaloAtendimento_idConsulta_fkey` FOREIGN KEY (`idConsulta`) REFERENCES `AtendimentoConsulta` (`idConsulta`) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE `EventoAtendimento`
  ADD CONSTRAINT `EventoAtendimento_idConsulta_fkey` FOREIGN KEY (`idConsulta`) REFERENCES `AtendimentoConsulta` (`idConsulta`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT `EventoAtendimento_idAtor_fkey` FOREIGN KEY (`idAtor`) REFERENCES `Usuario` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE `AtendimentoConsulta`
  ADD CONSTRAINT `Atendimento_politica_chk` CHECK (`politicaVersao` = 'TEMPO_V1') ENFORCED,
  ADD CONSTRAINT `Atendimento_revisao_chk` CHECK (`revisao` BETWEEN 0 AND 9007199254740991) ENFORCED,
  ADD CONSTRAINT `Atendimento_contrato_chk` CHECK (
    `duracaoContratadaMs` BETWEEN 600000 AND 14400000 AND MOD(`duracaoContratadaMs`,60000) = 0
    AND `tarifaMinutoCentavos` BETWEEN 1 AND 100000
    AND `debitoOriginalCentavos` BETWEEN 1 AND 24000000
    AND `debitoOriginalCentavos` = CAST(`tarifaMinutoCentavos` AS SIGNED) * (`duracaoContratadaMs` DIV 60000)
    AND `fimPrevisto` = TIMESTAMPADD(MINUTE, `duracaoContratadaMs` DIV 60000, `inicioPrevisto`)
  ) ENFORCED,
  ADD CONSTRAINT `Atendimento_tempo_chk` CHECK (`tempoFaturavelMs` BETWEEN 0 AND `duracaoContratadaMs`) ENFORCED,
  ADD CONSTRAINT `Atendimento_intervalo_aberto_chk` CHECK (
    (`intervaloInicioEm` IS NULL AND `confirmadoAteEm` IS NULL AND `estado` <> 'EM_ATENDIMENTO')
    OR (`intervaloInicioEm` IS NOT NULL AND `confirmadoAteEm` IS NOT NULL AND `estado` = 'EM_ATENDIMENTO'
      AND `iniciadoEm` IS NOT NULL AND `intervaloInicioEm` >= `iniciadoEm`
      AND `intervaloInicioEm` >= `inicioPrevisto` AND `confirmadoAteEm` >= `intervaloInicioEm` AND `confirmadoAteEm` <= `fimPrevisto`)
  ) ENFORCED,
  ADD CONSTRAINT `Atendimento_ciclo_chk` CHECK (
    (`estado` = 'AGUARDANDO' AND `iniciadoEm` IS NULL AND `pausaDesde` IS NULL AND `tempoFaturavelMs` = 0)
    OR (`estado` = 'EM_ATENDIMENTO' AND `iniciadoEm` IS NOT NULL AND `pausaDesde` IS NULL)
    OR (`estado` = 'PAUSADO' AND `iniciadoEm` IS NOT NULL AND `pausaDesde` IS NOT NULL)
    OR (`estado` = 'ENCERRADO' AND `pausaDesde` IS NULL)
  ) ENFORCED,
  ADD CONSTRAINT `Atendimento_instantes_chk` CHECK (
    (`iniciadoEm` IS NOT NULL OR `tempoFaturavelMs` = 0)
    AND
    (`iniciadoEm` IS NULL OR (`iniciadoEm` >= `inicioPrevisto` AND `iniciadoEm` < `fimPrevisto`))
    AND (`pausaDesde` IS NULL OR (`iniciadoEm` IS NOT NULL AND `pausaDesde` >= `iniciadoEm` AND `pausaDesde` <= `fimPrevisto`))
    AND (`encerradoEm` IS NULL OR (`encerradoEm` <= `fimPrevisto` AND (`iniciadoEm` IS NULL OR `encerradoEm` >= `iniciadoEm`)))
  ) ENFORCED,
  ADD CONSTRAINT `Atendimento_resultado_chk` CHECK (
    (`estado` <> 'ENCERRADO' AND `estadoLiquidacao` = 'AGUARDANDO' AND `encerradoEm` IS NULL
      AND `motivoEncerramento` IS NULL AND `cobradoCentavos` IS NULL AND `estornoCentavos` IS NULL AND `liquidadoEm` IS NULL)
    OR (`estado` = 'ENCERRADO' AND `estadoLiquidacao` IN ('PENDENTE','CONCLUIDA')
      AND `encerradoEm` IS NOT NULL AND `motivoEncerramento` IS NOT NULL AND CHAR_LENGTH(`motivoEncerramento`) > 0
      AND `cobradoCentavos` IS NOT NULL AND `estornoCentavos` IS NOT NULL
      AND `cobradoCentavos` BETWEEN 0 AND `debitoOriginalCentavos` AND `estornoCentavos` BETWEEN 0 AND `debitoOriginalCentavos`
      AND `cobradoCentavos` + `estornoCentavos` = `debitoOriginalCentavos`
      AND `cobradoCentavos` = (CAST(`tarifaMinutoCentavos` AS SIGNED) * `tempoFaturavelMs`) DIV 60000
      AND ((`estadoLiquidacao` = 'PENDENTE' AND `liquidadoEm` IS NULL)
        OR (`estadoLiquidacao` = 'CONCLUIDA' AND `liquidadoEm` IS NOT NULL AND `liquidadoEm` >= `encerradoEm`)))
  ) ENFORCED;

ALTER TABLE `PresencaAtendimento`
  ADD CONSTRAINT `Presenca_papel_chk` CHECK (`papel` IN ('CLIENTE','TAROLOGO')) ENFORCED,
  ADD CONSTRAINT `Presenca_pronto_chk` CHECK (`pronto` IN (0,1)) ENFORCED,
  ADD CONSTRAINT `Presenca_sequencia_chk` CHECK (`sequencia` BETWEEN 0 AND 9007199254740991) ENFORCED,
  ADD CONSTRAINT `Presenca_validade_chk` CHECK (
    `expiraEm` = TIMESTAMPADD(SECOND,15,`confirmadoEm`) AND (`revogadaEm` IS NULL OR `revogadaEm` >= `confirmadoEm`)
  ) ENFORCED;
ALTER TABLE `IntervaloAtendimento`
  ADD CONSTRAINT `Intervalo_ordem_chk` CHECK (`ordem` BETWEEN 1 AND 2147483647) ENFORCED,
  ADD CONSTRAINT `Intervalo_tempo_chk` CHECK (`fimEm` > `inicioEm` AND TIMESTAMPDIFF(MICROSECOND,`inicioEm`,`fimEm`) <= 14400000000) ENFORCED;
ALTER TABLE `EventoAtendimento`
  ADD CONSTRAINT `Evento_sequencia_chk` CHECK (`sequencia` BETWEEN 1 AND 9007199254740991) ENFORCED,
  ADD CONSTRAINT `Evento_tipo_chk` CHECK (`tipo` IN ('ENTRADA','PRONTIDAO','PRESENCA_CONFIRMADA','PRESENCA_EXPIRADA',
    'INICIADO','PAUSADO','RETOMADO','SAIDA','ENCERRADO','RECUPERADO_REINICIO','LIQUIDACAO_CONCLUIDA')) ENFORCED;
