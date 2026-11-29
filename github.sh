#!/bin/bash
# Gives agent hosts GitHub access as you, through your own GitHub App. Hosts
# get tokens that expire after 8 hours. The refresh token that mints them stays
# in this Mac's Keychain.
#   github.sh login        once per Mac: set up the app and sign in
#   github.sh add HOST     agent.sh runs this
#   github.sh remove HOST
#   github.sh refresh      launchd runs this every 4 hours
set -eu
cd "$(dirname "$0")"
# launchd starts this with a bare PATH, and jq comes from Homebrew
PATH=~/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH
[ "$(uname)" = Darwin ] || { echo "github.sh runs on a Mac" >&2; exit 1; }

dir=~/.config/agent-github
hosts=$dir/hosts
label=dotfiles.agent-github
plist=~/Library/LaunchAgents/$label.plist
mkdir -p "$dir"
touch "$hosts"

get() { security find-generic-password -s agent-github -a "$1" -w 2>/dev/null; }
# Through security's stdin, so the value never shows in the process list
put() { printf 'add-generic-password -U -s agent-github -a %s -w %s\n' "$1" "$2" | security -i >/dev/null; }
# The body comes from stdin for the same reason
post() { curl -fsS -X POST -H 'Accept: application/json' -d @- "$1"; }

token() {
  # Each refresh replaces the refresh token, so two at once would break the chain
  until shlock -f "$dir/lock" -p $$; do sleep 1; done
  trap 'rm -f "$dir/lock"' EXIT
  local cid rt r
  if ! cid=$(get client-id) || ! rt=$(get refresh-token); then
    echo "Not signed in. Run: $PWD/github.sh login" >&2
    exit 1
  fi
  r=$(printf 'client_id=%s&grant_type=refresh_token&refresh_token=%s' "$cid" "$rt" |
    post https://github.com/login/oauth/access_token)
  [ "$(jq -r '.refresh_token // empty' <<<"$r")" ] ||
    { echo "Refresh failed: $(jq -r .error <<<"$r"). Run: $PWD/github.sh login" >&2; exit 1; }
  put refresh-token "$(jq -r .refresh_token <<<"$r")"
  rm -f "$dir/lock"
  trap - EXIT
  jq -r .access_token <<<"$r"
}

push() {
  printf '%s\n' "$1" | ssh -o BatchMode=yes -o ConnectTimeout=5 "$2" gh auth login --with-token
}

login() {
  if ! get client-id >/dev/null; then
    read -rp "GitHub account or org whose repos agents work on: " owner
    read -rp "Is $owner an org? [y/N] " org
    base=https://github.com/settings/apps/new
    case $org in [yY]*) base=https://github.com/organizations/$owner/settings/apps/new ;; esac
    # Metadata read comes with every app. No administration or workflows, so
    # agents can't change repo settings, branch protection or Actions files
    url="$base?name=$owner-agents&url=https://github.com/$owner&public=false&contents=write&pull_requests=write&issues=write&actions=read&checks=read&statuses=read"
    cat <<EOF
Create the app at the page that opens. Change the name if it's taken. Under
"Identifying and authorizing users", check "Enable Device Flow" and keep
"Expire user authorization tokens" checked. Then Create GitHub App, and on its
page, Install App on $owner. An org owner has to do this for an org.
$url
EOF
    open "$url"
    read -rp 'Paste the Client ID from the app page: ' cid
    put client-id "$cid"
  fi
  cid=$(get client-id)
  r=$(printf 'client_id=%s' "$cid" | post https://github.com/login/device/code)
  echo "Sign in and enter $(jq -r .user_code <<<"$r"):"
  jq -r .verification_uri <<<"$r"
  open "$(jq -r .verification_uri <<<"$r")"
  interval=$(jq -r .interval <<<"$r")
  device_code=$(jq -r .device_code <<<"$r")
  while :; do
    sleep "$interval"
    t=$(printf 'client_id=%s&device_code=%s&grant_type=urn:ietf:params:oauth:grant-type:device_code' "$cid" "$device_code" |
      post https://github.com/login/oauth/access_token)
    case $(jq -r '.error // empty' <<<"$t") in
      authorization_pending) ;;
      slow_down) interval=$((interval + 5)) ;;
      "") break ;;
      *) echo "Sign-in failed: $(jq -r .error_description <<<"$t")" >&2; exit 1 ;;
    esac
  done
  [ "$(jq -r '.refresh_token // empty' <<<"$t")" ] ||
    { echo 'No refresh token. Check "Expire user authorization tokens" in the app settings.' >&2; exit 1; }
  put refresh-token "$(jq -r .refresh_token <<<"$t")"

  cat >"$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key><array><string>$PWD/github.sh</string><string>refresh</string></array>
  <key>StartInterval</key><integer>14400</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/agent-github.log</string>
</dict></plist>
EOF
  launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$plist"
  echo "Signed in. Hosts added with agent.sh get a fresh token every 4 hours."
}

case ${1:-} in
  login) login ;;
  add)
    host=${2:?usage: github.sh add HOST}
    grep -qxF "$host" "$hosts" || echo "$host" >>"$hosts"
    if ! get refresh-token >/dev/null; then
      echo "No GitHub access for $host yet. To give it, run: $PWD/github.sh login"
      exit 0
    fi
    t=$(token)
    push "$t" "$host"
    ;;
  remove)
    host=${2:?usage: github.sh remove HOST}
    grep -vxF "$host" "$hosts" >"$hosts.new" || true
    mv "$hosts.new" "$hosts"
    ;;
  refresh)
    t=$(token)
    while read -r host; do
      push "$t" "$host" </dev/null || echo "$(date): couldn't reach $host" >&2
    done <"$hosts"
    ;;
  *) sed -n '5,8p' "$0" >&2; exit 1 ;;
esac
