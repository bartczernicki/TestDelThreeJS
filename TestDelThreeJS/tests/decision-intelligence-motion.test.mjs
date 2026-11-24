import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../wwwroot/lib/three/build/three.module.js';
import {
    CHAPTERS, DURATION, FPS, DIAGRAM_FOV, DIAGRAM_VIEWPORT,
    SCENE_POSITIONS, TRANSITION_DURATION, sampleTimeline
} from '../wwwroot/js/decision-intelligence-timeline.js';

function distance(from, to) {
    return Math.hypot(...from.map((value, axis) => value - to[axis]));
}

test('chapter travel begins at the exact preceding shot endpoint without a camera jump', () => {
    for (const chapter of CHAPTERS.slice(1)) {
        const before = sampleTimeline(chapter.start - 1e-6);
        const boundary = sampleTimeline(chapter.start);
        const after = sampleTimeline(chapter.start + 1e-6);
        assert.equal(boundary.transitionProgress, 0);
        assert.equal(boundary.previousChapterIndex, boundary.chapterIndex - 1);
        for (const key of ['position', 'target']) {
            assert(distance(before.camera[key], boundary.camera[key]) < .001, `${chapter.id}: ${key} jumps on entry`);
            assert(distance(boundary.camera[key], after.camera[key]) < .001, `${chapter.id}: ${key} jumps after entry`);
        }
        assert.equal(sampleTimeline(chapter.start + TRANSITION_DURATION).transitionProgress, 1);
        const settling = sampleTimeline(chapter.start + TRANSITION_DURATION - 1e-6);
        const settled = sampleTimeline(chapter.start + TRANSITION_DURATION + 1e-6);
        assert(distance(settling.camera.position, settled.camera.position) < .001);
    }
});

test('readable holds retain the full diagram volume and useful text size inside the viewport', () => {
    const camera = new THREE.PerspectiveCamera(DIAGRAM_FOV, DIAGRAM_VIEWPORT.width / DIAGRAM_VIEWPORT.height, 1, 10000);
    const labelHeight = 42;
    let inspected = 0;
    for (let frame = 0; frame <= DURATION * FPS; frame++) {
        const state = sampleTimeline(frame / FPS);
        if (state.transitionProgress < 1) continue;
        camera.position.fromArray(state.camera.position);
        camera.lookAt(...state.camera.target);
        camera.updateMatrixWorld(true);
        const center = SCENE_POSITIONS[state.chapterIndex];
        for (const x of [-360, 360]) for (const y of [-210, 210]) for (const z of [-120, 120]) {
            const world = new THREE.Vector3(x + center[0], y + center[1], z + center[2]);
            const projected = world.clone().project(camera);
            assert(Math.abs(projected.x) < .82, `${frame}: diagram exceeds horizontal safe area`);
            assert(Math.abs(projected.y) < .78, `${frame}: diagram exceeds vertical safe area`);
            assert(projected.z > -1 && projected.z < 1, `${frame}: diagram exceeds camera depth`);
            const top = world.clone().add(new THREE.Vector3(0, labelHeight, 0)).project(camera);
            const pixels = Math.abs(top.y - projected.y) * DIAGRAM_VIEWPORT.height / 2;
            assert(pixels >= 21, `${frame}: a primary diagram label projects below 21px`);
        }
        inspected++;
    }
    assert(inspected > 1500, 'projection checks must cover every readable hold at 60fps');
});

test('hold shots visibly pan and push in while the final shot pulls back', () => {
    for (let index = 0; index < CHAPTERS.length; index++) {
        const start = CHAPTERS[index].start + (index ? TRANSITION_DURATION : 0);
        const end = (CHAPTERS[index + 1]?.start ?? DURATION) - 1e-6;
        const opening = sampleTimeline(start).camera;
        const ending = sampleTimeline(end).camera;
        const center = SCENE_POSITIONS[index];
        assert(Math.abs(ending.position[0] - opening.position[0]) >= 149, `${index}: pan is too small`);
        const openingDepth = opening.position[2] - center[2];
        const endingDepth = ending.position[2] - center[2];
        if (index < 6) assert(Math.abs(endingDepth / openingDepth - .9) < .001, `${index}: expected a ten-percent push`);
        else assert(endingDepth / openingDepth > 1.1, 'closing should reveal the wider framework');
    }
});

test('all 1,800 camera samples remain finite and reproduce after arbitrary seeks', () => {
    const expected = [];
    for (let frame = 0; frame < DURATION * FPS; frame++) {
        const state = sampleTimeline(frame / FPS);
        assert([...state.camera.position, ...state.camera.target, state.transitionProgress].every(Number.isFinite));
        expected.push(state);
    }
    for (const frame of [1799, 5, 995, 180, 1140, 0, 1500, 667, 1799, 422]) {
        assert.deepEqual(sampleTimeline(frame / FPS), expected[frame]);
    }
    assert.deepEqual(sampleTimeline(-100).camera, expected[0].camera);
    assert.deepEqual(sampleTimeline(Infinity), sampleTimeline(DURATION));
    assert.deepEqual(sampleTimeline(NaN), sampleTimeline(0));
});
