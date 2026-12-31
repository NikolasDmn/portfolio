// Keyboard nav + statusbar clock, shared by every page.
// Page-specific rendering is picked by <body data-page="...">.

const PAGES = { "1": "/", "2": "/experience", "3": "/repos" };

document.addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea") || e.ctrlKey || e.metaKey || e.altKey) return;
  const pane = document.querySelector(".pane-scroll");
  if (PAGES[e.key]) location.href = PAGES[e.key];
  else if (e.key === "j") pane?.scrollBy({ top: 60 });
  else if (e.key === "k") pane?.scrollBy({ top: -60 });
  else if (e.key === "g") pane?.scrollTo({ top: 0 });
  else if (e.key === "G") pane?.scrollTo({ top: pane.scrollHeight });
});

// theme: html[data-theme] is set pre-CSS by the inline head script; this
// keeps the button label and localStorage in sync
const themeBtn = document.getElementById("themetoggle");
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  localStorage.setItem("theme", t);
  if (themeBtn) themeBtn.textContent = t === "dark" ? "[light]" : "[dark]";
}
applyTheme(document.documentElement.dataset.theme || "dark");

// animate the swap as a terminal repaint where the browser supports it
function switchTheme(t) {
  if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.startViewTransition(() => applyTheme(t));
  } else {
    applyTheme(t);
  }
}
themeBtn?.addEventListener("click", () =>
  switchTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark")
);

function tickClock() {
  const el = document.getElementById("clock");
  if (!el) return;
  const d = new Date();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  el.textContent = `utc ${hh}:${mm}`;
}
tickClock();
setInterval(tickClock, 15_000);

function esc(s) {
  const div = document.createElement("div");
  div.textContent = s ?? "";
  return div.innerHTML;
}

function daysAgo(iso) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

async function fetchJson(url) {
  const res = await fetch(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `${url} returned ${res.status}`);
  return body;
}

// one timeline entry: a job, a degree or a project
function entryHtml(e) {
  const role = e.url ? `<a href="${esc(e.url)}">${esc(e.role)}</a>` : esc(e.role);
  return `
      <div class="entry${/present|now/i.test(e.period) ? " current" : ""}">
        <div class="entry-head">
          <span class="role">${role}</span>
          <span class="period">${esc(e.period)}</span>
        </div>
        <div><span class="org">${esc(e.org)}</span>${e.location ? ` <span class="loc">· ${esc(e.location)}</span>` : ""}</div>
        ${e.summary ? `<div class="dim">${esc(e.summary)}</div>` : ""}
        ${e.bullets?.length ? `<ul>${e.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
        ${e.tech?.length ? `<div class="tech">${e.tech.map((t) => `<span>${esc(t)}</span>`).join(" ")}</div>` : ""}
      </div>`;
}

async function renderExperience(root) {
  try {
    const data = await fetchJson("/api/experience");
    const section = (title, body) => `<section><h2>${title}</h2>${body}</section>`;
    const rows = (list, key, value) =>
      `<dl class="kv wide">${list.map((i) => `<dt>${esc(i[key])}</dt><dd>${esc(i[value])}</dd>`).join("")}</dl>`;
    // every section after the jobs is optional in experience.toml
    root.innerHTML = [
      `<section>${data.entry.map(entryHtml).join("")}</section>`,
      data.education && section("education", data.education.map(entryHtml).join("")),
      data.project && section("projects", data.project.map((p) => entryHtml({ period: "", ...p })).join("")),
      data.skill && section("skills", rows(data.skill, "name", "items")),
      data.seminar && section("seminars and workshops", rows(data.seminar, "org", "title")),
    ]
      .filter(Boolean)
      .join("");
  } catch (err) {
    root.innerHTML = `<p class="notice err">error: ${esc(err.message)}</p>`;
  }
}

// profile.toml: single editable source for name/about/facts/links
let PROFILE = null;
const profileReady = fetchJson("/api/profile")
  .then((p) => (PROFILE = p))
  .catch((err) => {
    PROFILE = null;
    return err;
  });

function linkHref(key, value) {
  return key === "email" ? `mailto:${value}` : value;
}
function linkLabel(key, value) {
  return key === "email" ? value : value.replace(/^https?:\/\//, "");
}

async function renderAbout() {
  const err = await profileReady;
  const text = document.getElementById("about-text");
  if (!PROFILE) {
    text.innerHTML = `<p class="notice err">error: ${esc(err?.message || "cannot load profile")}</p>`;
    return;
  }
  text.innerHTML = (PROFILE.about || []).map((p) => `<p>${esc(p)}</p>`).join("");
  document.getElementById("about-facts").innerHTML = Object.entries({
    name: PROFILE.name,
    ...(PROFILE.facts || {}),
  })
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(String(v))}</dd>`)
    .join("");
  document.getElementById("contact-links").innerHTML = Object.entries(PROFILE.links || {})
    .map(
      ([k, v]) =>
        `<dt>${esc(k)}</dt><dd><a href="${esc(linkHref(k, v))}">${esc(linkLabel(k, v))}</a></dd>`
    )
    .join("");
}

