document.addEventListener("DOMContentLoaded", () => {
    const fpsInput = document.getElementById("fps-input");
    const audioToggle = document.getElementById("audio-toggle");
    const autoRecordToggle = document.getElementById("auto-record-toggle");
    const infoToggle = document.getElementById("info-toggle");
    const scoreToggle = document.getElementById("score-toggle");
    const saveBtn = document.getElementById("save-btn");
    const statusMsg = document.getElementById("status-msg");

    // Load saved settings (defaults to 30 FPS with audio enabled).
    chrome.storage.local.get({ targetFps: 30, recordAudio: true, autoRecord: false, showInfo: true, showScore: true }, (data) => {
        fpsInput.value = data.targetFps;
        audioToggle.checked = data.recordAudio;
        autoRecordToggle.checked = data.autoRecord;
        infoToggle.checked = data.showInfo;
        scoreToggle.checked = data.showScore;
    });

    // Settings are snapshotted when a recording starts.
    saveBtn.addEventListener("click", () => {
        if (!fpsInput.reportValidity()) return;
        const newFps = Number(fpsInput.value) || 30;
        const newAudio = audioToggle.checked;

        chrome.storage.local.set({
            targetFps: newFps,
            recordAudio: newAudio,
            autoRecord: autoRecordToggle.checked,
            showInfo: infoToggle.checked,
            showScore: scoreToggle.checked
        }, () => {
            // Show the settings saved confirmation.
            statusMsg.classList.remove("hidden");
            setTimeout(() => {
                statusMsg.classList.add("hidden");
            }, 2000);
        });
    });
});
