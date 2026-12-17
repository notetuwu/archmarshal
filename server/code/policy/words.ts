// The names of programs, by what they do, and the other word lists the policy reads commands by. Data only:
// what each program is and what's asked of it is decided in program.ts and the files beside it.

/** A list of words as a set. Each list is made once and kept: the same lists are asked for on every command, and
 *  none of them is ever changed. */
const made = new Map<string, Set<string>>();
export const set = (s: string): Set<string> => {
  let words = made.get(s);
  if (!words) made.set(s, (words = new Set(s.split(/\s+/).filter(Boolean))));
  return words;
};

/** Shell words that only steer what follows them. */
export const KEYWORDS = set("if then else elif do while until ! { } time");
/** They do nothing outside the shell itself. */
export const NOOP = set(
  ": true false exit return wait jobs fg bg unset shopt read local declare typeset ulimit umask break continue shift cls clear rem @echo chcp setlocal endlocal fi done esac sleep start-sleep date get-date pwd get-location gl whoami uname ver nproc uptime free id hostname set-strictmode history help man get-help tasklist ps get-process gps netstat lsof ss get-nettcpconnection get-command gcm which where.exe whereis type-path hash rehash",
);
/** What follows them is text, not paths (only their redirects matter). */
export const TEXT = set(
  "echo printf write-host write-output write write-error write-warning write-verbose out-host oh out-null out-string format-table ft format-list fl convertto-json convertfrom-json measure-object measure select-object select sort-object group-object group get-unique where-object foreach-object foreach ? % out-default format-wide tee-object-none seq yes basename dirname",
);
/** They only read what they're given (anywhere in the chat's folders). */
export const READ = set(
  "ls dir ll la cat type head tail wc sort uniq diff cmp file stat du df tree test [ [[ cut tr jq yq xxd hexdump od strings less more nl tac rev column comm md5sum sha1sum sha256sum shasum realpath readlink get-content gc get-childitem gci get-item gi test-path resolve-path split-path join-path get-filehash compare-object get-itemproperty where which command-v fd fc paste fold expand fmt pr look zcat bat exa eza cksum sum wc.exe",
);
/** They change files: only inside the copy. */
export const WRITE = set(
  "mkdir md rmdir rd rm del erase cp copy xcopy robocopy mv move ren rename touch ln chmod chown chgrp icacls attrib tee truncate patch new-item ni remove-item ri copy-item cpi move-item mi rename-item rni set-content add-content ac out-file clear-content expand-archive compress-archive tee-object mklink install rsync-local dos2unix unix2dos",
);
export const DELETES = set("rm del erase rmdir rd remove-item ri rimraf");
export const COPIES = set("cp copy copy-item cpi xcopy robocopy");
/** The project's own tools: package managers, languages, build and test runners. */
export const RUN =
  set(`npm pnpm yarn bun npx bunx pnpx uvx node nodejs deno tsx ts-node python python3 py pip pip3 uv poetry pytest cargo rustc go dotnet make cmake ninja gradle gradlew mvn mvnw
  tsc vite vitest jest mocha ava playwright cypress eslint prettier biome webpack rollup esbuild parcel next nuxt astro svelte-kit svelte-check tailwindcss sass postcss stylelint ruby bundle rake gem php composer
  java javac kotlinc gcc g++ cc clang clang++ nodemon http-server serve live-server sqlite3 tar unzip zip gzip gunzip 7z rimraf mkdirp cpx shx ncp concurrently wait-on kill-port start-server-and-test turbo nx lerna
  ruff black mypy flake8 pylint isort tox nox coverage pyright rustfmt gofmt golangci-lint prisma drizzle-kit sequelize knex typeorm tsup unbuild swc babel ncc pkgroll vue-tsc ng nest remix expo-doctor storybook lint-staged husky oxlint knip depcheck c8 nyc tap uvicorn gunicorn flask django-admin hypercorn streamlit alembic`);
/** Windows programs whose switches are written /x (so "/s" there is not a path). */
export const SLASH = set(
  "taskkill tasklist cmd dir del erase rd rmdir copy xcopy robocopy move ren type findstr find where timeout start tree more sort fc attrib icacls netstat mklink md mkdir",
);

export const NET = "It reaches other computers over the network",
  DEPLOY = "It's a tool that publishes to a server or changes one",
  SYSTEM = "It changes the computer itself, not just the project",
  ADMIN = "It asks for administrator rights",
  EXEC = "It runs text as a command, which can't be checked",
  WINDOW = "It would open a window on your screen",
  BYNAME = "It would end every program of that name on this computer, not only what it started";
