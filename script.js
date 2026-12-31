const modeDefaults = {
    study: "60:00",
    lbreak: "10:00",
    sbreak: "05:00"
};
const runningLabels = {
    study: "Focusing",
    sbreak: "Short break",
    lbreak: "Long break"
};
const SESSIONS_PER_CYCLE = 4;

const $ = (id) => document.getElementById(id);
const counter = $("counter");
const status = $("timerStatus");
const range = $("counterRange");
const playButton = $("ps");
const playIcon = $("psIcon");
const alarm = $("alarm");
const wavesButton = $("waves");
const wavesVolume = $("wavesVolume");
const goalInput = $("goal");
const thoughtInput = $("thought");
const autoStart = $("autoStart");
const notify = $("notify");
const fullscreenButton = $("fullscreen");
const miniButton = $("mini");
const help = $("help");
const modeButtons = [...document.querySelectorAll("[data-mode]")];

let mode = "study";
let remainingSeconds = 60 * 60;
let endTime = null;
let isRunning = false;
let countedFrom = 0; // remainingSeconds up to which focus time is already recorded
let wavesOn = localStorage.getItem("wavesOn") === "true";
let wakeLock = null;

/* ---------- Storage ---------- */

function readJSON(key, fallback) {
    try {
        return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
        return fallback;
    }
}

function getStoredDuration(id) {
    const saved = localStorage.getItem(id);
    if (!saved || !/^(\d{1,3}):([0-5]\d)$/.test(saved)) {
        localStorage.setItem(id, modeDefaults[id]);
        return parseDuration(modeDefaults[id]);
    }
    return parseDuration(saved);
}

/* ---------- Formatting ---------- */

function parseDuration(value) {
    const [minutes, seconds] = value.split(":").map(Number);
    return minutes * 60 + seconds;
}

