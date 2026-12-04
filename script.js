const $ = (id) => document.getElementById(id);

const elements = {
    audioFile: $("audioFile"),
    previewButton: $("previewButton"),
    fileName: $("fileName"),
    audioStatus: $("audioStatus"),
    participantId: $("participantId"),
    trialCount: $("trialCount"),
    vowelDuration: $("vowelDuration"),
    minNoiseDuration: $("minNoiseDuration"),
    maxNoiseDuration: $("maxNoiseDuration"),
    lateWindow: $("lateWindow"),
    noiseGain: $("noiseGain"),
    vowelGain: $("vowelGain"),
    startTimeInput: $("startTimeInput"),
    audioChannel: $("audioChannel"),
    startButton: $("startButton"),
    setupSection: $("setupSection"),
    testSection: $("testSection"),
    resultsSection: $("resultsSection"),
    trialNumber: $("trialNumber"),
    remainingTrials: $("remainingTrials"),
    elapsedTime: $("elapsedTime"),
    testMessage: $("testMessage"),
    responseButton: $("responseButton"),
    stopButton: $("stopButton"),
    summaryTableBody: $("summaryTable").querySelector("tbody"),
    eventsTableBody: $("eventsTableBody"),
    downloadTrialsButton: $("downloadTrialsButton"),
    downloadEventsButton: $("downloadEventsButton"),
    newTestButton: $("newTestButton"),
    downloadMessage: $("downloadMessage"),
    message: $("message")
};

let audioContext = null;
let vowelBuffer = null;
let noiseBuffer = null;
let audioFileUrl = null;
let panner = null;
let activeRun = null;
let exportedData = null;
let previewSource = null;

function getAudioContext() {
    if (audioContext) return audioContext;

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) {
        throw new Error("مرورگر از Web Audio API پشتیبانی نمی‌کند.");
    }

    audioContext = new AudioContextClass({ latencyHint: "interactive" });

    const noiseLength = Math.floor(audioContext.sampleRate * 2);
    noiseBuffer = audioContext.createBuffer(
        1,
        noiseLength,
        audioContext.sampleRate
    );

    const noiseData = noiseBuffer.getChannelData(0);

    for (let i = 0; i < noiseLength; i++) {
        noiseData[i] = Math.random() * 2 - 1;
    }

    panner = audioContext.createStereoPanner();
    panner.connect(audioContext.destination);

    return audioContext;
}

function showMessage(message = "") {
    elements.message.textContent = message;
}

function formatTime(milliseconds) {
    const safeMilliseconds = Math.max(0, Math.floor(milliseconds));
    const minutes = Math.floor(safeMilliseconds / 60000);
    const seconds = Math.floor((safeMilliseconds % 60000) / 1000);
    const ms = safeMilliseconds % 1000;

    return (
        String(minutes).padStart(2, "0") +
        ":" +
        String(seconds).padStart(2, "0") +
        "." +
        String(ms).padStart(3, "0")
    );
}

function getSelectedChannelName() {
    const channelNames = {
        left: "Left Ear",
        right: "Right Ear",
        both: "Both Ears"
    };

    return channelNames[elements.audioChannel.value];
}

function updateAudioChannel() {
    if (!panner) return;

    const panValues = {
        left: -1,
        right: 1,
        both: 0
    };

    panner.pan.value = panValues[elements.audioChannel.value] ?? 0;
}

function getNumericSettings() {
    return {
        trialCount: Number(elements.trialCount.value),
        vowelDuration: Number(elements.vowelDuration.value),
        minNoiseDuration: Number(elements.minNoiseDuration.value),
        maxNoiseDuration: Number(elements.maxNoiseDuration.value),
        lateWindow: Number(elements.lateWindow.value),
        noiseGain: Number(elements.noiseGain.value),
        vowelGain: Number(elements.vowelGain.value),
        startOffset: Number(elements.startTimeInput.value)
    };
}

