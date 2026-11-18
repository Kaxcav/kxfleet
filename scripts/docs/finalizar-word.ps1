# Abre cada .docx de docs/cliente no Word, atualiza o sumário e os campos e salva.
# Opcionalmente exporta um PDF ao lado (parâmetro -Pdf).
#
# Uso (PowerShell, na raiz do repositório), depois de python scripts/docs/gerar_word.py:
#   powershell -File scripts/docs/finalizar-word.ps1
#   powershell -File scripts/docs/finalizar-word.ps1 -Pdf
#
# Precisa do Microsoft Word instalado. Sem este passo o documento abre com o sumário vazio e o
# Word pergunta se deve atualizar os campos.
param([switch]$Pdf)

$pasta = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) "docs\cliente"
$arquivos = Get-ChildItem -Path $pasta -Filter *.docx | Where-Object { -not $_.Name.StartsWith("~") }
if (-not $arquivos) { Write-Output "Nenhum .docx em $pasta"; exit 0 }

$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
    foreach ($arquivo in $arquivos) {
        $doc = $word.Documents.Open($arquivo.FullName, $false, $false)
        foreach ($sumario in $doc.TablesOfContents) { $sumario.Update() }
        $doc.Fields.Update() | Out-Null
        $doc.Save()
        $paginas = $doc.ComputeStatistics(2)
        if ($Pdf) {
            $destino = [System.IO.Path]::ChangeExtension($arquivo.FullName, ".pdf")
            $doc.SaveAs2([ref]$destino, [ref]17)
        }
        $doc.Close($false)
        Write-Output ("{0}: {1} paginas" -f $arquivo.Name, $paginas)
    }
}
finally {
    $word.Quit()
}
