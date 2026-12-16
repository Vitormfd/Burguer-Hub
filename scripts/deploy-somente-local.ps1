# Publica a opção "Somente no local" dos produtos.
# Uso: .\scripts\deploy-somente-local.ps1
#
# Ordem importa: a zapi-webhook nova e a tela de produtos leem a coluna nova,
# então a migration vai antes. O front sai com o push na main, depois deste script.

$ErrorActionPreference = "Stop"
$ProjectRef = "iehcswmrufrpbvnwldkw"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $Root

function Step($msg) { Write-Host ""; Write-Host "==> $msg" -ForegroundColor Cyan }
function Fail($msg) { Write-Host $msg -ForegroundColor Red; exit 1 }

function Read-Secret($nome) {
  $secure = Read-Host $nome -AsSecureString
  return [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
}

Step "Conectando ao projeto Supabase $ProjectRef"
Write-Host "Cole um Access Token da conta DONA do projeto (https://supabase.com/dashboard/account/tokens). Ele nao aparece na tela." -ForegroundColor Yellow
$env:SUPABASE_ACCESS_TOKEN = (Read-Secret "SUPABASE_ACCESS_TOKEN").Trim()
npx supabase link --project-ref $ProjectRef
if ($LASTEXITCODE -ne 0) { Fail "Sem acesso ao projeto $ProjectRef. Nada foi alterado." }

Step "Aplicando migration 20261216120000_produtos_somente_local.sql"
npx supabase db query --remote --yes --file "supabase\migrations\20261216120000_produtos_somente_local.sql"
if ($LASTEXITCODE -ne 0) { Fail "Falha na migration. A zapi-webhook NAO foi publicada." }

Step "Publicando zapi-webhook"
npx supabase functions deploy zapi-webhook --use-api --yes --no-verify-jwt
if ($LASTEXITCODE -ne 0) { Fail "Falha ao publicar zapi-webhook." }

Write-Host ""
Write-Host "Concluido!" -ForegroundColor Green
Write-Host "  - Todos os produtos continuam aparecendo no cardapio ate o dono marcar 'Somente no local'."
Write-Host "  - Falta o push na main para a chave aparecer na tela de produtos."