function validateSettings(settings) {
    const {
        trialCount,
        vowelDuration,
        minNoiseDuration,
        maxNoiseDuration,
        lateWindow,
        noiseGain,
        vowelGain,
        startOffset
    } = settings;

    if (!Number.isInteger(trialCount) || trialCount < 1) {
        return "تعداد کوشش‌ها باید یک عدد صحیح و حداقل ۱ باشد.";
    }

    if (
        !Number.isFinite(vowelDuration) ||
        vowelDuration <= 0 ||
        !Number.isFinite(minNoiseDuration) ||
        minNoiseDuration <= 0 ||
        !Number.isFinite(maxNoiseDuration) ||
        maxNoiseDuration < minNoiseDuration
    ) {
        return "مدت واکه و بازه مدت نویز معتبر نیستند.";
    }

    if (!Number.isFinite(lateWindow) || lateWindow < 0) {
        return "بازه پاسخ تأخیری معتبر نیست.";
    }

    if (
        !Number.isFinite(noiseGain) ||
        noiseGain < 0 ||
        noiseGain > 1 ||
        !Number.isFinite(vowelGain) ||
        vowelGain < 0 ||
        vowelGain > 1
    ) {
        return "شدت نویز و واکه باید بین ۰ و ۱ باشد.";
    }

    if (
        !Number.isFinite(startOffset) ||
        startOffset < 0 ||
        startOffset >= vowelBuffer.duration
    ) {
        return "زمان شروع فایل واکه معتبر نیست.";
    }

    if (vowelDuration > vowelBuffer.duration - startOffset) {
        return "مدت پخش واکه از زمان شروع انتخاب‌شده تا انتهای فایل بیشتر است.";
    }

    return "";
}

function setChannel(channel) {
    elements.audioChannel.value = channel;
    updateAudioChannel();
}

elements.audioChannel.addEventListener("change", updateAudioChannel);

elements.audioFile.addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    showMessage("");
    elements.startButton.disabled = true;
    elements.previewButton.disabled = true;
    vowelBuffer = null;

    if (audioFileUrl) {
        URL.revokeObjectURL(audioFileUrl);
        audioFileUrl = null;
    }

    const isSupported =
        file.type === "audio/mpeg" || file.type === "audio/wav" || file.type === "audio/x-wav" ||
        /\.(mp3|wav)$/i.test(file.name);

    if (!isSupported) {
        elements.fileName.textContent = "لطفاً یک فایل WAV یا MP3 انتخاب کنید.";
        elements.audioStatus.textContent = "فرمت فایل پذیرفته نیست.";
        elements.audioFile.value = "";
        return;
    }

    try {
        const context = getAudioContext();
        const arrayBuffer = await file.arrayBuffer();
        vowelBuffer = await context.decodeAudioData(arrayBuffer);

        audioFileUrl = URL.createObjectURL(file);
        elements.fileName.textContent =
            `فایل انتخاب‌شده: ${file.name} — ${vowelBuffer.duration.toFixed(2)} ثانیه`;
        elements.audioStatus.textContent = "فایل صوتی آماده است.";
        elements.startButton.disabled = false;
        elements.previewButton.disabled = false;
    } catch (error) {
        console.error(error);
        vowelBuffer = null;
        elements.fileName.textContent = "خواندن فایل ناموفق بود.";
        elements.audioStatus.textContent =
            "فایل WAV یا MP3 معتبر انتخاب کنید.";
    }
});

elements.previewButton.addEventListener("click", async () => {
    if (!vowelBuffer) {
        elements.audioStatus.textContent = "ابتدا فایل واکه را بارگذاری کنید.";
        return;
    }

    try {
        const context = getAudioContext();
        await context.resume();

        const settings = getNumericSettings();
        const startOffset = settings.startOffset;
        const duration = settings.vowelDuration;

        if (
            !Number.isFinite(startOffset) ||  startOffset < 0 ||
            startOffset >= vowelBuffer.duration ||
            !Number.isFinite(duration) || duration <= 0 ||
            duration > vowelBuffer.duration - startOffset
        ) {
            elements.audioStatus.textContent =
                "زمان شروع یا مدت پخش آزمایشی معتبر نیست.";
            return;
        }

        const source = context.createBufferSource();
        const gain = context.createGain();

        source.buffer = vowelBuffer;
        gain.gain.value = settings.vowelGain;

        source.connect(gain);
        gain.connect(panner);

        source.start(0, startOffset, duration);
        elements.audioStatus.textContent = "در حال پخش آزمایشی واکه…";
        source.onended = () => {
            elements.audioStatus.textContent = "پخش آزمایشی پایان یافت.";
            source.disconnect();
            gain.disconnect();
        };
    } catch (error) {
        console.error(error);
        elements.audioStatus.textContent = "پخش آزمایشی انجام نشد.";
    }
});

