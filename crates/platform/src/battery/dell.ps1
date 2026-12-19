$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'La configuration du BIOS Dell exige les droits administrateur.'
}
$ns = 'root/dcim/sysman/biosattributes'
function Read-ChargeAttribute($class, $name) {
    $items = @(Get-WmiObject -Namespace $ns -Class $class -Filter "AttributeName='$name'")
    if ($items.Count -ne 1 -or $items[0].ReadOnly -ne $false) { throw "Attribut Dell indisponible : $name" }
    return $items[0]
}
function Read-ChargeInteger($name) {
    $a = Read-ChargeAttribute IntegerAttribute $name
    return @{min=$a.LowerBound; max=$a.UpperBound; step=$a.ScalarIncrement; value=$a.CurrentValue}
}
function Read-Charge {
    $m = Read-ChargeAttribute EnumerationAttribute PrimaryBattChargeCfg
    if ($m.PossibleValue -cnotcontains 'Custom' -or $m.PossibleValue -cnotcontains 'Standard') { throw 'Modes Dell indisponibles' }
    return @{mode=$m.CurrentValue; start=(Read-ChargeInteger CustomChargeStart); stop=(Read-ChargeInteger CustomChargeStop)}
}
$iface = @(Get-WmiObject -Namespace $ns -Class BIOSAttributeInterface)
if ($iface.Count -ne 1 -or !$iface[0].PSBase.Methods['SetAttributes']) { throw 'Interface Dell indisponible' }
$data = Read-Charge
if ($env:CP_MODE) {
    if ($env:CP_MODE -cnotin @('Custom','Standard')) { throw 'Mode Dell invalide' }
    if ($env:CP_EXPECT -ceq 'Standard' -and $data.mode -cne 'Standard') { throw 'Le mode Dell a change' }
    if ($env:CP_EXPECT -ceq 'Custom' -and ($data.mode -cne 'Custom' -or
        $data.start.value -ne [int]$env:CP_OLD_START -or $data.stop.value -ne [int]$env:CP_OLD_STOP)) {
        throw 'Les seuils Dell ont change'
    }
    $names = [string[]]@('PrimaryBattChargeCfg')
    $values = [string[]]@($env:CP_MODE)
    if ($env:CP_MODE -ceq 'Custom') {
        $names += 'CustomChargeStart','CustomChargeStop'
        $values += $env:CP_START,$env:CP_STOP
    }
    $r = $iface[0].SetAttributes(0,0,0,$names.Count,$names,$values)
    if ($null -eq $r.Status -or $r.Status -ne 0) { throw "Refus du BIOS Dell ($($r.Status))" }
    $data = Read-Charge
}
$data | ConvertTo-Json -Compress -Depth 3