async function renderRepos(root) {
  try {
    const data = await fetchJson("/api/repos");
    if (!data.repos.length) {
      root.innerHTML = `<p class="notice">no pinned repositories on github.com/${esc(data.user)}</p>`;
      return;
    }
    root.innerHTML = data.repos
      .map(
        (r) => `
      <div class="repo">
        <div class="repo-head">
          <a href="${esc(r.url)}">${esc(r.name)}</a>
          <span class="repo-meta">${
            r.language
              ? `<span class="repo-lang" style="--lang-color:${esc(r.language_color || "")}">${esc(r.language)}</span> · `
              : ""
          }★ ${r.stars} · pushed ${daysAgo(r.pushed_at)}</span>
        </div>
        ${r.description ? `<div class="repo-desc">${esc(r.description)}</div>` : ""}
      </div>`
      )
      .join("");
    const src = document.getElementById("repo-source");
    if (src) src.innerHTML = `pinned on <a href="https://github.com/${esc(data.user)}">github.com/${esc(data.user)}</a>`;
  } catch (err) {
    root.innerHTML = `<p class="notice err">error: ${esc(err.message)}</p>`;
  }
}

const page = document.body.dataset.page;
const content = document.getElementById("content");
if (page === "about") renderAbout();
if (page === "experience" && content) renderExperience(content);
if (page === "repos" && content) renderRepos(content);

// ── interactive shell ────────────────────────────────────────
const USER = "NikolasDmn";
const bootTime = Date.now();

const NEOFETCH = `
   ▄▄▄▄▄▄▄      ${USER}@vps
   █ ▄▄▄ █      ${"─".repeat(USER.length + 4)}
   █ ███ █      os      arch linux
   █▄▄▄▄▄█      shell   this website
   ▄▄▄▄▄▄▄▄     stack   rust + axum + vanilla js
   ██▀▄▄▀██     editor  neovim
   ▀▀▀▀▀▀▀▀     uptime  {uptime}`;

const cmdHistory = [];

const FORTUNES = [
  "There are two hard things in computer science: cache invalidation, naming things, and off-by-one errors.",
  "It works on my machine.",
  "Weeks of coding can save you hours of planning.",
  "A good programmer looks both ways before crossing a one-way street.",
  "There is no place like ~",
  "99 little bugs in the code, take one down, patch it around, 127 little bugs in the code.",
  "Any sufficiently advanced bug is indistinguishable from a feature.",
  "The best code is no code at all.",
  "Rust: fearless concurrency, fearful compile times.",
  "Documentation is a love letter to your future self.",
  "sudo make me a sandwich.",
  "The cheapest, fastest and most reliable components are those that aren't there.",
];

