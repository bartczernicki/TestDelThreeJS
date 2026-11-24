import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import * as THREE from '../wwwroot/lib/three/build/three.module.js';
import * as timeline from '../wwwroot/js/decision-intelligence-timeline.js';

const WEBSITE = 'www.DecisionIntelligenceBook.ai';
const REVIEW_TIMES = [0, 1.5, 5, 9, 13, 17, 22, 28, 30];

test('the 30-second introduction exposes all 1,800 frames and holds its ending', () => {
    assert.equal(timeline.DURATION, 30);
    assert.equal(timeline.FPS, 60);
    assert.equal(timeline.WIDTH, 1920);
    assert.equal(timeline.HEIGHT, 1080);
    for (let frame = 0; frame < 1800; frame++) {
        assert.equal(timeline.sampleTimeline(frame / 60).frame, frame);
    }
    assert.equal(timeline.sampleTimeline(30).frame, 1799);
    assert.deepEqual(timeline.sampleTimeline(45), timeline.sampleTimeline(30));
    assert.deepEqual(timeline.sampleTimeline(NaN), timeline.sampleTimeline(0));
    assert.deepEqual(timeline.sampleTimeline(-10), timeline.sampleTimeline(0));
});

test('chapters follow the five-stage overview and assurance receives six seconds', () => {
    assert.deepEqual(timeline.CHAPTERS.map(chapter => chapter.start), [0, 3, 7, 11, 15, 19, 25]);
    for (let index = 0; index < timeline.CHAPTERS.length; index++) {
        const chapter = timeline.CHAPTERS[index];
        assert.equal(timeline.sampleTimeline(chapter.start).chapterIndex, index);
        assert.equal(timeline.sampleTimeline(chapter.preview).chapterIndex, index);
        if (index) assert.equal(timeline.sampleTimeline(chapter.start - .001).chapterIndex, index - 1);
    }
    assert.equal(timeline.CHAPTERS[6].start - timeline.CHAPTERS[5].start, 6);
    const pose = timeline.sampleTimeline(22);
    timeline.sampleTimeline(0);
    timeline.sampleTimeline(30);
    assert.deepEqual(timeline.sampleTimeline(22), pose);
});

function recordingContext(surface) {
    const state = {
        canvas: surface, globalAlpha: 1, font: '10px sans-serif', textAlign: 'left',
        textBaseline: 'alphabetic', fillStyle: '#000000'
    };
    const stack = [];
    const texts = [];
    const methods = {
        save() { stack.push({ ...state }); },
        restore() {
            const previous = stack.pop();
            assert(previous, 'canvas restore must balance save');
            for (const key of Object.keys(state)) delete state[key];
            Object.assign(state, previous);
        },
        clearRect() { texts.length = 0; },
        measureText(value) {
            const size = Number(state.font.match(/([\d.]+)px/)?.[1] || 10);
            return { width: String(value).length * size * .53 };
        },
        fillText(value, x, y) {
            texts.push({
                value: String(value), x, y, font: state.font,
                fontSize: Number(state.font.match(/([\d.]+)px/)?.[1]),
                alpha: state.globalAlpha, align: state.textAlign, baseline: state.textBaseline
            });
        },
        createLinearGradient() { return { addColorStop() {} }; },
        createRadialGradient() { return { addColorStop() {} }; }
    };
    const context = new Proxy(state, {
        get(target, property) {
            if (property in methods) return methods[property];
            if (property in target) return target[property];
            return () => {};
        },
        set(target, property, value) { target[property] = value; return true; }
    });
    return { context, texts, stack };
}

async function readStages() {
    const source = await fs.readFile(new URL('../Pages/DecisionIntelligence.cshtml.cs', import.meta.url), 'utf8');
    const stages = [...source.matchAll(/new\("([^"\n]+)",\s*"([^"\n]+)",\s*"([^"\n]+)",\s*"([^"\n]+)"\)/g)]
        .map(([, id, title, caption, aiSupport]) => ({ id, title, caption, aiSupport }));
    assert.equal(stages.length, 5, 'test must use all five actual editorial records');
    return stages;
}