export const ASKED = new Map<string, string>();
for (const [why, names] of [
  [
    NET,
    "ssh scp sftp rsync ftp tftp nc ncat netcat telnet nslookup dig start-bitstransfer bitsadmin certutil gh hub glab test-netconnection tnc tracert traceroute",
  ],
  [
    DEPLOY,
    "vercel netlify netlify-cli flyctl fly wrangler firebase firebase-tools aws az gcloud gsutil kubectl helm terraform pulumi heroku railway surge ansible ansible-playbook doctl serverless cdk sam eb now gh-pages dokku render cap pm2-deploy shipit twine",
  ],
  [
    SYSTEM,
    "winget choco scoop apt apt-get dpkg yum dnf pacman brew snap msiexec reg regedit sc net net1 netsh schtasks at shutdown restart-computer stop-computer logoff format diskpart fsutil bcdedit setx wmic set-executionpolicy set-itemproperty new-itemproperty remove-itemproperty set-service stop-service start-service restart-service new-service register-scheduledtask systemctl service launchctl crontab mount umount mkfs fdisk chroot dd rustup nvm fnm volta pyenv asdf corepack sysctl useradd passwd takeown cacls dism sfc powercfg cipher vssadmin wevtutil add-mppreference set-mppreference new-netfirewallrule install-module install-package add-appxpackage pipx",
  ],
  [ADMIN, "sudo runas doas su gsudo pkexec"],
  [
    EXEC,
    "eval invoke-expression iex invoke-command icm trap mshta rundll32 regsvr32 cscript wscript osascript start-job",
  ],
  [WINDOW, "explorer open xdg-open invoke-item ii code cursor notepad msedge chrome firefox subl electron"],
  [BYNAME, "pkill killall"],
  ["It would show every setting of this computer's environment, which can hold keys", "printenv"],
] as const)
  for (const n of names.split(" ")) ASKED.set(n, why);

/** Git: what stays on this computer and in this copy. */
export const GIT_READ = set(
  "status diff log show ls-files ls-tree rev-parse rev-list describe blame grep shortlog cat-file show-ref for-each-ref merge-base diff-tree diff-index diff-files name-rev check-ignore check-attr whatchanged count-objects reflog version help var range-diff",
);
export const GIT_WRITE = set(
  "add commit branch checkout switch stash restore rm mv reset merge rebase cherry-pick revert tag init apply am format-patch clean bisect worktree config remote submodule symbolic-ref update-index notes",
);
export const GIT_NET = set(
  "push pull fetch clone ls-remote send-email request-pull svn p4 daemon credential credential-store credential-cache credential-manager archive-remote lfs-fetch bundle-remote",
);
export const GIT_KEYS =
  /^(core\.(sshcommand|fsmonitor|hookspath|editor|pager|gitproxy|askpass)|alias\.|credential\.|url\.|http\.|https\.|remote\.|protocol\.|filter\.|diff\..*\.(textconv|command)|merge\..*\.driver|gpg\.|sequence\.editor|pager\.|browser\.|include\.|includeif\.|uploadpack\.|receive\.|init\.templatedir|user\.signingkey|commit\.gpgsign)/i;
/** Values after these aren't paths (a message, a pattern). */
export const GIT_TEXT = set(
  "-m --message --grep --author --committer -S -G --format --pretty --date --since --until --after --before -e --reason --onto -n --max-count -U --unified --skip -L --diff-filter --abbrev -b -B -c -t --track -u --set-upstream-to",
);

/** A name of a script or a target that publishes rather than builds. */
export const PUBLISHES = /(^|[:_.-])(deploy|publish|release|ship|upload)($|[:_.-])/i;
/** Programs that only show something about this computer or the shell, besides READ, TEXT and NOOP. */
export const LOOKS = set(
  "get-ciminstance gcim get-wmiobject gwmi get-psdrive get-volume get-item get-acl get-alias get-variable get-module get-host get-culture get-timezone systeminfo ver",
);
/** What a project's tool may be asked in plan mode: its version or help, and the package managers' local lists. */
export const ASKS_ONLY = /^(--version|-v|-V|version|--help|-h|help)$/;
/** (Attended.) What may be given a value that's only known when it runs (command.ts, takesUnknown). */
export const PASSES = set(
  "nohup command exec winpty nice stdbuf call builtin setsid env cross-env cross-env-shell dotenv timeout xargs bash sh zsh dash cmd powershell pwsh",
);
export const SEARCHES = set("grep egrep fgrep rg ag ack findstr select-string sls find awk gawk");
export const FILERS = set("rimraf shx cpx ncp tar unzip zip gzip gunzip 7z mkdirp sqlite3 kill-port");
/** Variables whose values don't matter here. */
export const HARMLESS = {
  bash: set("? ! $ # 0 PWD _"),
  ps: set("? null true false LASTEXITCODE PWD pwd $ ^"),
  cmd: set("errorlevel cd ERRORLEVEL CD"),
};
/** The harness's tools that touch nothing outside the conversation. */
export const HARMLESS_TOOLS = set(
  "Task Agent TodoWrite TaskStop TaskOutput BashOutput KillShell KillBash AskUserQuestion ExitPlanMode Skill ToolSearch",
);