function wrapText(s, width = 40) {
  const words = s.split(/\s+/);
  const lines = [""];
  for (const w of words) {
    if (lines[lines.length - 1].length + w.length + 1 > width) lines.push(w);
    else lines[lines.length - 1] = (lines[lines.length - 1] + " " + w).trim();
  }
  return lines;
}

const COMMANDS = {
  help: () =>
    [
      "available commands:",
      "  help              this list",
      "  ls                list pages",
      "  cd <page>         go to about | experience | repos",
      "  whoami            who am i",
      "  contact           how to reach me",
      "  curl <site>       visit github | linkedin",
      "  neofetch          system info",
      "  cowsay <text>     wisdom, bovine",
      "  fortune           wisdom, random",
      "  ping <host>       is it up?",
      "  tree              site layout",
      "  history           this session's commands",
      "  echo <text>       say it back",
      "  theme [dark|light] switch colors",
      "  clear             clear scrollback",
      "  exit              leave",
      "pipes work: try fortune | cowsay",
      "keys: 1-3 switch page, j/k scroll, g/G top/bottom",
      "(a few commands are not listed. you know the classics.)",
    ].join("\n"),
  ls: () => "about  experience  repos",
  whoami: () => (PROFILE?.name ? `${PROFILE.name} (@${USER})` : USER),
  contact: () => {
    const links = Object.entries(PROFILE?.links || {});
    if (!links.length) return "profile still loading, try again";
    const pad = Math.max(...links.map(([k]) => k.length)) + 2;
    return links.map(([k, v]) => k.padEnd(pad) + linkLabel(k, v)).join("\n");
  },
  neofetch: () => {
    const s = Math.floor((Date.now() - bootTime) / 1000);
    const uptime = s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
    // slice(1) drops only the leading newline — trimStart() would also eat
    // the first line's indent and skew the ascii art
    return NEOFETCH.replace("{uptime}", uptime).slice(1);
  },
  sudo: () => `${USER} is not in the sudoers file. This incident will be reported.`,
  exit: () => "there is no escape.",
  pwd: () => "/home/" + USER + "/portfolio",
  echo: (args, stdin) => stdin || args.join(" "),
  theme: (args) => {
    const cur = document.documentElement.dataset.theme;
    const t = args[0] || (cur === "dark" ? "light" : "dark");
    if (t !== "dark" && t !== "light") return "usage: theme [dark|light]";
    switchTheme(t);
    return `theme set to ${t}`;
  },
  fortune: () => FORTUNES[Math.floor(Math.random() * FORTUNES.length)],
  history: () =>
    cmdHistory.length
      ? cmdHistory.map((c, i) => String(cmdHistory.length - i).padStart(5) + "  " + c).reverse().join("\n")
      : "no history yet",
  tree: () =>
    [
      ".",
      "├── about",
      "│   ├── me.jpg",
      "│   └── profile.toml",
      "├── experience",
      "│   └── experience.toml",
      "└── repos",
      "    └── pinned  (live from github)",
    ].join("\n"),
  cowsay: (args, stdin) => {
    const lines = (stdin || args.join(" ") || "moo").split("\n").flatMap((l) => wrapText(l));
    const w = Math.max(...lines.map((l) => l.length));
    const bubble =
      lines.length === 1
        ? [`< ${lines[0]} >`]
        : lines.map((l, i) => {
            const [L, R] =
              i === 0 ? ["/", "\\"] : i === lines.length - 1 ? ["\\", "/"] : ["|", "|"];
            return `${L} ${l.padEnd(w)} ${R}`;
          });
    const cow = String.raw`        \   ^__^
         \  (oo)\_______
            (__)\       )\/\
                ||----w |
                ||     ||`;
    return [" " + "_".repeat(w + 2), ...bubble, " " + "-".repeat(w + 2), cow].join("\n");
  },
  ping: (args, stdin, print) => {
    const host = args[0] || "localhost";
    const local = host === "localhost" || host === "127.0.0.1";
    const base = local ? 0.04 : 18 + Math.random() * 30;
    print(`PING ${host}: 56 data bytes`);
    for (let i = 0; i < 4; i++) {
      setTimeout(() => {
        const t = (base + Math.random() * base * 0.4).toFixed(local ? 3 : 1);
        print(`64 bytes from ${host}: icmp_seq=${i} ttl=64 time=${t} ms`);
        if (i === 3)
          print(`--- ${host} ping statistics ---\n4 packets transmitted, 4 received, 0.0% packet loss`);
      }, 350 * (i + 1));
    }
    return null;
  },
  sl: (args, stdin, print) => {
    const train = String.raw`      ====        ________                ___________
  _D _|  |_______/        \__I_I_____===__|_________|
   |(_)---  |   H\________/ |   |        =|___ ___|
   /     |  |   H  |  |     |   |         ||_| |_||
  |      |  |   H  |__--------------------| [___] |
  | ________|___H__/__|_____/[][]~\_______|       |
  |/ |   |-----------I_____I [][] []  D   |=======|__
__/ =| o |=-~~\  /~~\  /~~\  /~~\ ____Y___________|__
 |/-=|___|=    ||    ||    ||    |_____/~\___/
  \_/      \O=====O=====O=====O_/      \_/`.split("\n");
    const done = "you meant ls, didn't you?";
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      print(train.join("\n") + "\n" + done);
      return null;
    }
    const pre = print("");
    pre.style.overflow = "hidden";
    pre.style.whiteSpace = "pre"; // .line's pre-wrap would fold the long padded rows
    // start just past the pane's right edge, in character columns
    const charW = parseFloat(getComputedStyle(pre).fontSize) * 0.6;
    let offset = Math.ceil(pre.clientWidth / charW);
    const timer = setInterval(() => {
      if (!pre.isConnected) return clearInterval(timer);
      if (offset < -60) {
        clearInterval(timer);
        pre.textContent = done;
        pre.style.overflow = "";
        pre.style.whiteSpace = "";
        return;
      }
      pre.textContent = train
        .map((l) => (offset >= 0 ? " ".repeat(offset) + l : l.slice(-offset)))
        .join("\n");
      offset -= 3;
    }, 60);
    return null;
  },
  vim: () => {
    vimMode = true;
    return "entering vim. everyone forgets how to leave.";
  },
  rm: (args, stdin, print) => {
    const arg = args.join(" ");
    if (!/^-rf?\s+(\/|\*|--no-preserve-root)/.test(arg + " "))
      return `rm: cannot remove '${arg || ""}': No such file or directory`;
    const victims = [
      ...document.querySelectorAll(".pane-scroll > *, .tabs a, .statusbar span"),
    ];
    print("rm: removing everything...");
    victims.forEach((el, i) =>
      setTimeout(() => (el.style.visibility = "hidden"), 200 + i * 120)
    );
    setTimeout(() => {
      victims.forEach((el) => (el.style.visibility = ""));
      print("just kidding — filesystem is read-only. nice try though.");
    }, 200 + victims.length * 120 + 1000);
    return null;
  },
};