// These tests exercise the actual scene graph, geometry, canvas painters and
// timeline. Only GPU access is replaced; they are not visual or performance QA.
async function loadRenderer(options = {}) {
    const stages = options.stages ?? await readStages();
    const renderers = [];
    const composers = [];
    const surfaces = [];
    const operations = [];
    const createdResources = [];
    let contextLost = Boolean(options.contextLost);
    let drawingUnavailable = Boolean(options.drawingUnavailable);
    const document = {
        getElementById(id) {
            return id === 'decision-intelligence-content' ? { textContent: JSON.stringify(stages) } : null;
        },
        createElement(tag) {
            assert.equal(tag, 'canvas');
            const surface = { width: 0, height: 0 };
            const record = recordingContext(surface);
            surface.getContext = type => {
                assert.equal(type, '2d');
                return drawingUnavailable ? null : record.context;
            };
            surfaces.push({ surface, ...record });
            return surface;
        }
    };
    class Renderer {
        shadowMap = {};
        extensions = { has: () => options.hdr !== false };
        capabilities = { maxSamples: 8, isWebGL2: true };
        constructor() { renderers.push(this); }
        setPixelRatio(value) { this.pixelRatio = value; }
        setSize(width, height) { this.size = [width, height]; }
        getContext() {
            return {
                RENDERBUFFER: 36161, RGBA16F: 34842, RGBA8: 32856, SAMPLES: 32937, MAX_SAMPLES: 36183,
                getExtension: () => options.hdr === false ? null : {},
                getParameter: () => 8,
                getInternalformatParameter: () => options.samples ?? [8, 2],
                isContextLost: () => contextLost
            };
        }
        setRenderTarget(target) { this.target = target; }
        render(scene, camera) {
            scene.updateMatrixWorld(true);
            camera.updateMatrixWorld(true);
            operations.push({
                type: 'render', scene, camera, autoClear: this.autoClear,
                pose: { position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), zoom: camera.zoom }
            });
            if (options.renderFailure) throw new Error('Synthetic GPU render failure');
        }
        clearDepth() { operations.push({ type: 'clearDepth' }); }
        dispose() { this.disposed = true; }
    }
    class Composer {
        constructor(renderer, target) {
            this.renderer = renderer;
            this.target = target;
            this.renderTarget1 = target;
            this.renderTarget2 = target.clone();
            this.readBuffer = this.renderTarget1;
            this.writeBuffer = this.renderTarget2;
            this.passes = [];
            composers.push(this);
        }
        setPixelRatio(value) { this.pixelRatio = value; }
        setSize(width, height) { this.size = [width, height]; }
        addPass(pass) { this.passes.push(pass); }
        render() {
            const pass = this.passes.find(item => item.scene && item.camera);
            this.renderer.render(pass.scene, pass.camera);
        }
        dispose() {
            this.disposed = true;
            this.renderTarget1.dispose();
            this.renderTarget2.dispose();
        }
    }
    class RenderPass {
        constructor(scene, camera) { this.scene = scene; this.camera = camera; }
        dispose() { this.disposed = true; }
    }
    class BloomPass {
        constructor(resolution, strength, radius, threshold) {
            Object.assign(this, { resolution, strength, radius, threshold });
        }
        dispose() { this.disposed = true; }
    }
    const context = vm.createContext({ document, console });
    async function synthetic(exports) {
        const module = new vm.SyntheticModule(Object.keys(exports), function () {
            for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
        }, { context });
        await module.link(() => {});
        await module.evaluate();
        return module;
    }
    const dependencies = new Map([
        ['three', await synthetic({ ...THREE, ...Object.fromEntries([
            'PlaneGeometry', 'ExtrudeGeometry', 'TubeGeometry', 'SphereGeometry', 'CylinderGeometry',
            'CanvasTexture', 'MeshBasicMaterial', 'MeshStandardMaterial', 'ShaderMaterial', 'ShadowMaterial', 'WebGLRenderTarget'
        ].map(name => [name, class extends THREE[name] {
            constructor(...args) {
                super(...args);
                this.testDisposeCount = 0;
                this.addEventListener('dispose', () => this.testDisposeCount++);
                createdResources.push(this);
            }
        }])), WebGLRenderer: Renderer })],
        ['three/addons/postprocessing/EffectComposer.js', await synthetic({ EffectComposer: Composer })],
        ['three/addons/postprocessing/RenderPass.js', await synthetic({ RenderPass })],
        ['three/addons/postprocessing/UnrealBloomPass.js', await synthetic({ UnrealBloomPass: BloomPass })],
        ['./decision-intelligence-timeline.js', await synthetic(timeline)],
    ]);
    const diagramSource = await fs.readFile(new URL('../wwwroot/js/decision-intelligence-diagrams.js', import.meta.url), 'utf8');
    const diagramModule = new vm.SourceTextModule(diagramSource, { context });
    await diagramModule.link(name => dependencies.get(name));
    await diagramModule.evaluate();
    dependencies.set('./decision-intelligence-diagrams.js', diagramModule);
    const source = await fs.readFile(new URL('../wwwroot/js/decision-intelligence-world.js', import.meta.url), 'utf8');
    const module = new vm.SourceTextModule(source, {
        context,
        importModuleDynamically: async name => dependencies.get(name)
    });
    await module.link(name => dependencies.get(name));
    await module.evaluate();
    const canvas = {
        toDataURL(type) {
            assert.equal(type, 'image/png');
            operations.push({ type: 'capture' });
            return 'data:image/png;base64,framework-with-watermark';
        }
    };
    return {
        create: () => module.namespace.createExplainer(canvas), renderers, composers, surfaces, operations, stages, createdResources,
        loseContext() { contextLost = true; },
        restoreDrawing() { drawingUnavailable = false; }
    };
}

