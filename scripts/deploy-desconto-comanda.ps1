# Publica o desconto no fechamento da comanda.
# Uso: .\scripts\deploy-desconto-comanda.ps1
#
# Ordem importa: as telas de mesa, historico e relatorios leem as colunas novas,
# entao a migration vai antes. O front sai com o push na main, depois deste script.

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

Step "Aplicando migration 20261229150000_contas_desconto.sql"
npx supabase db query --remote --yes --file "supabase\migrations\20261229150000_contas_desconto.sql"
if ($LASTEXITCODE -ne 0) { Fail "Falha na migration. NAO faca o push do front." }

Write-Host ""
Write-Host "Concluido!" -ForegroundColor Green
Write-Host "  - As contas ja fechadas continuam iguais, com desconto zero."
Write-Host "  - Falta o push na main para o campo de desconto aparecer na comanda."
