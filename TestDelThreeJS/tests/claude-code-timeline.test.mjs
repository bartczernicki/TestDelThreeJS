import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from '../wwwroot/lib/three/build/three.module.js';
import {
    DURATION, FPS, WIDTH, HEIGHT, CHAPTERS, SCENE_CENTERS,
    progress, easeInOutExpo, seededRandom, sampleTimeline
} from '../wwwroot/js/claude-code-timeline.js';

test('the 15-second timeline has 900 individually addressable 60fps frames', () => {
    assert.equal(DURATION, 15);
    assert.equal(WIDTH, 1920);
    assert.equal(HEIGHT, 1080);
    assert.equal(FPS, 60);
    for (let frame = 0; frame < 900; frame++) {
        assert.equal(sampleTimeline(frame / FPS).frame, frame);
    }
    assert.equal(sampleTimeline(15).frame, 899);
});

test('invalid and out-of-range seeks resolve to a valid opening or closing pose', () => {
    const opening = sampleTimeline(0);
    const ending = sampleTimeline(DURATION);
    for (const time of [-5, -Infinity, NaN, undefined]) assert.deepEqual(sampleTimeline(time), opening);
    for (const time of [18, Infinity]) assert.deepEqual(sampleTimeline(time), ending);
});

test('chapter boundaries preserve the half-second Build-to-Ship transition', () => {
    assert.deepEqual(CHAPTERS.map(chapter => chapter.start), [0, 3, 6, 10, 12.5]);
    for (const [time, chapter] of [[0, 0], [2.99, 0], [3, 1], [6, 2], [9.75, 2], [10, 3], [12.5, 4], [15, 4]]) {
        assert.equal(sampleTimeline(time).chapterIndex, chapter);
    }
    assert(sampleTimeline(9.75).cameraPosition[0] < sampleTimeline(9.5).cameraPosition[0]);
    assert(sampleTimeline(9.75).cameraPosition[0] > sampleTimeline(10).cameraPosition[0]);
});

test('seeking in any order produces identical scene state', () => {
    const middle = sampleTimeline(8.9);
    sampleTimeline(15);
    sampleTimeline(0.25);
    assert.deepEqual(sampleTimeline(8.9), middle);
    assert.notEqual(sampleTimeline(8.9).cameraPosition, middle.cameraPosition);
});

test('camera remains continuous at each cut and pullback boundary', () => {
    const distance = (a, b) => Math.hypot(...a.map((value, index) => value - b[index]));
    for (const boundary of [2.75, 3, 5.75, 6, 9.5, 10, 12.5, 13.4]) {
        const before = sampleTimeline(boundary - 1e-7);
        const after = sampleTimeline(boundary + 1e-7);
        assert(distance(before.cameraPosition, after.cameraPosition) < 0.001, `position jumps at ${boundary}s`);
        assert(distance(before.cameraTarget, after.cameraTarget) < 0.001, `look target jumps at ${boundary}s`);
    }
    assert.deepEqual(sampleTimeline(13.4).cameraPosition, sampleTimeline(15).cameraPosition);
});

test('connector progress is monotonic and confetti is sampled relative to its burst', () => {
    let previous = 0;
    for (let frame = 0; frame < 900; frame++) {
        const state = sampleTimeline(frame / FPS);
        assert(state.connectorProgress >= previous && state.connectorProgress <= 1);
        previous = state.connectorProgress;
    }
    for (const [time, expected] of [[0, 0], [3, 0.25], [6, 0.5], [10, 0.75], [12.5, 1], [15, 1]]) {
        assert.equal(sampleTimeline(time).connectorProgress, expected);
    }
    assert(sampleTimeline(11.7).confettiAge < 0);
    assert.equal(sampleTimeline(11.8).confettiAge, 0);
    assert(Math.abs(sampleTimeline(12.3).confettiAge - 0.5) < 1e-9);
    assert.equal(sampleTimeline(12.5).revealProgress, 0);
    assert.equal(sampleTimeline(15).revealProgress, 1);
});

test('seeded decoration and particle randomness is repeatable and bounded', () => {
    const first = seededRandom(71);
    const second = seededRandom(71);
    const different = seededRandom(72);
    const sequence = Array.from({ length: 100 }, () => first());
    assert.deepEqual(sequence, Array.from({ length: 100 }, () => second()));
    assert.notDeepEqual(sequence, Array.from({ length: 100 }, () => different()));
    assert(sequence.every(value => value >= 0 && value < 1));
});

test('easing and zero-duration progress preserve exact endpoints', () => {
    assert.equal(easeInOutExpo(0), 0);
    assert.equal(easeInOutExpo(0.5), 0.5);
    assert.equal(easeInOutExpo(1), 1);
    assert.equal(progress(2, 3, 3), 0);
    assert.equal(progress(3, 3, 3), 1);
});

function assertBoundsInFrame(time, sceneIndices) {
    const state = sampleTimeline(time);
    const camera = new PerspectiveCamera(40, WIDTH / HEIGHT, 0.1, 200);
    camera.position.fromArray(state.cameraPosition);
    camera.lookAt(new Vector3().fromArray(state.cameraTarget));
    camera.updateMatrixWorld();
    for (const index of sceneIndices) {
        const center = SCENE_CENTERS[index];
        const horizontalBounds = index === 2 ? [-8.1, 8.1] : [-6.6, 6.6];
        const verticalBounds = index === 2 ? [-4.2, 6.2] : [-3.8, 6.2];
        for (const x of horizontalBounds) for (const y of verticalBounds) for (const z of [-2, 2]) {
            const projected = new Vector3(center[0] + x, center[1] + y, center[2] + z).project(camera);
            assert(Math.abs(projected.x) <= 0.9, `scene ${index} exceeds horizontal safe margin at ${time}s`);
            assert(Math.abs(projected.y) <= 0.9, `scene ${index} exceeds vertical safe margin at ${time}s`);
            assert(projected.z > -1 && projected.z < 1, `scene ${index} is clipped at ${time}s`);
        }
    }
}

test('each scene preview and the wide reveal retain a five-percent frame-safe margin', () => {
    assert.equal(SCENE_CENTERS.length, 4);
    assertBoundsInFrame(0, [0]);
    for (let index = 0; index < 4; index++) assertBoundsInFrame(CHAPTERS[index].preview, [index]);
    assertBoundsInFrame(CHAPTERS[4].preview, [0, 1, 2, 3]);
});
