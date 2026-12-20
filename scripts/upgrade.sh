#!/usr/bin/env bash
# AIHOT · Linux / 宝塔，使用现有 Compose 项目和数据卷
set -Eeuo pipefail
umask 077
root=${AIHOT_DIR:-/opt/AIHOT}
cd "$root"
root=$(pwd -P)
[[ "$root" != / && -f .env && -f docker-compose.yml && -f package.json ]] || { echo '请检查 AIHOT 安装目录及 .env'; exit 1; }
base="$root-upgrades"
mkdir -p "$base"
exec 9>"$base/lock"
flock -n 9 || { echo '已有升级或恢复任务在运行'; exit 1; }
services=(api worker web resource-sync)
dc=(docker compose -f docker-compose.yml)
for file in docker-compose.override.yml docker-compose.override.yaml; do
  if [[ -f $file ]]; then dc+=(-f "$file"); break; fi
done
"${dc[@]}" config --quiet
db=$("${dc[@]}" ps -q db)
[[ -n $db ]] || { echo '找不到正在运行的数据库，停止升级'; exit 1; }
probe() {
  local n s id ok body
  for ((n=0;n<45;n++)); do
    ok=1
    for s in "${services[@]}"; do
      id=$("${dc[@]}" ps -q "$s") || return 1
      [[ -n $id && $(docker inspect -f '{{.State.Status}}' "$id") == running ]] || ok=0
    done
    if ((ok)) && body=$("${dc[@]}" exec -T web node -e 'fetch("http://127.0.0.1:3000/api/health",{signal:AbortSignal.timeout(4000)}).then(r=>r.json()).then(v=>{if(!v.ok||v.db!=="ok")process.exit(1);console.log("ok")}).catch(()=>process.exit(1))' 2>/dev/null) && [[ $body == ok ]]; then return 0; fi
    sleep 2
  done
  return 1
}
restore() {
  local f
  [[ -f "$dir/ready" && $(cat "$dir/db-id") == "$db" ]] || { echo '备份不完整或数据库容器已更换，停止自动恢复'; return 1; }
  mkdir -p "$dir/rejected" || return 1
  while IFS= read -r f; do
    if [[ -e "$dir/old/$f" || -L "$dir/old/$f" ]]; then
      if [[ -e $f || -L $f ]]; then mv -- "$f" "$dir/rejected/" || return 1; fi
      mv -- "$dir/old/$f" "$root/" || return 1
    elif [[ -f "$dir/new-$f" && ! -e "$dir/src/$f" && -e $f ]]; then
      mv -- "$f" "$dir/rejected/" || return 1
    fi
  done < "$dir/files"
  docker tag "aihot-backup:$stamp-api" aihot-app:latest || return 1
  "${dc[@]}" -f "$dir/previous.yml" up -d --no-build --no-deps --force-recreate "${services[@]}" || return 1
  probe || return 1
  mv "$dir/ready" "$dir/restored" || return 1
  echo "已回退源码和应用镜像。未回写数据库。备份目录 $dir"
}
if [[ ${1:-} == rollback ]]; then
  stamp=$(cat "$base/latest")
  [[ $stamp =~ ^[0-9]{8}-[0-9]{6}-[0-9]+$ ]] || exit 1
  dir="$base/$stamp"
  restore
  exit 0