function formatDuration(totalSeconds) {
    const safeSeconds = Math.max(0, totalSeconds);
    const hours = Math.floor(safeSeconds / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);
    const seconds = safeSeconds % 60;
    return hours > 0
        ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
        : `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatFocusTime(totalSeconds) {
    const minutes = Math.floor(totalSeconds / 60);
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/* ---------- Ticking ---------- */

// Browsers slow page timers down in background tabs, which would make the alarm
// late. A worker keeps ticking on time; a plain interval is the fallback.
const ticker = (() => {
    let worker = null;
    let intervalId = null;
    try {
        const code = "let id;onmessage=(e)=>{clearInterval(id);if(e.data)id=setInterval(()=>postMessage(0),250)}";
        worker = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
        worker.onmessage = () => tick();
        worker.onerror = () => {
            worker = null;
            if (isRunning) ticker.start();
        };
    } catch {
        worker = null;
    }
    return {
        start() {
            if (worker) {
                worker.postMessage(true);
            } else {
                clearInterval(intervalId);
                intervalId = setInterval(tick, 250);
            }
        },
        stop() {
            worker?.postMessage(false);
            clearInterval(intervalId);
        }
    };
})();

/* ---------- Today's progress ---------- */

function getToday() {
    const now = new Date();
    const date = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    const saved = readJSON("today", null);
    return saved?.date === date ? saved : { date, seconds: 0, sessions: 0 };
}

function recordFocus(finishedSession = false) {
    if (mode !== "study") return;
    const today = getToday();
    today.seconds += Math.max(0, countedFrom - remainingSeconds);
    if (finishedSession) today.sessions += 1;
    countedFrom = remainingSeconds;
    localStorage.setItem("today", JSON.stringify(today));
    renderToday();
}

function renderToday() {
    const { seconds, sessions } = getToday();
    $("todayTime").textContent = formatFocusTime(seconds);
    $("todaySessions").textContent = `${sessions} ${sessions === 1 ? "session" : "sessions"} finished`;

    const inCycle = sessions % SESSIONS_PER_CYCLE;
    const left = SESSIONS_PER_CYCLE - inCycle;
    [...$("cycle").children].forEach((dot, i) => dot.classList.toggle("done", i < inCycle));
    $("cycleText").textContent = `${left} more until a long break`;
}

/* ---------- Timer ---------- */

function renderTimer() {
    const formatted = formatDuration(remainingSeconds);
    if (counter.textContent === formatted) return;
    counter.textContent = formatted;
    counter.dateTime = `PT${remainingSeconds}S`;
    counter.classList.toggle("has-hours", remainingSeconds >= 3600);
    document.title = `${formatted} - StudyTimer`;
}

function setRunningUI(running) {
    playIcon.src = running ? "images/play.png" : "images/stop.png";
    playButton.setAttribute("aria-label", running ? "Pause timer" : "Start timer");
    range.disabled = running;
    document.body.classList.toggle("focusing", running && mode === "study");
    status.textContent = running ? runningLabels[mode] : "Ready";
}

function halt() {
    if (isRunning) {
        remainingSeconds = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
        recordFocus();
    }
    ticker.stop();
    isRunning = false;
    endTime = null;
    oceanWaves.stop();
    renderWaves(false);
    updateWakeLock();
    setRunningUI(false);
}

function tick() {
    if (!isRunning) return; // a worker tick can arrive just after pausing
    remainingSeconds = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
    renderTimer();
    if (remainingSeconds === 0) {
        finishSession();
    } else if (countedFrom - remainingSeconds >= 15) {
        recordFocus();
    }
}

function finishSession() {
    const finished = mode;
    if (finished === "study") recordFocus(true);
    halt();

    let next = "study";
    if (finished === "study") {
        next = getToday().sessions % SESSIONS_PER_CYCLE === 0 ? "lbreak" : "sbreak";
    }
    changeMode(next);

    const message = finished === "study"
        ? "Session done. Rest your eyes and move a little."
        : "Break over. Ready for the next session?";
    alarm.currentTime = 0;
    alarm.play().catch(() => {});
    sendNotification(message);

    if (autoStart.checked) {
        startTimer();
    } else {
        status.textContent = message;
    }
}

function startTimer() {
    if (remainingSeconds === 0) {
        remainingSeconds = getStoredDuration(mode);
    }
    isRunning = true;
    countedFrom = remainingSeconds;
    endTime = Date.now() + remainingSeconds * 1000;
    setRunningUI(true);
    if (mode === "study" && wavesOn) {
        oceanWaves.play();
        renderWaves(true);
    }
    updateWakeLock();
    renderTimer();
    ticker.start();
}

function playStop() {
    alarm.pause();
    if (isRunning) {
        halt();
        status.textContent = "Paused";
        renderTimer();
    } else {
        startTimer();
    }
}

function resetTimer() {
    alarm.pause();
    halt();
    remainingSeconds = getStoredDuration(mode);
    renderTimer();
}

function changeMode(id) {
    halt();
    mode = id;
    remainingSeconds = getStoredDuration(id);

    modeButtons.forEach((button) => {
        const active = button.dataset.mode === id;
        button.classList.toggle("active", active);
        button.setAttribute("aria-selected", String(active));
    });

    const minutes = Math.floor(remainingSeconds / 60);
    range.value = String(Math.min(300, Math.max(3, minutes)));
    renderTimer();
}

/* ---------- Ocean waves ---------- */

function renderWaves(audible) {
    wavesButton.setAttribute("aria-pressed", String(wavesOn));
    $("wavesState").textContent = !wavesOn ? "Off" : audible ? "Playing" : "Plays while you study";
}

function toggleWaves() {
    wavesOn = !wavesOn;
    localStorage.setItem("wavesOn", String(wavesOn));
    if (wavesOn) {
        oceanWaves.play();
    } else {
        oceanWaves.stop();
    }
    renderWaves(wavesOn);
}

function applyWavesVolume() {
    // Squared, because loudness is not perceived linearly.
    oceanWaves.setVolume((Number(wavesVolume.value) / 100) ** 2 * 1.6);
}

/* ---------- Screen, notifications, fullscreen ---------- */

async function updateWakeLock() {
    if (!isRunning) {
        wakeLock?.release().catch(() => {});
        wakeLock = null;
        return;
    }
    if (!("wakeLock" in navigator) || document.hidden || (wakeLock && !wakeLock.released)) return;
    try {
        const lock = await navigator.wakeLock.request("screen");
        if (isRunning) {
            wakeLock = lock;
        } else {
            lock.release();
        }
    } catch {
        // Refused, for example on low battery. The timer still works.
    }
}

function sendNotification(message) {
    if (!notify.checked || document.hasFocus()) return;
    try {
        new Notification("StudyTimer", { body: message, icon: "images/StudyTimerLogo.jpeg" });
    } catch {
        // Some mobile browsers do not allow notifications from a page.
    }
}

async function changeNotify() {
    if (notify.checked && Notification.permission !== "granted") {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
            notify.checked = false;
            $("notifyHelp").hidden = false;
        }
    }
    if (notify.checked) $("notifyHelp").hidden = true;
    localStorage.setItem("notify", String(notify.checked));
}

function toggleFullscreen() {
    const change = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
    change.catch(() => {});
}

/* ---------- Mini window ---------- */

// A small always-on-top window, so the timer stays visible over a PDF or notes.
let mini = null;

function renderMini() {
    if (!mini) return;
    mini.time.textContent = counter.textContent;
    mini.goal.textContent = goalInput.value;
    mini.status.textContent = status.textContent;
    mini.icon.src = playIcon.src;
    mini.button.setAttribute("aria-label", playButton.getAttribute("aria-label"));
}

async function toggleMini() {
    if (mini) {
        mini.window.close();
        return;
    }
    let miniWindow;
    try {
        miniWindow = await documentPictureInPicture.requestWindow({ width: 320, height: 200 });
    } catch {
        return;
    }
    const page = miniWindow.document;
    const styles = page.createElement("link");
    styles.rel = "stylesheet";
    styles.href = new URL("style.css", location.href).href;
    page.head.append(styles);
    page.title = "StudyTimer";
    page.documentElement.lang = "en";
    page.body.className = "mini";

    const add = (tag, className, parent = page.body) => {
        const element = page.createElement(tag);
        element.className = className;
        parent.append(element);
        return element;
    };
    const goal = add("p", "mini-goal");
    const time = add("time", "mini-time");
    const row = add("div", "mini-row");
    const button = add("button", "control-button", row);
    const icon = add("img", "", button);
    icon.alt = "";
    const statusText = add("p", "mini-status", row);
    button.type = "button";
    button.addEventListener("click", playStop);

    mini = { window: miniWindow, goal, time, status: statusText, button, icon };
    miniButton.textContent = "Close mini window";
    miniWindow.addEventListener("pagehide", () => {
        mini = null;
        miniButton.textContent = "Mini window";
    });
    renderMini();
}

// The mini window simply mirrors the main timer whenever it changes.
const miniObserver = new MutationObserver(renderMini);
[counter, status, playButton].forEach((element) => {
    miniObserver.observe(element, { childList: true, attributes: true });
});

/* ---------- Parked thoughts ---------- */

let thoughts = readJSON("thoughts", []);
if (!Array.isArray(thoughts)) thoughts = [];

function renderThoughts() {
    localStorage.setItem("thoughts", JSON.stringify(thoughts));
    $("thoughtList").replaceChildren(...thoughts.map((text, i) => {
        const item = document.createElement("li");
        const label = document.createElement("span");
        label.textContent = text;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Done";
        remove.setAttribute("aria-label", `Done: ${text}`);
        remove.addEventListener("click", () => {
            thoughts.splice(i, 1);
            renderThoughts();
            thoughtInput.focus();
        });
        item.append(label, remove);
        return item;
    }));
}

/* ---------- Events ---------- */

function updateWallpaper() {
    document.querySelector(".wallpaper").src =
        window.innerWidth <= 700 ? "images/estinWP.jpg" : "images/estinWP-large.jpg";
}

modeButtons.forEach((button) => {
    button.addEventListener("click", () => {
        alarm.pause();
        changeMode(button.dataset.mode);
    });
});

playButton.addEventListener("click", playStop);
$("restart").addEventListener("click", resetTimer);
wavesButton.addEventListener("click", toggleWaves);
fullscreenButton.addEventListener("click", toggleFullscreen);
miniButton.addEventListener("click", toggleMini);
goalInput.addEventListener("input", renderMini);
$("helpOpen").addEventListener("click", () => help.showModal());
help.addEventListener("click", (event) => {
    if (event.target === help) help.close(); // a click on the backdrop
});
notify.addEventListener("change", changeNotify);
autoStart.addEventListener("change", () => localStorage.setItem("autoStart", String(autoStart.checked)));
goalInput.addEventListener("input", () => localStorage.setItem("goal", goalInput.value));
goalInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") goalInput.blur();
});

wavesVolume.addEventListener("input", () => {
    localStorage.setItem("wavesVolume", wavesVolume.value);
    applyWavesVolume();
});

range.addEventListener("input", () => {
    remainingSeconds = Number(range.value) * 60;
    localStorage.setItem(mode, `${range.value}:00`);
    status.textContent = "Ready";
    renderTimer();
});

$("thoughtForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const text = thoughtInput.value.trim();
    if (!text) return;
    thoughts.push(text);
    thoughtInput.value = "";
    renderThoughts();
});

document.addEventListener("keydown", (event) => {
    if (help.open) return;
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const onCheckboxOrSlider = event.target.matches("input[type=range], input[type=checkbox]");
    if (event.target.matches("input") && !onCheckboxOrSlider) return;
    const key = event.key.toLowerCase();
    if (key === " " && !event.target.closest("button, a, input")) {
        event.preventDefault();
        playStop();
    } else if (key === "w") {
        toggleWaves();
    } else if (key === "f" && !fullscreenButton.hidden) {
        toggleFullscreen();
    }
});

document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    updateWakeLock(); // the browser drops the lock whenever the tab is hidden
    renderToday();
});
document.addEventListener("fullscreenchange", () => {
    fullscreenButton.textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
});
window.addEventListener("resize", updateWallpaper);
window.addEventListener("pagehide", () => {
    if (isRunning) recordFocus();
});

/* ---------- Start ---------- */

goalInput.value = localStorage.getItem("goal") ?? "";
autoStart.checked = localStorage.getItem("autoStart") === "true";
wavesVolume.value = localStorage.getItem("wavesVolume") ?? "50";
if ("Notification" in window) {
    notify.checked = localStorage.getItem("notify") === "true" && Notification.permission === "granted";
} else {
    notify.closest("label").hidden = true;
}
fullscreenButton.hidden = !document.fullscreenEnabled;
miniButton.hidden = !("documentPictureInPicture" in window);

applyWavesVolume();
renderWaves(false);
renderToday();
renderThoughts();
updateWallpaper();
changeMode("study");