function watermark(host) {
    const entries = host.surfaces.flatMap(record => record.texts.filter(entry => entry.value === WEBSITE));
    assert.equal(entries.length, 1, 'one watermark must be painted on every complete frame');
    return entries[0];
}

test('separate 3D diagram cards render alongside the shared editorial copy', async () => {
    const host = await loadRenderer();
    const world = await host.create();
    assert.deepEqual(host.renderers[0].size, [1920, 1080]);
    assert.equal(host.renderers[0].pixelRatio, 1);
    const diagram = host.operations.find(operation => operation.scene?.name === 'di-diagrams');
    assert(diagram.camera.isPerspectiveCamera, 'diagram cards need a perspective camera');
    assert.equal(diagram.camera.aspect, 840 / 530);
    const texturedCards = [];
    diagram.scene.traverse(object => {
        if (object.material?.map?.isCanvasTexture) texturedCards.push(object);
    });
    assert(texturedCards.length >= 25, 'stages should have separate card faces rather than a single flattened canvas');
    const renderedWords = new Set();
    for (const time of REVIEW_TIMES) {
        world.renderAt(time);
        host.surfaces.forEach(record => renderedWords.add(record.texts.map(entry => entry.value).join(' ')));
        assert(host.surfaces.every(record => record.stack.length === 0));
    }
    for (const phrase of ['Goals', 'Informed view', 'Choose & act', 'Decision summary', 'Execution integrity']) {
        assert([...renderedWords].some(value => value.includes(phrase)), `missing conceptual diagram: ${phrase}`);
    }
    assert.deepEqual(host.stages.map(stage => stage.title), [
        'Decision Framing', 'Gathering Intelligence', 'Decision Execution', 'Decision Communication', 'Decision Assurance'
    ]);
    world.dispose();
});

test('only the 3D diagram viewport receives supported HDR MSAA and selective bloom', async () => {
    const host = await loadRenderer();
    const world = await host.create();
    const composer = host.composers[0];
    assert.equal(composer.renderToScreen, false);
    assert.deepEqual(composer.size, [840, 530]);
    assert.equal(composer.target.texture.type, THREE.HalfFloatType);
    assert([0, 2].includes(composer.target.samples), 'unsupported 4× MSAA must not be selected for an 8×/2× target');
    assert.equal(composer.passes.length, 2);
    assert(composer.passes[1].threshold > 1, 'only HDR highlights should bloom');
    const renders = host.operations.filter(operation => operation.type === 'render');
    const presentation = renders.find(operation => operation.scene.name === 'di-presentation');
    const composites = [];
    presentation.scene.traverse(object => {
        if (object.material?.map === composer.readBuffer.texture) composites.push(object);
    });
    assert.equal(composites.length, 1);
    assert.equal(composites[0].material.toneMapped, false);
    world.dispose();
    assert(composer.disposed);
    assert(composer.passes.every(pass => pass.disposed));

    const fallback = await loadRenderer({ hdr: false });
    const fallbackWorld = await fallback.create();
    assert.equal(fallback.composers[0].target.texture.type, THREE.UnsignedByteType);
    assert.equal(fallback.composers[0].target.samples, 0);
    assert.equal(fallback.composers[0].passes.length, 1, 'LDR fallback should preserve diagrams without bloom');
    fallbackWorld.dispose();
});

