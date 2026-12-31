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

const $ = (id) => document.getElementById(id);
const counter = $("counter");
const status = $("timerStatus");
const range = $("counterRange");
const playButton = $("ps");
const playIcon = $("psIcon");
const alarm = $("alarm");
const modeButtons = [...document.querySelectorAll("[data-mode]")];

let mode = "study";
let remainingSeconds = 60 * 60;
let endTime = null;
let isRunning = false;

/* ---------- Storage ---------- */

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
    status.textContent = running ? runningLabels[mode] : "Ready";
}

function halt() {
    if (isRunning) {
        remainingSeconds = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
    }
    ticker.stop();
    isRunning = false;
    endTime = null;
    setRunningUI(false);
}

function tick() {
    if (!isRunning) return; // a worker tick can arrive just after pausing
    remainingSeconds = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
    renderTimer();
    if (remainingSeconds === 0) {
        finishSession();
    }
}

function finishSession() {
    halt();
    status.textContent = "Time is up";
    alarm.currentTime = 0;
    alarm.play().catch(() => {});
}

function startTimer() {
    if (remainingSeconds === 0) {
        remainingSeconds = getStoredDuration(mode);
    }
    isRunning = true;
    endTime = Date.now() + remainingSeconds * 1000;
    setRunningUI(true);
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

range.addEventListener("input", () => {
    remainingSeconds = Number(range.value) * 60;
    localStorage.setItem(mode, `${range.value}:00`);
    status.textContent = "Ready";
    renderTimer();
});

window.addEventListener("resize", updateWallpaper);

/* ---------- Start ---------- */


updateWallpaper();
changeMode("study");