function createTrialSchedule(settings, startTime) {
    const trials = [];
    let currentTime = startTime;

    for (let index = 0; index < settings.trialCount; index++) {
        const noiseDuration =
            settings.minNoiseDuration +
            Math.random() *
                (settings.maxNoiseDuration - settings.minNoiseDuration);

        const targetOnset = currentTime + noiseDuration;
        const targetOffset = targetOnset + settings.vowelDuration;

        trials.push({
            number: index + 1,
            noiseStart: (currentTime - startTime) * 1000,
            targetOnset: (targetOnset - startTime) * 1000,
            targetOffset: (targetOffset - startTime) * 1000,
            status: "Missed",
            reactionTime: null,
            responseTime: null,
            postStimulusDelay: null,
            totalReactionTimeLate: null,
            earlyCount: 0,
            lateCount: 0,
            totalPresses: 0
        });

        currentTime = targetOffset;
    }

    return {
        trials,
        endTime:
            (currentTime - startTime) * 1000 +
            settings.lateWindow * 1000 +
            300
    };
}

function scheduleAudio(settings, startTime, run) {
    const noiseGainNode = audioContext.createGain();
    const vowelGainNode = audioContext.createGain();

    noiseGainNode.gain.value = settings.noiseGain;
    vowelGainNode.gain.value = settings.vowelGain;

    noiseGainNode.connect(panner);
    vowelGainNode.connect(panner);

    run.noiseGainNode = noiseGainNode;
    run.vowelGainNode = vowelGainNode;
    run.sources = [];

    run.trials.forEach((trial) => {
        const noiseSource = audioContext.createBufferSource();
        noiseSource.buffer = noiseBuffer;
        noiseSource.loop = true;
        noiseSource.connect(noiseGainNode);

        const noiseStart = startTime + trial.noiseStart / 1000;
        const targetStart = startTime + trial.targetOnset / 1000;

        noiseSource.start(noiseStart, Math.random() * 1.9);
        noiseSource.stop(targetStart);
        run.sources.push(noiseSource);

        const vowelSource = audioContext.createBufferSource();
        vowelSource.buffer = vowelBuffer;
        vowelSource.connect(vowelGainNode);

        vowelSource.start(
            targetStart,
            settings.startOffset,
            settings.vowelDuration
        );

        run.sources.push(vowelSource);
    });
}

function getEventAudioTime(event) {
    if (audioContext.getOutputTimestamp) {
        const outputTimestamp = audioContext.getOutputTimestamp();

        if (
            Number.isFinite(outputTimestamp.contextTime) &&
            Number.isFinite(outputTimestamp.performanceTime)
        ) {
            return (
                outputTimestamp.contextTime +
                (event.timeStamp - outputTimestamp.performanceTime) / 1000
            );
        }
    }

    const timeSinceEvent = (performance.now() - event.timeStamp) / 1000;

    return (
        audioContext.currentTime -
        timeSinceEvent -
        (audioContext.outputLatency || 0)
    );
}

function recordResponse(event) {
    if (!activeRun || activeRun.finished) return;

    const responseAudioTime = getEventAudioTime(event);
    const responseMilliseconds =
        (responseAudioTime - activeRun.startTime) * 1000;

    activeRun.responses.push(responseMilliseconds);
}

function handleResponsePointer(event) {
    event.preventDefault();
    recordResponse(event);
}

elements.responseButton.addEventListener("pointerdown", handleResponsePointer);

document.addEventListener("keydown", (event) => {
    if (event.code === "Space" && activeRun && !activeRun.finished && !event.repeat ) {
        event.preventDefault();
        recordResponse(event);
    }
});

