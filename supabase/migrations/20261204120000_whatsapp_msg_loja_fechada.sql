-- Mensagem que o robô do WhatsApp manda quando a loja está fechada, editável pelo dono
-- em Configurações > WhatsApp (por exemplo, para avisar o motivo do fechamento).
--
-- Rode antes de publicar a zapi-webhook nova: ela lê esta coluna.
-- Pode rodar mais de uma vez.

ALTER TABLE public.configuracoes
  ADD COLUMN IF NOT EXISTS whatsapp_msg_loja_fechada text NOT NULL DEFAULT '🕐 Estamos fechados no momento.';
