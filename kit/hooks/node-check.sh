# SessionStart, in shell form so it runs where Node can't: every other hook is a Node script, and
# without a node command they can't start. The secrets guard then blocks each call it covers (its
# "onFailure": "block" in hooks.json), and the rest guard nothing. Silent when Node is fine,
# so a working session's context gets nothing from it.
# shortcut: on Windows it needs Git Bash, which Git for Windows brings; with only PowerShell it fails to start.
out=$(node --version 2>/dev/null)
v=
cr=$(printf '\r')
# The last line that is a whole version, vX.Y.Z with only digits and dots once a Windows line
# ending and a prerelease or build suffix (v24.0.0-nightly…) are cut: a version manager's shim may
# print a warning first, and a later line such as "v8 flags" is not one. So v holds nothing that
# could break the JSON below.
while IFS= read -r line; do
  num=${line%"$cr"}
  num=${num%%[-+]*}
  case $num in v[0-9]*.[0-9]*.[0-9]*) case ${num#v} in *[!0-9.]*) ;; *) v=$num ;; esac ;; esac
done <<EOF
$out
EOF
major=${v#v}
major=${major%%.*}
case $major in '' | *[!0-9]*) major=0 ;; esac
[ "$major" -ge 22 ] && exit 0
found=${v:+Node.js $v, so some may not work}
printf '{"systemMessage":"Odyssey: the kit%ss hooks need Node.js 22 or later, and found %s. Install Node.js 22 or later, then start a new session, or turn the kit off with claude plugin disable oncewright."}\n' "'" "${found:-no node command, so from Claude Code 2.1.295 the secrets guard blocks every edit and shell command (an older release lets them through unguarded)}"
