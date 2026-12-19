$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [Text.Encoding]::UTF8
$paths = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
$used = @()
function Add-DiskChain($path) {
    while ($path -and $script:used -notcontains $path) {
        $script:used += $path
        $path = (Get-VHD -Path $path).ParentPath
    }
}
# Inventaire Hyper-V, y compris les lecteurs DVD et les disques parents.
$services = @(Get-Service)
if ($services.Name -contains 'vmms') {
    foreach ($vm in @(Get-VM)) {
        $used += @(Get-VMDvdDrive -VM $vm).Path
        foreach ($disk in @(Get-VMHardDiskDrive -VM $vm)) {
            Add-DiskChain $disk.Path
        }
        foreach ($snap in @(Get-VMSnapshot -VM $vm)) {
            $used += @(Get-VMDvdDrive -VMSnapshot $snap).Path
            foreach ($disk in @(Get-VMHardDiskDrive -VMSnapshot $snap)) { Add-DiskChain $disk.Path }
        }
    }
}
# Sans inventaire fiable de ces hyperviseurs, ne rien proposer.
if ((@(Get-Process).ProcessName -match '^(qemu-system|VirtualBox|VBox|vmware|vmplayer)') -or
    ($services.Name -match '^(VMware|VMAuthd|VBox|VMUSB)') -or
    (Test-Path 'HKLM:\SOFTWARE\Oracle\VirtualBox') -or
    (Test-Path 'HKLM:\SOFTWARE\VMware, Inc.') -or
    (Test-Path -LiteralPath (Join-Path $HOME '.VirtualBox\VirtualBox.xml'))) { exit 2 }
$result = @(foreach ($path in $paths) {
    try {
        if ([IO.Path]::GetFileName($path) -in @('ext4.vhdx','docker_data.vhdx','docker-desktop.vhdx')) { throw 'WSL' }
        $type = switch ([IO.Path]::GetExtension($path)) {
            '.iso' { 'ISO' }
            '.img' { 'ISO' }
            '.vhd' { 'VHD' }
            '.vhdx' { 'VHDX' }
            default { throw 'type' }
        }
        $d = @(Get-DiskImage -ImagePath $path -StorageType $type)
        ($d.Count -eq 1 -and $d[0].Attached -eq $false -and $used -notcontains $path)
    } catch { $false }
})
ConvertTo-Json -InputObject $result -Compress
