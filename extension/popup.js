document.addEventListener("DOMContentLoaded", () => {
    const fpsInput = document.getElementById("fps-input");
    const format = document.getElementById("format");
    const audioToggle = document.getElementById("audio-toggle");
    const stepToggle = document.getElementById("step-toggle");
    audioToggle.addEventListener("change", () => {
        stepToggle.disabled = audioToggle.checked;
    });
    const autoRecordToggle = document.getElementById("auto-record-toggle");
    const infoToggle = document.getElementById("info-toggle");
    const scoreToggle = document.getElementById("score-toggle");
    const saveBtn = document.getElementById("save-btn");
    const statusMsg = document.getElementById("status-msg");

    // Load saved settings (defaults to 30 FPS with audio enabled).
    chrome.storage.local.get({ targetFps: 30, format: 'webm', recordAudio: true, frameStep: true, autoRecord: false, showInfo: true, showScore: true }, (data) => {
        format.value = data.format;
        fpsInput.value = data.targetFps;
        audioToggle.checked = data.recordAudio;
        stepToggle.disabled = data.recordAudio;
        stepToggle.checked = data.frameStep;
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
            format: format.value,
            recordAudio: newAudio,
            frameStep: stepToggle.checked,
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