let vimMode = false;

const CD_TARGETS = { about: "/", experience: "/experience", repos: "/repos", "~": "/", "..": "/" };

// `curl <site>` resolves against profile.toml [links]; gh/li are aliases
const CURL_ALIASES = { gh: "github", li: "linkedin" };

function curl(args, print) {
  let target = (args[0] || "").toLowerCase();
  target = CURL_ALIASES[target] || target;
  const links = PROFILE?.links || {};
  if (!target) return `usage: curl <${Object.keys(links).join("|") || "site"}>`;
  const value = links[target];
  if (!value) return `curl: (6) Could not resolve host: ${target}`;
  const url = linkHref(target, value);
  print(`* Connected to ${target}\n< HTTP/2 302\n< location: ${url}\n* Following redirect...`);
  setTimeout(() => { location.href = url; }, 450);
  return null; // output already printed
}

function runCommand(raw) {
  const scrollback = document.getElementById("scrollback");
  scrollback.innerHTML = ""; // show only the latest exchange — the pane is the viewport
  const echoLine = document.createElement("div");
  echoLine.className = "line cmdline";
  echoLine.innerHTML = `<span class="user">${USER}@vps</span>:<span class="path">~/portfolio</span> $ ${esc(raw)}`;
  scrollback.appendChild(echoLine);

  const print = (text) => {
    const pre = document.createElement("pre");
    pre.className = "line";
    pre.textContent = text;
    scrollback.appendChild(pre);
    return pre;
  };

  if (vimMode) {
    const t = raw.trim();
    if ([":q", ":q!", ":wq", ":x", "ZZ"].includes(t)) {
      vimMode = false;
      print("vim closed. welcome back.");
    } else if (t === ":w") {
      print("E45: 'readonly' option is set (add ! to override. it won't help.)");
    } else {
      print(`E492: Not an editor command: ${t}`);
    }
    return;
  }

  const stages = raw.trim().split(/\s*\|\s*/).filter(Boolean);
  let out = "";

  if (stages.length > 1) {
    // pipeline: each stage's output becomes the next stage's stdin
    let stdin = "";
    let failed = false;
    for (const stage of stages) {
      const [c, ...a] = stage.split(/\s+/);
      const fn = COMMANDS[c];
      if (!fn) { out = `${c}: command not found (in pipe)`; failed = true; break; }
      stdin = fn(a, stdin, print) ?? "";
    }
    if (!failed) out = stdin;
  } else {
    const [cmd, ...args] = raw.trim().split(/\s+/);
    if (!cmd) out = "";
    else if (cmd === "clear") { scrollback.innerHTML = ""; return; }
    else if (cmd === "curl") out = curl(args, print) ?? "";
    else if (cmd === "cd") {
      const dest = CD_TARGETS[args[0] || "~"];
      if (dest) { location.href = dest; return; }
      out = `cd: no such directory: ${args[0]}`;
    } else if (COMMANDS[cmd]) out = COMMANDS[cmd](args, "", print) ?? "";
    else if (CD_TARGETS[cmd]) { location.href = CD_TARGETS[cmd]; return; }
    else out = `command not found: ${cmd} (try 'help')`;
  }

  if (out) print(out);
}

