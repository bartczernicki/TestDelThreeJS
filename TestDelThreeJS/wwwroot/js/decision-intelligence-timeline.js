// A deterministic timeline lets playback, scrubbing, and saved frames agree.
export const DURATION = 30;
export const FPS = 60;
export const WIDTH = 1920;
export const HEIGHT = 1080;

// Diagram cameras travel between real 3D stages; editorial text remains in a
// separate, fixed screen-space composition.
export const DIAGRAM_VIEWPORT = Object.freeze({ width: 840, height: 530, x: 940, y: 185 });
export const DIAGRAM_FOV = 35;
export const TRANSITION_DURATION = .6;
export const SCENE_POSITIONS = Object.freeze([
    [0, 0, 0], [1400, 80, -100], [2800, -80, -260],
    [1400, -900, -420], [0, -1000, -180], [-1400, -500, -320], [0, 0, 0]
].map(position => Object.freeze(position)));

const SHOTS = Object.freeze([
    { opening: [-125, 55, 1260], ending: [110, -35, 1134], aimFrom: [35, 10, 0], aimTo: [-35, -10, 0] },
    { opening: [-100, 45, 1260], ending: [110, -30, 1134], aimFrom: [-35, -10, 0], aimTo: [35, 10, 0] },
    { opening: [115, -45, 1260], ending: [-110, 35, 1134], aimFrom: [35, 10, 0], aimTo: [-35, -10, 0] },
    { opening: [-120, 30, 1260], ending: [100, -40, 1134], aimFrom: [-30, 0, 0], aimTo: [30, 10, 0] },
    { opening: [105, -35, 1260], ending: [-105, 35, 1134], aimFrom: [30, -8, 0], aimTo: [-30, 8, 0] },
    { opening: [-100, 30, 1260], ending: [110, -35, 1134], aimFrom: [-30, 10, 0], aimTo: [30, -10, 0] },
    { opening: [-70, 10, 1350], ending: [80, -15, 1500], aimFrom: [0, 0, 0], aimTo: [0, 0, 0] }
]);

export const CHAPTERS = Object.freeze([
    Object.freeze({ id: 'intro', label: 'Introduction', start: 0, preview: 1.5 }),
    Object.freeze({ id: 'framing', label: 'Decision Framing', start: 3, preview: 5 }),
    Object.freeze({ id: 'intelligence', label: 'Gathering Intelligence', start: 7, preview: 9 }),
    Object.freeze({ id: 'execution', label: 'Decision Execution', start: 11, preview: 13 }),
    Object.freeze({ id: 'communication', label: 'Decision Communication', start: 15, preview: 17 }),
    Object.freeze({ id: 'assurance', label: 'Decision Assurance', start: 19, preview: 22 }),
    Object.freeze({ id: 'closing', label: 'The complete framework', start: 25, preview: 28 })
]);

export function clamp(value, minimum = 0, maximum = 1) {
    const number = Number(value);
    return Number.isNaN(number) ? minimum : Math.min(maximum, Math.max(minimum, number));
}

export function progress(time, start, end) {
    if (end <= start) return Number(time) >= end ? 1 : 0;
    return clamp((Number(time) - start) / (end - start));
}

export function easeInOutCubic(value) {
    const amount = clamp(value);
    return amount < .5 ? 4 * amount ** 3 : 1 - (-2 * amount + 2) ** 3 / 2;
}

function interpolateVector(from, to, amount) {
    return from.map((value, axis) => value + (to[axis] - value) * amount);
}

function holdPose(index, amount) {
    const shot = SHOTS[index];
    const center = SCENE_POSITIONS[index];
    const position = interpolateVector(shot.opening, shot.ending, amount);
    const target = interpolateVector(shot.aimFrom, shot.aimTo, amount);
    return {
        position: position.map((value, axis) => value + center[axis]),
        target: target.map((value, axis) => value + center[axis])
    };
}

export function sampleTimeline(value) {
    const time = clamp(value, 0, DURATION);
    let chapterIndex = 0;
    for (let index = 1; index < CHAPTERS.length; index++) {
        if (time >= CHAPTERS[index].start) chapterIndex = index;
    }
    const chapter = CHAPTERS[chapterIndex];
    const nextStart = CHAPTERS[chapterIndex + 1]?.start ?? DURATION;
    const previousChapterIndex = Math.max(0, chapterIndex - 1);
    const transitionProgress = chapterIndex === 0 ? 1
        : easeInOutCubic(progress(time, chapter.start, chapter.start + TRANSITION_DURATION));
    const holdStart = chapter.start + (chapterIndex === 0 ? 0 : TRANSITION_DURATION);
    const holdAmount = easeInOutCubic(progress(time, holdStart, nextStart));
    let camera = holdPose(chapterIndex, holdAmount);
    if (transitionProgress < 1) {
        const previous = holdPose(previousChapterIndex, 1);
        const opening = holdPose(chapterIndex, 0);
        camera = {
            position: interpolateVector(previous.position, opening.position, transitionProgress),
            target: interpolateVector(previous.target, opening.target, transitionProgress)
        };
    }
    return {
        time,
        frame: Math.min(DURATION * FPS - 1, Math.floor(time * FPS + 1e-7)),
        chapterIndex,
        stageIndex: chapterIndex >= 1 && chapterIndex <= 5 ? chapterIndex - 1 : -1,
        phaseProgress: progress(time, chapter.start, nextStart),
        previousChapterIndex,
        transitionProgress,
        camera
    };
}
