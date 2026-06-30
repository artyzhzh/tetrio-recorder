document.addEventListener("DOMContentLoaded", () => {
    const fpsInput = document.getElementById("fps-input");
    const audioToggle = document.getElementById("audio-toggle");
    const saveBtn = document.getElementById("save-btn");
    const statusMsg = document.getElementById("status-msg");

    // Загружаем сохраненные настройки (по умолчанию 30 FPS и звук включен)
    chrome.storage.local.get({ targetFps: 30, recordAudio: true }, (data) => {
        fpsInput.value = data.targetFps;
        audioToggle.checked = data.recordAudio;
    });

    // Сохранение настроек
    saveBtn.addEventListener("click", () => {
        const newFps = parseInt(fpsInput.value) || 30;
        const newAudio = audioToggle.checked;

        chrome.storage.local.set({ targetFps: newFps, recordAudio: newAudio }, () => {
            // Показываем сообщение "Настройки сохранены!"
            statusMsg.classList.remove("hidden");
            setTimeout(() => {
                statusMsg.classList.add("hidden");
            }, 2000);
        });
    });
});