const promptForm = document.getElementById("promptform");
const cmdInput = document.getElementById("cmd");
if (promptForm && cmdInput) {
  let histPos = -1;

  promptForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = cmdInput.value;
    if (raw.trim()) { cmdHistory.unshift(raw); histPos = -1; }
    cmdInput.value = "";
    runCommand(raw);
  });

  cmdInput.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp" && histPos < cmdHistory.length - 1) {
      histPos++;
      cmdInput.value = cmdHistory[histPos];
      e.preventDefault();
    } else if (e.key === "ArrowDown") {
      histPos = Math.max(-1, histPos - 1);
      cmdInput.value = histPos === -1 ? "" : cmdHistory[histPos];
      e.preventDefault();
    } else if (e.key === "Escape") {
      cmdInput.blur();
    }
  });

  // keep the block cursor on the character the real (hidden) caret is at
  const caret = promptForm.querySelector(".caret");
  function syncCaret() {
    if (caret) caret.style.setProperty("--caret-pos", cmdInput.selectionStart ?? 0);
  }
  ["input", "keyup", "click", "focus", "select"].forEach((ev) =>
    cmdInput.addEventListener(ev, syncCaret)
  );

  // `/` or `:` focuses the prompt from anywhere (vim habit)
  document.addEventListener("keydown", (e) => {
    if ((e.key === "/" || e.key === ":") && !e.target.closest("input, textarea")) {
      e.preventDefault();
      cmdInput.focus();
    }
  });
}