test('chapter visibility prevents the intro and closing diagrams from overlapping', async () => {
    const host = await loadRenderer();
    const world = await host.create();
    const scene = host.operations.find(operation => operation.scene?.name === 'di-diagrams').scene;
    const groups = scene.children.filter(object => object.name.startsWith('framework-chapter-'));
    assert.equal(groups.length, 7);
    for (const time of [0, 1.5, 3, 3.3, 3.6, 5, 7.3, 9, 11.3, 13, 15.3, 17, 19.3, 22, 25, 25.3, 25.6, 28, 30]) {
        world.renderAt(time);
        const state = timeline.sampleTimeline(time);
        const expected = [state.chapterIndex];
        if (state.transitionProgress < 1) expected.unshift(state.previousChapterIndex);
        assert.deepEqual(groups.filter(group => group.visible).map(group => group.userData.chapterIndex), [...new Set(expected)], `unexpected diagram visible at ${time}s`);
        assert(!(groups[0].visible && groups[6].visible), 'intro and closing occupy the same location and must never render together');
    }
    world.dispose();
});

test('every 3D card uses readable, separately painted typography', async () => {
    const host = await loadRenderer();
    const world = await host.create();
    const scene = host.operations.find(operation => operation.scene?.name === 'di-diagrams').scene;
    const cards = [];
    scene.traverse(object => { if (object.userData.label) cards.push(object); });
    assert(cards.length >= 25);
    for (const card of cards) {
        assert.equal(card.userData.labelFontSize, 42, `${card.userData.label}: primary label size`);
        assert(card.userData.secondaryFontSize === null || card.userData.secondaryFontSize >= 28);
        const face = card.children.find(object => object.material?.map?.isCanvasTexture);
        const record = host.surfaces.find(item => item.surface === face.material.map.image);
        assert(record, `missing independently painted face for ${card.userData.label}`);
        assert.equal(record.surface.width, card.userData.faceSize[0] * 2);
        assert.equal(record.surface.height, card.userData.faceSize[1] * 2);
        assert(record.texts.some(entry => entry.fontSize === 42));
        assert(record.texts.every(entry => entry.fontSize >= 28), `${card.userData.label}: secondary text is too small`);
    }
    world.dispose();
});

test('the watermark stays fixed in a separate screen-space pass through every chapter', async () => {
    const host = await loadRenderer();
    const world = await host.create();
    const screenPoses = [];
    const diagramPoses = [];
    const presentationPoses = [];
    let screenScene;
    let screenCamera;
    for (const time of REVIEW_TIMES) {
        host.operations.length = 0;
        world.renderAt(time);
        assert.deepEqual(host.operations.map(operation => operation.type), ['render', 'render', 'clearDepth', 'render']);
        const [diagram, main, , screen] = host.operations;
        assert.equal(diagram.scene.name, 'di-diagrams');
        assert.equal(main.scene.name, 'di-presentation');
        assert.equal(screen.scene.name, 'di-screen');
        assert.notEqual(main.scene, screen.scene);
        assert.notEqual(main.camera, screen.camera);
        assert.equal(main.autoClear, true);
        assert.equal(screen.autoClear, false);
        screenScene ??= screen.scene;
        screenCamera ??= screen.camera;
        assert.equal(screen.scene, screenScene);
        assert.equal(screen.camera, screenCamera);
        screenPoses.push(screen.pose);
        diagramPoses.push(diagram.pose);
        presentationPoses.push(main.pose);
        const label = watermark(host);
        assert.equal(label.x, 960);
        assert.equal(label.y, 1000);
        assert.equal(label.fontSize, 26);
        assert.equal(label.alpha, .55);
        assert.equal(label.align, 'center');
        assert.equal(label.baseline, 'middle');
    }
    assert(screenPoses.every(pose => JSON.stringify(pose) === JSON.stringify(screenPoses[0])));
    assert(presentationPoses.every(pose => JSON.stringify(pose) === JSON.stringify(presentationPoses[0])), 'captions and process rail must stay still');
    assert(diagramPoses.some(pose => JSON.stringify(pose) !== JSON.stringify(diagramPoses[0])), 'diagram camera should move independently');
    world.dispose();
});

