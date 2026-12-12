import subprocess
import os
import sys
import json
import re
import urllib.request
import urllib.error

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def extract_changelog_section(version: str) -> str:
    """Extract clean editorial release notes for `version` from CHANGELOG.md."""
    changelog_path = os.path.join(ROOT_DIR, "CHANGELOG.md")
    if os.path.exists(changelog_path):
        try:
            with open(changelog_path, "r", encoding="utf-8") as f:
                content = f.read()
            pattern = re.compile(
                rf"^##\s+v?{re.escape(version)}\b[^\n]*\n(.*?)(?=^##\s+|\Z)",
                re.MULTILINE | re.DOTALL,
            )
            match = pattern.search(content)
            if match:
                body = match.group(1).strip()
                if body:
                    return f"## Exilium Switch v{version}\n\n{body}\n"
        except Exception as exc:
            print(f"Предупреждение: не удалось прочитать CHANGELOG.md: {exc}")

    return f"## Exilium Switch v{version}\n\n- Обновление приложения Exilium Switch.\n"


# 1. Чтение версии из package.json
pkg_path = os.path.join(ROOT_DIR, "package.json")
with open(pkg_path, "r", encoding="utf-8") as f:
    pkg_data = json.load(f)
version = pkg_data.get("version", "2.0.0")

print(f"=== Подготовка релиза Exilium Switch v{version} ===")

# 2. Извлечение токена GitHub из Windows Credential Manager
print("Извлечение токена GitHub из Windows Credential Manager...")
p = subprocess.Popen(["git", "credential", "fill"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
out, _ = p.communicate(input="protocol=https\nhost=github.com\n\n")
token_matches = [l.split("=", 1)[1] for l in out.splitlines() if l.startswith("password=")]
if not token_matches:
    print("ОШИБКА: Токен GitHub не найден в Windows Credential Manager!")
    sys.exit(1)

token = token_matches[0]
env = os.environ.copy()
env["GH_TOKEN"] = token
env["GITHUB_TOKEN"] = token

# 3. Сборка Vite и TypeScript
print("\n[1/3] Компиляция frontend и electron (npm run build)...")
res_build = subprocess.run(["npm.cmd", "run", "build"], cwd=ROOT_DIR, env=env)
if res_build.returncode != 0:
    print("Ошибка сборки!")
    sys.exit(res_build.returncode)

# 4. Упаковка и загрузка артефактов в GitHub Releases
print(f"\n[2/3] Упаковка (NSIS + Portable) и прямая загрузка в GitHub Releases v{version}...")
res_pub = subprocess.run([
    "npx.cmd", "electron-builder",
    "--win",
    "--publish", "always",
    "--config.directories.output=release/Versions"
], cwd=ROOT_DIR, env=env)

if res_pub.returncode != 0:
    print("Ошибка публикации electron-builder!")
    sys.exit(res_pub.returncode)

# 5. Обновление метаданных релиза (Title и Changelog) через GitHub API
print("\n[3/3] Обновление описания релиза на GitHub из CHANGELOG.md...")
release_body = extract_changelog_section(version)

try:
    tag_name = f"v{version}"
    req = urllib.request.Request(
        f"https://api.github.com/repos/nostro1337/Exilium-Switch/releases/tags/{tag_name}",
        headers={
            "Authorization": f"token {token}",
            "Accept": "application/vnd.github.v3+json",
            "User-Agent": "ExiliumReleaseScript"
        }
    )
    with urllib.request.urlopen(req) as response:
        rel_info = json.loads(response.read().decode())
        release_id = rel_info["id"]

    patch_data = json.dumps({
        "name": f"Exilium Switch v{version}",
        "body": release_body,
        "draft": False,
        "prerelease": False
    }).encode("utf-8")

    patch_req = urllib.request.Request(
        f"https://api.github.com/repos/nostro1337/Exilium-Switch/releases/{release_id}",
        data=patch_data,
        headers={
            "Authorization": f"token {token}",
            "Accept": "application/vnd.github.v3+json",
            "Content-Type": "application/json",
            "User-Agent": "ExiliumReleaseScript"
        },
        method="PATCH"
    )
    with urllib.request.urlopen(patch_req) as response:
        print("Метаданные и описание релиза успешно обновлены.")

except Exception as e:
    print(f"Предупреждение: Не удалось обновить тело релиза через API: {e}")

print(f"\nУСПЕХ: РЕЛИЗ v{version} СОБРАН И ОПУБЛИКОВАН НА GITHUB.")
