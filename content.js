const replayButton = document.getElementById("watchreplay_results");
const replayTools = document.getElementById("replaytools");

const recordButton = document.createElement('div');
recordButton.className = "ns rg_target_pri watchreplay downloadreplay TETRREC";
recordButton.id = "TETRREC_recordreplay";
recordButton.innerHTML = "⏺";

document.getElementById("results_replayinfo_anchor").insertBefore(recordButton, replayButton);

recordButton.onclick = () => {
    // console.log("starting");
    // replayButton.click();
    // startRecording();



    observer.observe(replayTools, { attributes: true });
    replayButton.click();
};

const VIDEOFORMAT = "webm"

const canvas = document.getElementById("pixi")
console.log("canvas caught", canvas);
let chunks = [];
const stream = canvas.captureStream();

const recorder = new MediaRecorder(stream, { mimeType: "video/" + VIDEOFORMAT });
recorder.ondataavailable = e => chunks.push(e.data);
recorder.onstart = e => {
    console.log("started recording");
};
recorder.onstop = e => {
    console.log("stopped recording");
    exportVid(new Blob(chunks, { type: "video/" + VIDEOFORMAT }));
    observer.disconnect();
};
recorder.onerror = e => {
    console.log("error caught while capturing:", e);
    recorder.stop();
};

const observer = new MutationObserver(replayToolsMutationCallback);

function exportVid(blob) {
    const vid = document.createElement('video');
    vid.src = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = "tetrio_replay." + VIDEOFORMAT;
    a.href = vid.src;
    document.body.appendChild(a);
    a.click();
    chunks = [];

    console.log("exported");
}

function timeoutRecording() {
    const minutes_seconds_string = document.getElementById("results_stats_overview").innerHTML.match(new RegExp("TIME</td><td>(.+?)</td>"))[1].split(':'); // TODO: do it better
    const replay_duration = Number(minutes_seconds_string[0]) * 60 + Number(minutes_seconds_string[1]);
    console.log(replay_duration);

    setTimeout(() => recorder.stop(), replay_duration * 1000 + 1000); // overlaying random gap after button pressed and replay started

    recorder.start();
}

function replayToolsMutationCallback(mutationsList, observer) {
    console.log(mutationsList);
    console.log(mutationsList.attributeFilter);

    const classes = mutationsList[0].target.classList;
    console.log("classes: ", classes);
    if (classes.contains("hidden")) {
        if (recorder.state === "recording") {
            console.log("hided");
            recorder.stop();
        }
    } else {
        if (recorder.state === "inactive") {
            console.log("appeared");
            recorder.start();
        }
    }
}
