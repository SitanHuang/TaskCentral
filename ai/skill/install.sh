#!/bin/sh
# Installs the TaskCentral skill for Claude Code and Codex, along with the
# taskcentral command. Run it with TC_TOKEN set to a token from Settings, AI
# integration:
#
#   curl -fsSL {{PUBLIC_URL}}/api/skill/install.sh | TC_TOKEN=tc_... sh
set -e

base='{{PUBLIC_URL}}'
config="${XDG_CONFIG_HOME:-$HOME/.config}/taskcentral"
mkdir -p "$config"
printf '%s\n' "$base" > "$config/url"
if [ -n "$TC_TOKEN" ]; then
  (umask 077; printf '%s\n' "$TC_TOKEN" > "$config/token")
elif [ ! -s "$config/token" ]; then
  echo "Set TC_TOKEN to a token from TaskCentral, Settings, AI integration." >&2
  exit 2
fi

installed=
for home in "$HOME/.claude" "${CODEX_HOME:-$HOME/.codex}"; do
  [ -d "$home" ] || continue
  dir="$home/skills/taskcentral"
  mkdir -p "$dir"
  curl -fsSL "$base/api/skill/SKILL.md" -o "$dir/SKILL.md"
  curl -fsSL "$base/api/skill/taskcentral" -o "$dir/taskcentral"
  chmod +x "$dir/taskcentral"
  echo "Installed the skill in $dir"
  installed=${installed:-$dir}
done

if [ -z "$installed" ]; then
  echo "Neither ~/.claude nor ~/.codex was found, and so only the token was saved." >&2
  exit 1
fi

mkdir -p "$HOME/.local/bin"
ln -sf "$installed/taskcentral" "$HOME/.local/bin/taskcentral"
echo "Linked $HOME/.local/bin/taskcentral"
"$installed/taskcentral" now | head -n 3
