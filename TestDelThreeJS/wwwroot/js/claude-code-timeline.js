// Every pose and effect is sampled from time so playback, seeking, and stills agree.
export const DURATION = 15;
export const FPS = 60;
export const WIDTH = 1920;
export const HEIGHT = 1080;

export const SCENE_CENTERS = Object.freeze([
    Object.freeze([-18, 5, 0]),
    Object.freeze([-2, 10, -10]),
    Object.freeze([16, 1, -18]),
    Object.freeze([1, -10, -5])
]);

export const CHAPTERS = Object.freeze([
    Object.freeze({ id: 'describe', label: 'Describe', start: 0, preview: 1.8 }),
    Object.freeze({ id: 'plan', label: 'Plan', start: 3, preview: 4.8 }),
    Object.freeze({ id: 'build', label: 'Build', start: 6, preview: 8.9 }),
    Object.freeze({ id: 'ship', label: 'Ship', start: 10, preview: 11.8 }),
    Object.freeze({ id: 'reveal', label: 'Reveal', start: 12.5, preview: 14.4 })
]);

export function clamp(value, minimum = 0, maximum = 1) {
    const number = Number(value);
    return Number.isNaN(number) ? minimum : Math.min(maximum, Math.max(minimum, number));
}

export function progress(time, start, end) {
    if (end <= start) return Number(time) >= end ? 1 : 0;
    return clamp((Number(time) - start) / (end - start));
}

export function easeInOutExpo(value) {
    const amount = clamp(value);
    if (amount === 0 || amount === 1) return amount;
    // Normalize the finite exponential so even very small seeks have no endpoint snap.
    const edge = Math.pow(2, -10);
    return amount < 0.5
        ? (Math.pow(2, 20 * amount - 10) - edge) / (2 * (1 - edge))
        : 1 - (Math.pow(2, -20 * amount + 10) - edge) / (2 * (1 - edge));
}

// Mulberry32 keeps scenery and confetti reproducible without global random state.
export function seededRandom(seed) {
    let state = Number(seed) >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = Math.imul(state ^ (state >>> 15), state | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function scenePose(index, time) {
    const center = SCENE_CENTERS[index];
    const driftX = Math.sin(time * 0.55 + index * 0.8) * 0.25;
    const driftY = Math.sin(time * 0.45 + index * 0.6) * 0.12;
    return {
        cameraPosition: [center[0] + driftX, center[1] + 1.1 + driftY, center[2] + 18.3],
        cameraTarget: [center[0] + driftX * 0.2, center[1] + 1.1 + driftY * 0.2, center[2]]
    };
}

function blendPose(from, to, amount) {
    const mix = (a, b) => a + (b - a) * amount;
    return {
        cameraPosition: from.cameraPosition.map((value, index) => mix(value, to.cameraPosition[index])),
        cameraTarget: from.cameraTarget.map((value, index) => mix(value, to.cameraTarget[index]))
    };
}

function cameraAt(time) {
    const transitions = [
        { start: 2.75, end: 3, from: 0, to: 1 },
        { start: 5.75, end: 6, from: 1, to: 2 },
        { start: 9.5, end: 10, from: 2, to: 3 }
    ];

    if (time < transitions[0].start) return scenePose(0, time);
    for (const transition of transitions) {
        if (time < transition.start) return scenePose(transition.from, time);
        if (time < transition.end) {
            return blendPose(
                scenePose(transition.from, time),
                scenePose(transition.to, time),
                easeInOutExpo(progress(time, transition.start, transition.end))
            );
        }
    }

    if (time < 12.5) return scenePose(3, time);
    return blendPose(
        scenePose(3, 12.5),
        { cameraPosition: [0, 6, 66], cameraTarget: [0, 1, -6] },
        easeInOutExpo(progress(time, 12.5, 13.4))
    );
}

function connectorAt(time) {
    if (time < 3) return progress(time, 0, 3) * 0.25;
    if (time < 6) return 0.25 + progress(time, 3, 6) * 0.25;
    if (time < 10) return 0.5 + progress(time, 6, 10) * 0.25;
    return 0.75 + progress(time, 10, 12.5) * 0.25;
}

export function sampleTimeline(value) {
    const time = clamp(value, 0, DURATION);
    let chapterIndex = 0;
    for (let index = 1; index < CHAPTERS.length; index++) {
        if (time >= CHAPTERS[index].start) chapterIndex = index;
    }

    return {
        time,
        // The epsilon preserves exact frame indexes for inputs such as 123 / 60.
        frame: Math.min(DURATION * FPS - 1, Math.floor(time * FPS + 1e-7)),
        chapterIndex,
        connectorProgress: connectorAt(time),
        revealProgress: progress(time, 12.5, DURATION),
        ...cameraAt(time),
        confettiAge: time - 11.8
    };
}
