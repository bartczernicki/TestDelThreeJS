import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import * as THREE from '../wwwroot/lib/three/build/three.module.js';
import * as timeline from '../wwwroot/js/claude-code-timeline.js';

// Use the real Three scene graph and geometry. Only GPU access, post-processing,
// and the separately tested canvas UI are replaced for this integration test.
async function loadWorld({ samples = [8, 2], contextLost = false } = {}) {
    const source = await fs.readFile(new URL('../wwwroot/js/claude-code-world.js', import.meta.url), 'utf8');
    const renderers = [];
    const composers = [];
    const panelFactories = [];
    class Renderer {
        extensions = { has: () => true };
        constructor() { renderers.push(this); }
        setPixelRatio(value) { this.pixelRatio = value; }
        setSize(width, height) { this.size = [width, height]; }
        setClearColor() {}
        getContext() {
            return {
                RENDERBUFFER: 36161, RGBA16F: 34842, SAMPLES: 32937,
                getInternalformatParameter: () => samples,
                isContextLost: () => contextLost
            };
        }
        dispose() { this.disposed = true; }
    }
    class PMREMGenerator {
        fromScene() { return new THREE.WebGLRenderTarget(16, 16); }
        dispose() {}
    }
    class Composer {
        constructor(renderer, target) {
            this.renderer = renderer;
            this.target = target;
            this.passes = [];
            composers.push(this);
        }
        setPixelRatio(value) { this.pixelRatio = value; }
        setSize(width, height) { this.size = [width, height]; }
        addPass(pass) { this.passes.push(pass); }
        render() {
            const renderPass = this.passes[0];
            renderPass.scene.updateMatrixWorld(true);
            this.renderedScene = renderPass.scene;
            this.renderedCamera = renderPass.camera;
        }
        dispose() { this.disposed = true; this.target.dispose(); }
    }
    class RenderPass {
        constructor(scene, camera) { this.scene = scene; this.camera = camera; }
        dispose() { this.disposed = true; }
    }
    class Pass {
        constructor(shader) { this.uniforms = shader?.uniforms; }
        dispose() { this.disposed = true; }
    }
    const createStoryPanels = () => {
        const panels = {
            groups: Array.from({ length: 4 }, () => new THREE.Group()),
            reveal: new THREE.Group(),
            renderAt(time) { this.time = time; },
            dispose() { this.disposed = true; }
        };
        panelFactories.push(panels);
        return panels;
    };
    const context = vm.createContext({ console });
    async function synthetic(exports) {
        const module = new vm.SyntheticModule(Object.keys(exports), function () {
            for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
        }, { context });
        await module.link(() => {});
        await module.evaluate();
        return module;
    }
    const dependencies = new Map([
        ['three', await synthetic({ ...THREE, WebGLRenderer: Renderer, PMREMGenerator })],
        ['three/addons/postprocessing/EffectComposer.js', await synthetic({ EffectComposer: Composer })],
        ['three/addons/postprocessing/RenderPass.js', await synthetic({ RenderPass })],
        ['three/addons/postprocessing/UnrealBloomPass.js', await synthetic({ UnrealBloomPass: Pass })],
        ['three/addons/postprocessing/ShaderPass.js', await synthetic({ ShaderPass: Pass })],
        ['three/addons/postprocessing/OutputPass.js', await synthetic({ OutputPass: Pass })],
        ['./claude-code-timeline.js', await synthetic(timeline)],
        ['./claude-code-panels.js', await synthetic({ createStoryPanels })]
    ]);
    const module = new vm.SourceTextModule(source, {
        context,
        importModuleDynamically: async specifier => dependencies.get(specifier)
    });
    await module.link(specifier => dependencies.get(specifier));
    await module.evaluate();
    return {
        create: () => module.namespace.createExplainer({ toDataURL: () => 'data:image/png;base64,test' }),
        renderers, composers, panelFactories
    };
}

test('world uses a full-HD HDR target and an actually supported MSAA count', async () => {
    const host = await loadWorld();
    const world = await host.create();
    const composer = host.composers[0];
    assert.deepEqual(host.renderers[0].size, [1920, 1080]);
    assert.equal(host.renderers[0].pixelRatio, 1);
    assert.equal(composer.target.texture.type, THREE.HalfFloatType);
    assert([0, 2].includes(composer.target.samples), '4× MSAA must not be requested when only 8×/2× are supported');
    assert.equal(composer.passes.length, 4);
    world.dispose();
});

test('arbitrary seeking reproduces camera, UI time, and gravity-driven confetti', async () => {
    const host = await loadWorld({ samples: [4, 2] });
    const world = await host.create();
    const composer = host.composers[0];
    const confetti = composer.renderedScene.children.find(object => object.isInstancedMesh && object.geometry.type === 'PlaneGeometry');
    assert.equal(confetti.visible, false);
    world.renderAt(12.3);
    assert.equal(confetti.visible, true);
    const first = Array.from(confetti.instanceMatrix.array);
    const firstOpacity = confetti.material.opacity;
    const camera = composer.renderedCamera.position.toArray();
    world.renderAt(0);
    world.renderAt(14.8);
    world.renderAt(12.3);
    assert.deepEqual(Array.from(confetti.instanceMatrix.array), first);
    assert.equal(confetti.material.opacity, firstOpacity);
    assert.deepEqual(composer.renderedCamera.position.toArray(), camera);
    assert.equal(host.panelFactories[0].time, 12.3);
    assert.deepEqual(camera, timeline.sampleTimeline(12.3).cameraPosition);
    assert.equal(world.screenshot(), 'data:image/png;base64,test');
    assert.equal(host.panelFactories[0].time, 12.3);
    world.dispose();
});

test('connector completes and all story locations remain in one world at the reveal', async () => {
    const host = await loadWorld({ samples: [4, 2] });
    const world = await host.create();
    world.renderAt(15);
    assert.deepEqual(host.panelFactories[0].groups.map(group => group.position.toArray()), timeline.SCENE_CENTERS);
    const scene = host.composers[0].renderedScene;
    const drawingTube = scene.children.find(object => object.geometry?.type === 'TubeGeometry' && object.geometry.drawRange.count !== Infinity);
    assert.equal(drawingTube.geometry.drawRange.count, drawingTube.geometry.index.count);
    assert.deepEqual(host.composers[0].renderedCamera.position.toArray(), timeline.sampleTimeline(15).cameraPosition);
    world.dispose();
});

test('disposing the world releases instance buffers, panels, passes, and renderer', async () => {
    const host = await loadWorld();
    const world = await host.create();
    const composer = host.composers[0];
    const meshes = composer.renderedScene.children.filter(object => object.isInstancedMesh);
    let releasedInstances = 0;
    for (const mesh of meshes) mesh.addEventListener('dispose', () => releasedInstances++);
    world.dispose();
    world.dispose();
    assert.equal(releasedInstances, meshes.length);
    assert.equal(host.panelFactories[0].disposed, true);
    assert(composer.passes.every(pass => pass.disposed));
    assert.equal(composer.disposed, true);
    assert.equal(host.renderers[0].disposed, true);
    assert.throws(() => world.renderAt(1), /disposed/);
});

test('a lost graphics context cleans up construction rather than returning a broken player', async () => {
    const host = await loadWorld({ contextLost: true });
    await assert.rejects(host.create(), /context was lost/);
    assert.equal(host.renderers[0].disposed, true);
    assert.equal(host.panelFactories[0].disposed, true);
});
