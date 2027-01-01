/bin/zsh -f <<'MO_ZIP'
set -eo pipefail
umask 077
root="$HOME:A/Library/Containers/com.miHoYo.Planet/Data/Documents"
fail() { print -u2 -- "$1"; exit 1; }
[[ -d "$root" ]] || fail '未找到 PlayCover 游戏目录，请先进入自己的岛屿。'
[[ -d "$HOME/Desktop" ]] || fail '未找到桌面目录。'
for dir in "$root" "$root"/{BlockTerrainInfo,Navmesh,SceneCache,SceneCache/SceneUgcCache}; do
  [[ ! -L "$dir" && $dir:A == "$dir" ]] || fail '请使用实际游戏目录，不能通过链接提取。'
done
for dir in "$root"/{BlockTerrainInfo,Navmesh}/Uid_<->(N); do
  [[ ! -L "$dir" ]] || fail '请使用实际玩家目录，不能通过链接提取。'
done

open=("$root"/BlockTerrainInfo/Uid_<->/2_10000030_OpenArea.bin(N.))
nav=("$root"/Navmesh/Uid_<->/navmesh_2_10000030_(-|)<->.nav(N.))
(( $#open && $#nav )) || fail '缺少开放区域或寻路文件，请回岛等地形加载完成。'
(( $#open == 1 && $#nav == 1 )) || fail '找到多组地形，请手动选择同一座岛的文件。'
[[ $open[1]:h:t == $nav[1]:h:t ]] || fail '两个目录属于不同玩家，请手动选择同一座岛的文件。'
files=("$open[1]" "$nav[1]")
for layer in Beach Cliff RiverBank Fishing SeaCatchingArea Farmland; do
  file="$open[1]:h/2_10000030_$layer.bin"
  if [[ -f "$file" && ! -L "$file" ]]; then files+=("$file"); fi
done
scenes=()
for file in "$root"/SceneCache/SceneUgcCache/*.cache(N.); do
  [[ $file:t =~ '^[0-9a-fA-F]{16}\.cache$' ]] || continue
  header=$(/usr/bin/od -An -N12 -tx1 "$file" | /usr/bin/tr -d '[:space:]')
  if [[ "$header" == 55424c4b9e96980002000000 ]]; then scenes+=("$file"); fi
done
(( $#scenes <= 1 )) || fail '有多份本岛场景缓存，请手动选择一份。'
if (( $#scenes )); then files+=("$scenes[1]"); else print '缺少场景角点，层高只能估算。'; fi

total=0
for file in "$files[@]"; do
  size=$(/usr/bin/stat -f %z "$file")
  total=$((total + size))
  (( size <= 24*1024*1024 && total <= 48*1024*1024 )) || fail '地形缓存超出导入大小限制。'
done
out="$HOME/Desktop/MoBuild-$(/bin/date +%Y%m%d-%H%M%S)-$$.zip"
[[ ! -e "$out" && ! -L "$out" ]] || fail '同名 ZIP 已存在，请稍后重试。'
ZIPOPT='' /usr/bin/zip -q -j -X -MM "$out" "$files[@]"
print -r -- "已生成 $out"
MO_ZIP
