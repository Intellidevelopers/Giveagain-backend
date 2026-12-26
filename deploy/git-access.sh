#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
git rev-parse --is-inside-work-tree >/dev/null
umask 077
mkdir -p "$HOME/.ssh"
key="$HOME/.ssh/giveagain_github"
if [[ ! -e "$key" ]]; then
  ssh-keygen -q -t ed25519 -N '' -f "$key" -C giveagain-readonly
fi
remote=git@github.com:Intellidevelopers/Giveagain-backend.git
opts="ssh -i $key -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes"
if ! GIT_SSH_COMMAND="$opts" git ls-remote --exit-code "$remote" refs/heads/main >/dev/null; then
  echo "Verify github.com in known_hosts and add this public key as a read-only deploy key:"
  echo https://github.com/Intellidevelopers/Giveagain-backend/settings/keys/new
  cat "$key.pub"
  exit 1
fi
git config --local core.sshCommand "$opts"
git remote set-url origin "$remote"
git config --local pull.ff only
GIT_TERMINAL_PROMPT=0 git ls-remote --exit-code origin refs/heads/main
