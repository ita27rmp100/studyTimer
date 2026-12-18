const modeDefaults = {
    study: "60:00",
    lbreak: "10:00",
    sbreak: "05:00"
};

const counter = document.getElementById("counter");
const status = document.getElementById("timerStatus");
const range = document.getElementById("counterRange");
const playButton = document.getElementById("ps");
const playIcon = document.getElementById("psIcon");
const alarm = document.getElementById("alarm");
const modeButtons = [...document.querySelectorAll("[data-mode]")];

let mode = "study";
let remainingSeconds = 60 * 60;
let endTime = null;
let timerId = null;
let isRunning = false;

function getStoredDuration(id) {
    const saved = localStorage.getItem(id);
    if (!saved || !/^(\d{1,3}):([0-5]\d)$/.test(saved)) {
        localStorage.setItem(id, modeDefaults[id]);
        return parseDuration(modeDefaults[id]);
    }
    return parseDuration(saved);
}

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

function renderTimer() {
    const formatted = formatDuration(remainingSeconds);
    counter.textContent = formatted;
    counter.dateTime = `PT${remainingSeconds}S`;
    document.title = `${formatted} - StudyTimer`;
}

function setRunningUI(running) {
    playIcon.src = running ? "images/play.png" : "images/stop.png";
    playButton.setAttribute("aria-label", running ? "Pause timer" : "Start timer");
    range.disabled = running;
    status.textContent = running ? "Focusing" : remainingSeconds === 0 ? "Time is up" : "Ready";
}

function stopTimer(showReady = true) {
    if (isRunning && endTime) {
        remainingSeconds = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
    }
    clearInterval(timerId);
    timerId = null;
    isRunning = false;
    endTime = null;
    setRunningUI(false);
    if (showReady) {
        status.textContent = remainingSeconds === 0 ? "Time is up" : "Paused";
    }
    renderTimer();
}

function tick() {
    remainingSeconds = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
    renderTimer();

    if (remainingSeconds === 0) {
        clearInterval(timerId);
        timerId = null;
        isRunning = false;
        endTime = null;
        setRunningUI(false);
        status.textContent = "Time is up";
        alarm.currentTime = 0;
        alarm.play().catch(() => {});
    }
}

function startTimer() {
    if (remainingSeconds === 0) {
        remainingSeconds = getStoredDuration(mode);
    }
    isRunning = true;
    endTime = Date.now() + remainingSeconds * 1000;
    setRunningUI(true);
    tick();
    timerId = window.setInterval(tick, 250);
}

function playStop() {
    if (isRunning) {
        stopTimer();
    } else {
        startTimer();
    }
}

function resetTimer() {
    clearInterval(timerId);
    timerId = null;
    isRunning = false;
    endTime = null;
    remainingSeconds = getStoredDuration(mode);
    setRunningUI(false);
    status.textContent = "Ready";
    renderTimer();
}

function changeMode(id) {
    stopTimer(false);
    mode = id;
    remainingSeconds = getStoredDuration(id);

    modeButtons.forEach((button) => {
        const active = button.dataset.mode === id;
        button.classList.toggle("active", active);
        button.setAttribute("aria-selected", String(active));
    });

    const minutes = Math.floor(remainingSeconds / 60);
    range.value = String(Math.min(300, Math.max(3, minutes)));
    range.disabled = false;
    status.textContent = "Ready";
    renderTimer();
}

function updateWallpaper() {
    document.querySelector(".wallpaper").src =
        window.innerWidth <= 700 ? "images/estinWP.jpg" : "images/estinWP-large.jpg";
}

modeButtons.forEach((button) => {
    button.addEventListener("click", () => changeMode(button.dataset.mode));
});

playButton.addEventListener("click", playStop);
document.getElementById("restart").addEventListener("click", resetTimer);

range.addEventListener("input", () => {
    const duration = Number(range.value) * 60;
    remainingSeconds = duration;
    localStorage.setItem(mode, `${range.value}:00`);
    status.textContent = "Ready";
    renderTimer();
});

window.addEventListener("resize", updateWallpaper);
window.addEventListener("beforeunload", () => clearInterval(timerId));

remainingSeconds = getStoredDuration(mode);
range.value = String(Math.min(300, Math.max(3, Math.floor(remainingSeconds / 60))));
setRunningUI(false);
updateWallpaper();
renderTimer();