function startAnimationLoop() {
    if (!activeRun || activeRun.finished) return;

    const elapsed =
        (audioContext.currentTime - activeRun.startTime) * 1000;

    elements.elapsedTime.textContent = formatTime(elapsed);

    if (elapsed < 0) {
        elements.testMessage.textContent = "آماده‌سازی…";
        elements.trialNumber.textContent =
            `کوشش ۰ از ${activeRun.trials.length}`;
        elements.remainingTrials.textContent =
            `باقی‌مانده: ${activeRun.trials.length}`;
    } else {
        let completedScheduleCount = 0;

        activeRun.trials.forEach((trial) => {
            if (elapsed >= trial.noiseStart) {
                completedScheduleCount = trial.number;
            }
        });

        elements.trialNumber.textContent =
            `کوشش ${completedScheduleCount} از ${activeRun.trials.length}`;
        elements.remainingTrials.textContent =
            `باقی‌مانده: ${activeRun.trials.length - completedScheduleCount}`;
        elements.testMessage.textContent = "آزمون در حال اجراست.";
    }

    if (elapsed >= activeRun.endTime) {
        finishTest();
        return;
    }

    activeRun.animationFrame = requestAnimationFrame(startAnimationLoop);
}

async function startTest() {
    if (!vowelBuffer || activeRun) return;

    const settings = getNumericSettings();
    const validationMessage = validateSettings(settings);

    if (validationMessage) {
        showMessage(validationMessage);
        return;
    }

    try {
        const context = getAudioContext();
        await context.resume();

        showMessage("");
        updateAudioChannel();

        const startTime = context.currentTime + 1.5;
        const schedule = createTrialSchedule(settings, startTime);

        activeRun = {
            startTime,
            trials: schedule.trials,
            endTime: schedule.endTime,
            responses: [],
            channel: elements.audioChannel.value,
            channelName: getSelectedChannelName(),
            participantId: elements.participantId.value.trim() || "NA",
            lateWindow: settings.lateWindow * 1000,
            finished: false,
            aborted: false,
            animationFrame: null,
            sources: []
        };

        scheduleAudio(settings, startTime, activeRun);

        elements.setupSection.hidden = true;
        elements.resultsSection.hidden = true;
        elements.testSection.hidden = false;
        elements.audioChannel.disabled = true;

        elements.elapsedTime.textContent = "00:00.000";
        elements.responseButton.focus();
        startAnimationLoop();
    } catch (error) {
        console.error(error);
        activeRun = null;
        showMessage("شروع آزمون امکان‌پذیر نشد. فایل و تنظیمات را بررسی کنید.");
    }
}

function classifyResponses(run, stopMilliseconds) {
    const trials = run.trials.map((trial) => ({ ...trial }));
    const events = [];

    function registerLateResponse(trial, responseTime, event) {
        event.trialNumber = trial.number;
        event.phase = "Post-stimulus";
        trial.totalPresses++;
        trial.lateCount++;

        if (trial.status === "Missed") {
            trial.status = "Late";
            trial.responseTime = responseTime;
            trial.postStimulusDelay = responseTime - trial.targetOffset;
            trial.totalReactionTimeLate =
                responseTime - trial.targetOnset;
            event.classification = "Late response";
            event.reactionTime = trial.totalReactionTimeLate;
        } else {
            event.classification = "Extra press";
        }
    }

    run.responses.forEach((responseTime, index) => {
        const event = {
            number: index + 1,
            responseTime,
            trialNumber: "",
            phase: "",
            classification: "",
            timeToNextOnset: "",
            reactionTime: ""
        };

        events.push(event);

        if (responseTime < 0) {
            event.phase = "Pre-test";
            event.classification = "Before test";
            return;
        }

        let trialIndex = 0;

        for (let index = 0; index < trials.length; index++) {
            if (responseTime >= trials[index].noiseStart) {
                trialIndex = index;
            } else {
                break;
            }
        }

        const trial = trials[trialIndex];

        if (responseTime < trial.targetOnset) {
            const previousTrial = trials[trialIndex - 1];

            if (
                previousTrial &&
                responseTime <= previousTrial.targetOffset + run.lateWindow
            ) {
                registerLateResponse(previousTrial, responseTime, event);
            } else {
                event.trialNumber = trial.number;
                event.phase = "Noise";
                event.classification = "Early";
                event.timeToNextOnset = trial.targetOnset - responseTime;
                trial.earlyCount++;
                trial.totalPresses++;
            }

            return;
        }

        if (responseTime <= trial.targetOffset) {
            event.trialNumber = trial.number;
            event.phase = "Target";
            trial.totalPresses++;

            if (trial.status === "Valid") {
                event.classification = "Extra press";
            } else {
                trial.status = "Valid";
                trial.reactionTime = responseTime - trial.targetOnset;
                trial.responseTime = responseTime;
                event.classification = "Valid response";
                event.reactionTime = trial.reactionTime;
            }

            return;
        }

        if (responseTime <= trial.targetOffset + run.lateWindow) {
            registerLateResponse(trial, responseTime, event);
        } else {
            event.trialNumber = trial.number;
            event.phase = "After window";
            event.classification = "Outside window";
            trial.totalPresses++;
        }
    });

    if (stopMilliseconds !== undefined) {
        trials.forEach((trial) => {
            if (trial.status === "Missed") {
                if (trial.targetOnset > stopMilliseconds) {
                    trial.status = "Not presented";
                } else if (
                    trial.targetOffset + run.lateWindow > stopMilliseconds
                ) {
                    trial.status = "Incomplete";
                }
            }
        });
    }

    return { trials, events };
}