fi
[[ $# == 0 ]] || { echo '仅支持无参数升级或 rollback'; exit 1; }
stamp="$(date +%Y%m%d-%H%M%S)-$$"
dir="$base/$stamp"
mkdir "$dir" "$dir/old"
echo "备份目录 $dir"
echo '1/5 获取公开仓库 main'
git -c http.version=HTTP/1.1 clone --depth 1 --single-branch -b main https://github.com/52fenxiangba/AIHOT.git "$dir/src"
rev=$(cd "$dir/src" && git rev-parse HEAD)
echo "$rev" > "$dir/revision"
if docker image inspect "aihot-app:$rev" >/dev/null 2>&1; then
  same=1
  for s in "${services[@]}"; do
    id=$("${dc[@]}" ps -q "$s")
    [[ -n $id && $(docker inspect -f '{{.Image}}' "$id") == $(docker image inspect -f '{{.Id}}' "aihot-app:$rev") ]] || same=0
  done
  if ((same)) && probe; then
    echo "已是最新版本 $rev"
    [[ $dir == "$base/$stamp" && -d "$dir/src/.git" ]] && rm -rf -- "$dir/src"
    exit 0
  fi
fi
for f in apps assets database industry modules packages scripts site package.json package-lock.json tsconfig.base.json Dockerfile .dockerignore README.md; do
  [[ -e "$dir/src/$f" && ! -L "$dir/src/$f" ]] || { echo "缺少 $f"; exit 1; }
  echo "$f" >> "$dir/files"
  if [[ ! -e $f && ! -L $f ]]; then touch "$dir/new-$f"; fi
done
echo "2/5 构建 $rev，原服务继续运行"
docker build -t "aihot-app:$rev" "$dir/src"
echo '3/5 备份当前镜像、配置与 PostgreSQL'
echo "$db" > "$dir/db-id"
cp -p .env docker-compose.yml "$dir/"
echo 'services:' > "$dir/previous.yml"
for s in "${services[@]}"; do
  id=$("${dc[@]}" ps -a -q "$s")
  [[ -n $id ]] || { echo "缺少原容器 $s，请确认安装的是完整版本"; exit 1; }
  [[ $(docker inspect -f '{{.Config.Image}}' "$id") =~ ^(aihot-app(:latest)?|aihot-backup:.+)$ ]] || { echo "自定义镜像 $s 请人工核对"; exit 1; }
  docker tag "$(docker inspect -f '{{.Image}}' "$id")" "aihot-backup:$stamp-$s"
  printf '  %s:\n    image: aihot-backup:%s-%s\n' "$s" "$stamp" "$s" >> "$dir/previous.yml"
done
"${dc[@]}" exec -T db pg_dump -U aihot -d aihot -Fc > "$dir/database.dump"
[[ -s "$dir/database.dump" ]]
"${dc[@]}" exec -T db pg_restore -l < "$dir/database.dump" > "$dir/database.list"
[[ -s "$dir/database.list" ]]
echo '4/5 执行增量迁移'
printf 'services:\n  setup:\n    image: aihot-app:%s\n' "$rev" > "$dir/migrate.yml"
"${dc[@]}" -f "$dir/migrate.yml" run --rm --no-deps -T setup node scripts/migrate.ts
touch "$dir/ready"
on_exit() {
  local code=$?
  trap - EXIT INT TERM
  if ((code != 0)); then
    echo "升级失败，正在回退应用。备份 $dir"
    restore || echo "自动回退未完成，请检查 $dir 和 docker compose logs --tail=80"
    exit "$code"
  fi
}
trap on_exit EXIT
trap 'exit 130' INT TERM
echo '5/5 切换源码及服务，等待健康检查'
while IFS= read -r f; do
  if [[ -e $f || -L $f ]]; then mv -- "$f" "$dir/old/"; fi
  mv -- "$dir/src/$f" "$root/"
done < "$dir/files"
docker tag "aihot-app:$rev" aihot-app:latest
"${dc[@]}" up -d --no-build --no-deps --force-recreate "${services[@]}"
for s in "${services[@]}"; do
  id=$("${dc[@]}" ps -q "$s")
  [[ -n $id && $(docker inspect -f '{{.Image}}' "$id") == $(docker image inspect -f '{{.Id}}' "aihot-app:$rev") ]]
done
probe
echo "$stamp" > "$dir/latest"
mv "$dir/latest" "$base/latest"
trap - EXIT INT TERM
echo "升级成功 $rev · 健康检查通过 · 备份 $dir"
