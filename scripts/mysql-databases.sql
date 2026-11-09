-- Executar com conta administrativa do MySQL (apenas na máquina de desenvolvimento).
-- Troque SUA_SENHA_FORTE_AQUI por senha exclusiva e guarde-a no .env.
-- Não execute em um banco com dados reais sem backup.
CREATE DATABASE IF NOT EXISTS taromediunico_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS taromediunico_shadow CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'taro_dev'@'localhost' IDENTIFIED BY 'SUA_SENHA_FORTE_AQUI';
GRANT ALL PRIVILEGES ON taromediunico_dev.* TO 'taro_dev'@'localhost';
GRANT ALL PRIVILEGES ON taromediunico_shadow.* TO 'taro_dev'@'localhost';
-- Acesso de aplicação deve permanecer somente local neste ambiente.
