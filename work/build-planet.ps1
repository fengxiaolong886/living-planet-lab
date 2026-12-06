$Template = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'planet-page.html')
$Styles = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'planet.css')
$CoreScripts = @('planet-world.js', 'planet-ecology.js', 'planet-training.js', 'planet-training-experiment.js') | ForEach-Object {
    Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot $_)
}
$BrowserScripts = @('planet-render.js', 'planet-app.js', 'planet-training-ui.js') | ForEach-Object {
    Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot $_)
}
$Scripts = "`n/* PLANET_CORE_BEGIN */`n$($CoreScripts -join "`n")`n/* PLANET_CORE_END */`n$($BrowserScripts -join "`n")`n"
$Page = $Template.Replace('/* PLANET_STYLES */', "`n$Styles`n").Replace('/* PLANET_SCRIPTS */', $Scripts)
$OutputPath = Join-Path (Split-Path -Parent $PSScriptRoot) 'outputs/AI生命星球.html'
[System.IO.File]::WriteAllText($OutputPath, $Page, [System.Text.UTF8Encoding]::new($false))
