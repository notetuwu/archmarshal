// The names of programs, by what they do, and the other word lists the policy reads commands by. Data only:
// what each program is and what's asked of it is decided in program.rs and the files beside it.
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

pub(super) type Words = LazyLock<HashSet<&'static str>>;
macro_rules! words {
    ($s:expr) => {
        LazyLock::new(|| $s.split_whitespace().collect())
    };
}

/// Whether `name` is one of a short list of words (a list written where it's asked).
pub(super) fn one_of(list: &str, name: &str) -> bool {
    list.split_whitespace().any(|w| w == name)
}

/// Shell words that only steer what follows them.
pub(super) static KEYWORDS: Words = words!("if then else elif do while until ! { } time");
/// They do nothing outside the shell itself.
pub(super) static NOOP: Words = words!(
    ": true false exit return wait jobs fg bg unset shopt read local declare typeset ulimit umask break continue shift cls clear rem @echo chcp setlocal endlocal fi done esac sleep start-sleep date get-date pwd get-location gl whoami uname ver nproc uptime free id hostname set-strictmode history help man get-help tasklist ps get-process gps netstat lsof ss get-nettcpconnection get-command gcm which where.exe whereis type-path hash rehash"
);
/// What follows them is text, not paths (only their redirects matter).
pub(super) static TEXT: Words = words!(
    "echo printf write-host write-output write write-error write-warning write-verbose out-host oh out-null out-string format-table ft format-list fl convertto-json convertfrom-json measure-object measure select-object select sort-object group-object group get-unique where-object foreach-object foreach ? % out-default format-wide tee-object-none seq yes basename dirname"
);
/// They only read what they're given (anywhere in the chat's folders).
pub(super) static READ: Words = words!(
    "ls dir ll la cat type head tail wc sort uniq diff cmp file stat du df tree test [ [[ cut tr jq yq xxd hexdump od strings less more nl tac rev column comm md5sum sha1sum sha256sum shasum realpath readlink get-content gc get-childitem gci get-item gi test-path resolve-path split-path join-path get-filehash compare-object get-itemproperty where which command-v fd fc paste fold expand fmt pr look zcat bat exa eza cksum sum wc.exe"
);
/// They change files: only inside the copy.
pub(super) static WRITE: Words = words!(
    "mkdir md rmdir rd rm del erase cp copy xcopy robocopy mv move ren rename touch ln chmod chown chgrp icacls attrib tee truncate patch new-item ni remove-item ri copy-item cpi move-item mi rename-item rni set-content add-content ac out-file clear-content expand-archive compress-archive tee-object mklink install rsync-local dos2unix unix2dos"
);
pub(super) static DELETES: Words = words!("rm del erase rmdir rd remove-item ri rimraf");
pub(super) static COPIES: Words = words!("cp copy copy-item cpi xcopy robocopy");
/// The project's own tools: package managers, languages, build and test runners.
pub(super) static RUN: Words = words!(
    "npm pnpm yarn bun npx bunx pnpx uvx node nodejs deno tsx ts-node python python3 py pip pip3 uv poetry pytest cargo rustc go dotnet make cmake ninja gradle gradlew mvn mvnw
  tsc vite vitest jest mocha ava playwright cypress eslint prettier biome webpack rollup esbuild parcel next nuxt astro svelte-kit svelte-check tailwindcss sass postcss stylelint ruby bundle rake gem php composer
  java javac kotlinc gcc g++ cc clang clang++ nodemon http-server serve live-server sqlite3 tar unzip zip gzip gunzip 7z rimraf mkdirp cpx shx ncp concurrently wait-on kill-port start-server-and-test turbo nx lerna
  ruff black mypy flake8 pylint isort tox nox coverage pyright rustfmt gofmt golangci-lint prisma drizzle-kit sequelize knex typeorm tsup unbuild swc babel ncc pkgroll vue-tsc ng nest remix expo-doctor storybook lint-staged husky oxlint knip depcheck c8 nyc tap uvicorn gunicorn flask django-admin hypercorn streamlit alembic"
);
/// Windows programs whose switches are written /x (so "/s" there is not a path).
pub(super) static SLASH: Words = words!(
    "taskkill tasklist cmd dir del erase rd rmdir copy xcopy robocopy move ren type findstr find where timeout start tree more sort fc attrib icacls netstat mklink md mkdir"
);

