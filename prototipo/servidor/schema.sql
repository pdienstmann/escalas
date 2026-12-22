-- Banco do piloto da escala. Aplicado por migração (wrangler d1 execute), nunca em requisição.
CREATE TABLE IF NOT EXISTS registros (
  colecao TEXT NOT NULL,          -- gms | ocorrencias
  id TEXT NOT NULL,
  valor TEXT NOT NULL,            -- JSON do registro
  atualizado TEXT NOT NULL,
  PRIMARY KEY (colecao, id)
);
CREATE TABLE IF NOT EXISTS docs (
  chave TEXT PRIMARY KEY,         -- postos | secoes | equipes | config | requerimentos
  valor TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
-- revisão da escala inteira: "numero:id-do-comando" (controle de edição simultânea)
INSERT OR IGNORE INTO meta (chave, valor) VALUES ('revisao', '0:inicio');
-- histórico append-only
CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quando TEXT NOT NULL,
  quem TEXT NOT NULL,
  resumo TEXT NOT NULL,
  revisao INTEGER NOT NULL,
  alteracoes INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS eventos_sem_update BEFORE UPDATE ON eventos BEGIN SELECT RAISE(ABORT, 'historico nao pode ser alterado'); END;
CREATE TRIGGER IF NOT EXISTS eventos_sem_delete BEFORE DELETE ON eventos BEGIN SELECT RAISE(ABORT, 'historico nao pode ser apagado'); END;
-- senhas dos perfis (inspetor, logística, reserva): só o hash PBKDF2; o escalante define em Ajustes
CREATE TABLE IF NOT EXISTS acessos (perfil TEXT PRIMARY KEY, hash TEXT NOT NULL, sal TEXT NOT NULL, atualizado TEXT NOT NULL, quem TEXT NOT NULL);
-- histórico por célula do quadro (append-only, como os eventos)
CREATE TABLE IF NOT EXISTS celulas_hist (
  id INTEGER PRIMARY KEY AUTOINCREMENT, revisao INTEGER NOT NULL, quando TEXT NOT NULL, quem TEXT NOT NULL,
  dia TEXT NOT NULL, posto TEXT NOT NULL, turno TEXT NOT NULL, resumo TEXT NOT NULL, antes TEXT NOT NULL, depois TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS celulas_hist_cel ON celulas_hist (dia, posto, turno);
CREATE TRIGGER IF NOT EXISTS celulas_hist_sem_update BEFORE UPDATE ON celulas_hist BEGIN SELECT RAISE(ABORT, 'historico nao pode ser alterado'); END;
CREATE TRIGGER IF NOT EXISTS celulas_hist_sem_delete BEFORE DELETE ON celulas_hist BEGIN SELECT RAISE(ABORT, 'historico nao pode ser apagado'); END;
-- G2 (retirada de materiais): pedidos "dia|posto|fim", viaturas "v|dia|posto", horários dispensados "d|dia" e "cfg". Contador próprio em meta ('g2').
CREATE TABLE IF NOT EXISTS g2 (k TEXT PRIMARY KEY, dia TEXT NOT NULL, valor TEXT NOT NULL, pend INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS g2_dia ON g2 (dia);
CREATE INDEX IF NOT EXISTS g2_pend ON g2 (pend) WHERE pend = 1;
INSERT OR IGNORE INTO meta (chave, valor) VALUES ('g2', '0:inicio');