test('saved PNG frames render the watermark after the world and before capture', async () => {
    const host = await loadRenderer();
    const world = await host.create();
    world.renderAt(22);
    host.operations.length = 0;
    assert.equal(world.screenshot(), 'data:image/png;base64,framework-with-watermark');
    assert.deepEqual(host.operations.map(operation => operation.type), ['render', 'render', 'clearDepth', 'render', 'capture']);
    assert.equal(watermark(host).alpha, .55);
    world.dispose();
});

test('arbitrary seeking reproduces camera poses, 3D cards, shader uniforms, and copy', async () => {
    const host = await loadRenderer();
    const world = await host.create();
    const snapshot = () => {
        const renders = host.operations.filter(operation => operation.type === 'render').slice(-3);
        const objects = [];
        for (const { scene } of renders) scene.traverse(object => {
            const uniforms = {};
            for (const [key, uniform] of Object.entries(object.material?.uniforms || {})) {
                const value = uniform.value;
                if (typeof value === 'number') uniforms[key] = value;
                else if (value?.toArray) uniforms[key] = value.toArray();
            }
            objects.push({
                name: object.name, position: object.position.toArray(), quaternion: object.quaternion.toArray(),
                scale: object.scale.toArray(), visible: object.visible, uniforms
            });
        });
        return { cameras: renders.map(render => render.pose), objects,
            text: host.surfaces.map(record => record.texts.map(entry => ({ ...entry }))) };
    };
    for (const reviewTime of [1.5, 5, 9, 13, 17, 20, 21.5, 23, 28]) {
        world.renderAt(reviewTime);
        const original = snapshot();
        for (const time of [0, 30, 5, 22, 28, reviewTime]) world.renderAt(time);
        assert.deepEqual(snapshot(), original, `non-deterministic pose or shader at ${reviewTime}s`);
    }
    world.dispose();
});

test('cleanup releases scene resources and construction failures do not leave a renderer alive', async () => {
    const host = await loadRenderer();
    const world = await host.create();
    const scenes = host.operations.filter(operation => operation.type === 'render').map(operation => operation.scene);
    const tracked = new Set();
    const targetTextures = new Set(host.composers.flatMap(composer => [composer.renderTarget1.texture, composer.renderTarget2.texture]));
    for (const composer of host.composers) {
        tracked.add(composer.renderTarget1);
        tracked.add(composer.renderTarget2);
    }
    for (const scene of scenes) scene.traverse(object => {
        if (object.geometry) tracked.add(object.geometry);
        for (const material of object.material ? [].concat(object.material) : []) {
            tracked.add(material);
            if (material.map && !targetTextures.has(material.map)) tracked.add(material.map);
        }
    });
    let released = 0;
    for (const resource of tracked) resource.addEventListener('dispose', () => released++);
    world.dispose();
    world.dispose();
    assert.equal(released, tracked.size);
    assert.equal(host.renderers[0].disposed, true);
    assert.throws(() => world.renderAt(1), /disposed/);
    for (const options of [{ contextLost: true }, { drawingUnavailable: true }, { renderFailure: true }]) {
        const failed = await loadRenderer(options);
        await assert.rejects(failed.create());
        assert.equal(failed.renderers[0].disposed, true);
        assert(failed.createdResources.every(resource => resource.testDisposeCount === 1), 'construction failure must release each allocated geometry, material, texture, and target exactly once');
    }
});