pub(super) const NET: &str = "It reaches other computers over the network";
pub(super) const DEPLOY: &str = "It's a tool that publishes to a server or changes one";
pub(super) const SYSTEM: &str = "It changes the computer itself, not just the project";
pub(super) const ADMIN: &str = "It asks for administrator rights";
pub(super) const EXEC: &str = "It runs text as a command, which can't be checked";
pub(super) const WINDOW: &str = "It would open a window on your screen";
pub(super) const BYNAME: &str = "It would end every program of that name on this computer, not only what it started";
pub(super) static ASKED: LazyLock<HashMap<&'static str, &'static str>> = LazyLock::new(|| {
    let mut m = HashMap::new();
    for (why, names) in [
        (
            NET,
            "ssh scp sftp rsync ftp tftp nc ncat netcat telnet nslookup dig start-bitstransfer bitsadmin certutil gh hub glab test-netconnection tnc tracert traceroute",
        ),
        (
            DEPLOY,
            "vercel netlify netlify-cli flyctl fly wrangler firebase firebase-tools aws az gcloud gsutil kubectl helm terraform pulumi heroku railway surge ansible ansible-playbook doctl serverless cdk sam eb now gh-pages dokku render cap pm2-deploy shipit twine",
        ),
        (
            SYSTEM,
            "winget choco scoop apt apt-get dpkg yum dnf pacman brew snap msiexec reg regedit sc net net1 netsh schtasks at shutdown restart-computer stop-computer logoff format diskpart fsutil bcdedit setx wmic set-executionpolicy set-itemproperty new-itemproperty remove-itemproperty set-service stop-service start-service restart-service new-service register-scheduledtask systemctl service launchctl crontab mount umount mkfs fdisk chroot dd rustup nvm fnm volta pyenv asdf corepack sysctl useradd passwd takeown cacls dism sfc powercfg cipher vssadmin wevtutil add-mppreference set-mppreference new-netfirewallrule install-module install-package add-appxpackage pipx",
        ),
        (ADMIN, "sudo runas doas su gsudo pkexec"),
        (
            EXEC,
            "eval invoke-expression iex invoke-command icm trap mshta rundll32 regsvr32 cscript wscript osascript start-job",
        ),
        (WINDOW, "explorer open xdg-open invoke-item ii code cursor notepad msedge chrome firefox subl electron"),
        (BYNAME, "pkill killall"),
        ("It would show every setting of this computer's environment, which can hold keys", "printenv"),
    ] {
        for n in names.split(' ') {
            m.insert(n, why);
        }
    }
    m
});

/// Git: what stays on this computer and in this copy.
pub(super) static GIT_READ: Words = words!(
    "status diff log show ls-files ls-tree rev-parse rev-list describe blame grep shortlog cat-file show-ref for-each-ref merge-base diff-tree diff-index diff-files name-rev check-ignore check-attr whatchanged count-objects reflog version help var range-diff"
);
pub(super) static GIT_WRITE: Words = words!(
    "add commit branch checkout switch stash restore rm mv reset merge rebase cherry-pick revert tag init apply am format-patch clean bisect worktree config remote submodule symbolic-ref update-index notes"
);
pub(super) static GIT_NET: Words = words!(
    "push pull fetch clone ls-remote send-email request-pull svn p4 daemon credential credential-store credential-cache credential-manager archive-remote lfs-fetch bundle-remote"
);
pub(super) fn git_keys(t: &str) -> bool {
    crate::re!(
        r"(?i)^(core\.(sshcommand|fsmonitor|hookspath|editor|pager|gitproxy|askpass)|alias\.|credential\.|url\.|http\.|https\.|remote\.|protocol\.|filter\.|diff\..*\.(textconv|command)|merge\..*\.driver|gpg\.|sequence\.editor|pager\.|browser\.|include\.|includeif\.|uploadpack\.|receive\.|init\.templatedir|user\.signingkey|commit\.gpgsign)"
    )
    .is_match(&crate::code::policy::ci(t))
}
/// Values after these aren't paths (a message, a pattern).
pub(super) static GIT_TEXT: Words = words!(
    "-m --message --grep --author --committer -S -G --format --pretty --date --since --until --after --before -e --reason --onto -n --max-count -U --unified --skip -L --diff-filter --abbrev -b -B -c -t --track -u --set-upstream-to"
);

/// A name of a script or a target that publishes rather than builds.
pub(super) fn publishes(t: &str) -> bool {
    crate::re!(r"(?i)(^|[:_.-])(deploy|publish|release|ship|upload)($|[:_.-])").is_match(&crate::code::policy::ci(t))
}
/// Programs that only show something about this computer or the shell, besides READ, TEXT and NOOP.
pub(super) static LOOKS: Words = words!(
    "get-ciminstance gcim get-wmiobject gwmi get-psdrive get-volume get-item get-acl get-alias get-variable get-module get-host get-culture get-timezone systeminfo ver"
);
/// What a project's tool may be asked in plan mode: its version or help, and the package managers' local lists.
pub(super) fn asks_only(t: &str) -> bool {
    one_of("--version -v -V version --help -h help", t)
}
/// (Attended.) What may be given a value that's only known when it runs (command.rs, takes_unknown).
pub(super) static PASSES: Words = words!(
    "nohup command exec winpty nice stdbuf call builtin setsid env cross-env cross-env-shell dotenv timeout xargs bash sh zsh dash cmd powershell pwsh"
);
pub(super) static SEARCHES: Words = words!("grep egrep fgrep rg ag ack findstr select-string sls find awk gawk");
pub(super) static FILERS: Words = words!("rimraf shx cpx ncp tar unzip zip gzip gunzip 7z mkdirp sqlite3 kill-port");
/// Variables whose values don't matter here.
pub(super) fn harmless(shell: super::types::Shell, v: &str) -> bool {
    use super::types::Shell::*;
    match shell {
        Bash => one_of("? ! $ # 0 PWD _", v),
        Ps => one_of("? null true false LASTEXITCODE PWD pwd $ ^", v),
        Cmd => one_of("errorlevel cd ERRORLEVEL CD", v),
    }
}
/// The harness's tools that touch nothing outside the conversation.
pub(super) static HARMLESS_TOOLS: Words = words!(
    "Task Agent TodoWrite TaskStop TaskOutput BashOutput KillShell KillBash AskUserQuestion ExitPlanMode Skill ToolSearch"
);