function mean(values) {
    if (values.length === 0) return null;
    return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function standardDeviation(values, average) {
    if (values.length < 2) return null;

    const variance =
        values.reduce((sum, value) => sum + (value - average) ** 2, 0) /
        (values.length - 1);

    return Math.sqrt(variance);
}

function formatNumber(value) {
    return value === null || value === undefined || !Number.isFinite(value)
        ? ""
        : value.toFixed(1);
}

function csvEscape(value) {
    const text = String(value ?? "");
    return `"${text.replace(/"/g, '""')}"`;
}

function makeCsv(rows) {
    return rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
}

function stopScheduledAudio(run) {
    run.sources.forEach((source) => {
        try {
            source.stop();
        } catch {}

        try {
            source.disconnect();
        } catch {}
    });

    if (run.noiseGainNode) run.noiseGainNode.disconnect();
    if (run.vowelGainNode) run.vowelGainNode.disconnect();
}

function finishTest(stopMilliseconds) {
    if (!activeRun || activeRun.finished) return;

    const run = activeRun;
    run.finished = true;

    if (run.animationFrame) {
        cancelAnimationFrame(run.animationFrame);
    }

    stopScheduledAudio(run);

    const { trials, events } = classifyResponses(run, stopMilliseconds);
    const validReactionTimes = trials
        .filter((trial) => trial.status === "Valid")
        .map((trial) => trial.reactionTime);

    const average = mean(validReactionTimes);
    const deviation = average === null
        ? null
        : standardDeviation(validReactionTimes, average);

    const countStatus = (status) =>
        trials.filter((trial) => trial.status === status).length;

    const summaryRows = [];

    if (run.aborted) {
        const presentedCount = trials.filter(
            (trial) => trial.targetOnset <= stopMilliseconds
        ).length;

        summaryRows.push([
            "وضعیت آزمون",
            `ناتمام — ${presentedCount} از ${trials.length} کوشش ارائه شد`
        ]);
    } else {
        summaryRows.push(["وضعیت آزمون", "تکمیل‌شده"]);
    }

    summaryRows.push(
        ["کد شرکت‌کننده", run.participantId],
        ["کانال صوتی", run.channelName],
        ["میانگین زمان واکنش صحیح (ms)", formatNumber(average) || "—"],
        ["انحراف معیار (ms)", formatNumber(deviation) || "—"],
        ["پاسخ‌های صحیح", countStatus("Valid")],
        ["پاسخ‌های زودهنگام", events.filter((event) => event.classification === "Early").length],
        ["پاسخ‌های تأخیری", countStatus("Late")],
        ["کوشش‌های بدون پاسخ", countStatus("Missed")],
        ["کل فشردن‌های دکمه", events.length]
    );

    elements.summaryTableBody.replaceChildren();

    summaryRows.forEach(([label, value]) => {
        const row = document.createElement("tr");
        const labelCell = document.createElement("td");
        const valueCell = document.createElement("td");

        labelCell.textContent = label;
        valueCell.textContent = value;

        row.append(labelCell, valueCell);
        elements.summaryTableBody.append(row);
    });

    elements.eventsTableBody.replaceChildren();

    events.forEach((event) => {
        const row = document.createElement("tr");
        const values = [
            event.number,
            run.channelName,
            formatTime(event.responseTime),
            event.phase,
            event.classification
        ];

        values.forEach((value) => {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.append(cell);
        });

        elements.eventsTableBody.append(row);
    });

    const participant = run.participantId;

    const trialCsvRows = [[
        "Participant ID",
        "Trial Number",
        "Noise Start (ms)",
        "Noise Duration (ms)",
        "Target Onset Time (ms)",
        "Target Offset Time (ms)",
        "Response Time (ms from test start)",
        "Reaction Time (ms)",
        "Post-Stimulus Delay (ms)",
        "Total Reaction Time Late (ms)",
        "Response Status",
        "Number of Early Presses",
        "Number of Late Presses",
        "Number of Total Presses",
        "Test Status"
    ]];

    trials.forEach((trial) => {
        trialCsvRows.push([
            participant,
            trial.number,
            formatNumber(trial.noiseStart),
            formatNumber(trial.targetOnset - trial.noiseStart),
            formatNumber(trial.targetOnset),
            formatNumber(trial.targetOffset),
            formatNumber(trial.responseTime),
            trial.status === "Valid" ? formatNumber(trial.reactionTime) : "",
            formatNumber(trial.postStimulusDelay),
            formatNumber(trial.totalReactionTimeLate),
            trial.status,
            trial.earlyCount,
            trial.lateCount,
            trial.totalPresses,
            run.aborted ? "Aborted" : "Completed"
        ]);
    });

    const eventCsvRows = [[
        "Participant ID",
        "Event Number",
        "Press Time (ms from test start)",
        "Trial Number",
        "Phase",
        "Classification",
        "Time To Next Onset (ms)",
        "Reaction Time (ms)"
    ]];

    events.forEach((event) => {
        eventCsvRows.push([
            participant,
            event.number,
            formatNumber(event.responseTime),
            event.trialNumber,
            event.phase,
            event.classification,
            formatNumber(event.timeToNextOnset),
            formatNumber(event.reactionTime)
        ]);
    });

    exportedData = {
        trials: makeCsv(trialCsvRows),
        events: makeCsv(eventCsvRows),
        participant
    };

    elements.testSection.hidden = true;
    elements.resultsSection.hidden = false;
    elements.audioChannel.disabled = false;
    elements.downloadMessage.textContent = "";
}

function stopTest() {
    if (!activeRun || activeRun.finished) return;

    activeRun.aborted = true;

    const elapsed =
        (audioContext.currentTime - activeRun.startTime) * 1000;

    finishTest(elapsed);
}

function downloadCsv(filename, content) {
    const blob = new Blob(["\uFEFF", content], {
        type: "text/csv;charset=utf-8"
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFilename(value) {
    return String(value || "NA").replace(/[^a-z0-9_-]/gi, "_");
}

elements.startButton.addEventListener("click", startTest);
elements.stopButton.addEventListener("click", stopTest);

elements.downloadTrialsButton.addEventListener("click", () => {
    if (!exportedData) return;

    downloadCsv(
        `CSART_trials_${safeFilename(exportedData.participant)}.csv`,
        exportedData.trials
    );
});

elements.downloadEventsButton.addEventListener("click", () => {
    if (!exportedData) return;

    downloadCsv(
        `CSART_events_${safeFilename(exportedData.participant)}.csv`,
        exportedData.events
    );
});

elements.newTestButton.addEventListener("click", () => {
    if (activeRun && !activeRun.finished) return;

    activeRun = null;
    exportedData = null;

    elements.resultsSection.hidden = true;
    elements.setupSection.hidden = false;
    elements.startButton.disabled = !vowelBuffer;
    elements.audioChannel.disabled = false;
    elements.downloadMessage.textContent = "";
    elements.audioStatus.textContent = vowelBuffer
        ? "فایل صوتی آماده است."
        : "ابتدا یک فایل انتخاب کنید.";

    showMessage("");
});

window.addEventListener("pagehide", () => {
    if (audioFileUrl) {
        URL.revokeObjectURL(audioFileUrl);
    }
});