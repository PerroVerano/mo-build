& {
  $ErrorActionPreference = 'Stop'
  $root = Join-Path $env:USERPROFILE 'AppData\LocalLow\miHoYo\星布谷地'
  $desktop = Join-Path $env:USERPROFILE 'Desktop'
  if ($env:OS -eq 'Windows_NT') { $desktop = [Environment]::GetFolderPath('DesktopDirectory') }
  if (!(Test-Path -LiteralPath $root -PathType Container)) { throw '未找到游戏目录，请先进入自己的岛屿。' }
  if (!(Test-Path -LiteralPath $desktop -PathType Container)) { throw '未找到桌面目录。' }
  foreach ($path in $root, "$root\BlockTerrainInfo", "$root\Navmesh", "$root\SceneCache", "$root\SceneCache\SceneUgcCache") {
    if ((Test-Path -LiteralPath $path) -and (Get-Item -LiteralPath $path -Force).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
      throw '请使用实际游戏目录，不能通过链接提取。'
    }
  }

  function Get-IslandFiles($folder, $pattern) {
    $path = Join-Path $root $folder
    if (!(Test-Path -LiteralPath $path -PathType Container)) { return }
    foreach ($dir in Get-ChildItem -LiteralPath $path -Directory) {
      if ($dir.Name -notmatch '^Uid_[0-9]+$' -or $dir.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) { continue }
      Get-ChildItem -LiteralPath $dir.FullName -File | Where-Object {
        $_.Name -match $pattern -and !$_.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)
      }
    }
  }
  $tiles = @(Get-IslandFiles 'BlockTerrainInfo' '^2_10000030_(OpenArea|Beach|Cliff|RiverBank|Fishing|SeaCatchingArea|Farmland)\.bin$')
  $open = @($tiles | Where-Object { $_.Name -eq '2_10000030_OpenArea.bin' })
  $nav = @(Get-IslandFiles 'Navmesh' '^navmesh_2_10000030_-?[0-9]+\.nav$')
  if (!$open.Count -or !$nav.Count) { throw '缺少开放区域或寻路文件，请回岛等地形加载完成。' }
  if ($open.Count -ne 1 -or $nav.Count -ne 1) { throw '找到多组地形，请手动选择同一座岛的文件。' }
  if ($open[0].Directory.Name -ne $nav[0].Directory.Name) { throw '两个目录属于不同玩家，请手动选择同一座岛的文件。' }
  $tiles = @($tiles | Where-Object { $_.Directory.Name -eq $open[0].Directory.Name })

  $sceneDir = Join-Path $root 'SceneCache\SceneUgcCache'
  $scenes = @()
  if (Test-Path -LiteralPath $sceneDir -PathType Container) {
    foreach ($file in Get-ChildItem -LiteralPath $sceneDir -File) {
      if ($file.Name -notmatch '^[a-f0-9]{16}\.cache$' -or $file.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) { continue }
      $stream = [IO.File]::OpenRead($file.FullName)
      try {
        $header = New-Object byte[] 12
        if ($stream.Read($header, 0, 12) -eq 12 -and [BitConverter]::ToString($header) -eq '55-42-4C-4B-9E-96-98-00-02-00-00-00') {
          $scenes += $file
        }
      } finally { $stream.Dispose() }
    }
  }
  if ($scenes.Count -gt 1) { throw '有多份本岛场景缓存，请手动选择一份。' }
  if (!$scenes.Count) { Write-Warning '缺少场景角点，层高只能估算。' }
  $files = $tiles + $nav + $scenes
  $sizes = $files | Measure-Object -Property Length -Maximum -Sum
  if ($sizes.Maximum -gt 24MB -or $sizes.Sum -gt 48MB) { throw '地形缓存超出导入大小限制。' }
  $out = Join-Path $desktop "MoBuild-$(Get-Date -Format yyyyMMdd-HHmmss-fff).zip"
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::Open($out, 'Create')
  try {
    foreach ($file in $files) {
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, $file.Name)
    }
  } finally { $zip.Dispose() }
  Write-Output "已生成 $out"
}
