// Send message to content script when toggle changes
const startRec = document.getElementById('startRec');
startRec.addEventListener('click', () => {
    chrome.runtime.sendMessage({
        type: 'TOGGLE_REC'
    });
    console.log("PRESSED");
});
